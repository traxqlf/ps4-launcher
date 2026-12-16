import {
  useLayoutEffect,
  useRef,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  isGamepadSuspended,
  isTypingTarget,
  shouldIgnoreClick,
} from "../hooks/useGamepad";
import { isPermanentTile } from "../utils/permanentTiles";
import { playNav } from "../utils/ps4Audio";
import type { Game } from "../types";

export type RibbonMode = "ribbon" | "system" | "info";

// Ruban : on conserve les dimensions d'origine (200 u de base, tuile phare à
// 330 u). Les transforms reproduisent cette mise en page sans jamais modifier
// le layout Flexbox.
const TILE_SIZE = 200;
const ACTIVE_TILE_SIZE = 330;
const ACTIVE_SCALE = ACTIVE_TILE_SIZE / TILE_SIZE;
const PREVIOUS_OPACITY = 0.72;
const NEIGHBOUR_PUSH = ACTIVE_TILE_SIZE - TILE_SIZE;
const SPRING_OMEGA = 15.5;
const MAX_FRAME_DT = 0.032;
// Impulsion initiale : la piste démarre avec la réactivité de la console au
// lieu d'attendre que le ressort accélère depuis l'arrêt.
const START_IMPULSE = 0.35;
// Molette / trackpad : un pas de sélection par seuil franchi, verrouillé le
// temps que l'inertie d'un geste rapide ne saute pas plusieurs tuiles.
const WHEEL_STEP_THRESHOLD = 45;
const WHEEL_STEP_COOLDOWN_MS = 130;

interface TileMotion {
  scale: number;
  scaleVelocity: number;
  offsetX: number;
  offsetXVelocity: number;
  opacity: number;
  opacityVelocity: number;
}

export interface Ps4RibbonProps {
  games: Game[];
  activeIndex: number;
  /** Niveau d'interface de l'accueil : visibilité, voile et molette. */
  mode: RibbonMode;
  inputBlocked: boolean;
  /** Pas de molette : même chemin que clavier et manette (bruitage + onSelect). */
  onSelect: (index: number) => void;
  /** Clic sur une tuile : le parent applique sa règle de sélection. */
  onTileClick: (index: number) => void;
  children?: ReactNode;
}

/**
 * Ruban principal de l'accueil.
 *
 * Il possède la piste DOM, le moteur de ressort critiquement amorti et la
 * molette. La sélection reste pilotée par le parent (clavier, manette et
 * gâchettes), ce qui garde le même chemin de navigation.
 */
export function Ps4Ribbon({
  games,
  activeIndex,
  mode,
  inputBlocked,
  onSelect,
  onTileClick,
  children,
}: Ps4RibbonProps) {
  // Moteur du ruban : les refs DOM et l'état physique restent hors de React,
  // seule la sélection change d'un rendu à l'autre.
  const ribbonRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef<(HTMLElement | null)[]>([]);
  const activeIndexRef = useRef(0);
  activeIndexRef.current = games.length > 0 ? activeIndex : -1;
  // Accumulateur de molette : aucune boucle, uniquement l'événement onWheel.
  const wheelAccumulatorRef = useRef(0);
  const lastWheelStepRef = useRef(0);
  const motion = useRef({
    x: 0,
    velocity: 0,
    tiles: [] as TileMotion[],
  });
  const emptySlots = Math.max(4, 8 - games.length);

  useLayoutEffect(() => {
    const track = ribbonRef.current;
    if (!track) return;

    const count = games.length + emptySlots;
    tileRefs.current.length = count;

    // Le pas est mesuré dans le DOM : il suit --u et reste exact après un
    // redimensionnement, sans jamais toucher au layout pendant l'animation.
    let step = 0;
    let unit = 1;
    const measure = () => {
      const first = tileRefs.current[0];
      if (!first) return;
      const second = tileRefs.current[1];
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      step =
        second && second.offsetLeft > first.offsetLeft
          ? second.offsetLeft - first.offsetLeft
          : first.offsetWidth + gap;
      unit = first.offsetWidth / TILE_SIZE || 1;
    };
    measure();

    const targetFor = (index: number) => {
      const active = activeIndexRef.current;
      if (active < 0) return { scale: 1, offsetX: 0, opacity: 1 };
      return {
        scale: index === active ? ACTIVE_SCALE : 1,
        offsetX: index > active ? NEIGHBOUR_PUSH * unit : 0,
        opacity: index < active ? PREVIOUS_OPACITY : 1,
      };
    };

    const active = activeIndexRef.current;
    motion.current = {
      x: active >= 0 ? -active * step : 0,
      velocity: 0,
      tiles: Array.from({ length: count }, (_, index) => {
        const target = targetFor(index);
        tileRefs.current[index]?.style.setProperty(
          "transform-origin",
          "top left",
        );
        return {
          scale: target.scale,
          scaleVelocity: 0,
          offsetX: target.offsetX,
          offsetXVelocity: 0,
          opacity: target.opacity,
          opacityVelocity: 0,
        };
      }),
    };

    const render = () => {
      const state = motion.current;
      track.style.transform = `translate3d(${state.x.toFixed(2)}px, 0, 0)`;
      for (let index = 0; index < state.tiles.length; index += 1) {
        const element = tileRefs.current[index];
        const tile = state.tiles[index];
        if (!element) continue;
        element.style.transform = `translate3d(${tile.offsetX.toFixed(
          2,
        )}px, 0, 0) scale(${tile.scale.toFixed(4)})`;
        element.style.opacity = tile.opacity.toFixed(3);
      }
    };
    render();

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    let frame = 0;
    let last = performance.now();
    let lastActive = activeIndexRef.current;

    // Solution exacte d'un ressort critiquement amorti (damping = 1) :
    // aucun rebond, vitesse conservée d'une frame à l'autre.
    const spring = (
      current: number,
      velocity: number,
      target: number,
      dt: number,
      decay: number,
    ): [number, number] => {
      const displacement = current - target;
      const temp = (velocity + SPRING_OMEGA * displacement) * dt;
      return [
        target + (displacement + temp) * decay,
        (velocity - SPRING_OMEGA * temp) * decay,
      ];
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = reduced
        ? 0
        : Math.min(MAX_FRAME_DT, Math.max(0, (now - last) / 1000));
      last = now;
      const state = motion.current;
      const current = activeIndexRef.current;
      const targetX = current >= 0 ? -current * step : 0;
      const decay = dt > 0 ? Math.exp(-SPRING_OMEGA * dt) : 1;
      const activeChanged = current !== lastActive;
      lastActive = current;

      if (reduced) {
        state.x = targetX;
        state.velocity = 0;
      } else {
        if (activeChanged) {
          state.velocity +=
            (targetX - state.x) * SPRING_OMEGA * START_IMPULSE;
        }
        [state.x, state.velocity] = spring(
          state.x,
          state.velocity,
          targetX,
          dt,
          decay,
        );
      }

      for (let index = 0; index < state.tiles.length; index += 1) {
        const tile = state.tiles[index];
        const target = targetFor(index);
        if (reduced) {
          tile.scale = target.scale;
          tile.offsetX = target.offsetX;
          tile.opacity = target.opacity;
          tile.scaleVelocity = 0;
          tile.offsetXVelocity = 0;
          tile.opacityVelocity = 0;
        } else {
          if (activeChanged) {
            tile.scaleVelocity +=
              (target.scale - tile.scale) * SPRING_OMEGA * START_IMPULSE;
            tile.offsetXVelocity +=
              (target.offsetX - tile.offsetX) *
              SPRING_OMEGA *
              START_IMPULSE;
            tile.opacityVelocity +=
              (target.opacity - tile.opacity) *
              SPRING_OMEGA *
              START_IMPULSE;
          }
          [tile.scale, tile.scaleVelocity] = spring(
            tile.scale,
            tile.scaleVelocity,
            target.scale,
            dt,
            decay,
          );
          [tile.offsetX, tile.offsetXVelocity] = spring(
            tile.offsetX,
            tile.offsetXVelocity,
            target.offsetX,
            dt,
            decay,
          );
          [tile.opacity, tile.opacityVelocity] = spring(
            tile.opacity,
            tile.opacityVelocity,
            target.opacity,
            dt,
            decay,
          );
        }
      }

      render();
    };

    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, [games.length, emptySlots]);

  /**
   * Molette et trackpad sur le bandeau : même chemin que le clavier et la
   * manette (`playNav` + `onSelect`), donc même recentrage, même tiroir et même
   * bruitage. L'accumulation et le verrou temporel évitent les sauts de tuiles
   * sur l'inertie d'un geste ; aucune boucle n'est créée.
   */
  function handleWheel(event: ReactWheelEvent<HTMLDivElement>) {
    // Modale, Bibliothèque, tiroir, menu du haut, splash ou jeu en cours :
    // le bandeau ne consomme pas le geste.
    if (inputBlocked || mode !== "ribbon" || isGamepadSuspended()) return;
    if (isTypingTarget(event.target)) return;

    // Axe dominant : molette verticale (deltaY) ou balayage horizontal (deltaX).
    const delta =
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX
        : event.deltaY;
    if (delta === 0) return;

    // Le bandeau prend le défilement en charge : la page ne bouge pas.
    event.preventDefault();

    const now = performance.now();
    if (now - lastWheelStepRef.current < WHEEL_STEP_COOLDOWN_MS) return;

    wheelAccumulatorRef.current += delta;
    if (Math.abs(wheelAccumulatorRef.current) < WHEEL_STEP_THRESHOLD) return;

    const step = wheelAccumulatorRef.current > 0 ? 1 : -1;
    wheelAccumulatorRef.current = 0;
    lastWheelStepRef.current = now;

    const next = Math.max(
      0,
      Math.min(games.length - 1, activeIndex + step),
    );
    if (next === activeIndex) return;
    playNav();
    onSelect(next);
  }

  return (
    <div
      className={`ps4-ribbon ${
        mode === "info" ? "is-hidden" : mode === "system" ? "is-dimmed" : ""
      }`}
      inert={mode === "info" ? true : undefined}
      onWheel={handleWheel}
    >
      {/* Piste défilante : la tuile active reste ancrée à gauche. */}
      <div
        ref={ribbonRef}
        className="ps4-ribbon-track"
        style={{ transition: "none" }}
      >
        {games.map((game, index) => {
          const active = index === activeIndex;
          return (
            <button
              key={game.id}
              type="button"
              ref={(element) => {
                tileRefs.current[index] = element;
              }}
              onClick={(event) => {
                if (shouldIgnoreClick(event)) return;
                onTileClick(index);
              }}
              aria-label={
                isPermanentTile(game)
                  ? `Ouvrir ${game.title}`
                  : active
                    ? `Informations sur ${game.title}`
                    : `Sélectionner ${game.title}`
              }
              aria-current={active ? "true" : undefined}
              className={`ps4-tile ${
                active ? "brightness-100" : "brightness-90 hover:brightness-100"
              }`}
              style={{
                transformOrigin: "top left",
                transition: "border-color 200ms ease, filter 200ms ease",
                willChange: "transform, opacity",
              }}
            >
              {game.cover_url ? (
                <img
                  src={game.cover_url}
                  alt=""
                  draggable={false}
                  className="h-full w-full object-cover object-top"
                  style={{ objectPosition: "top" }}
                />
              ) : (
                <span className="ps4-tile-fallback" aria-hidden="true">
                  {game.title.slice(0, 1).toUpperCase()}
                </span>
              )}
            </button>
          );
        })}

        {/* Cases vides décoratives : elles comblent le ruban sans interaction. */}
        {Array.from({ length: emptySlots }, (_, index) => (
          <div
            key={`empty-${index}`}
            ref={(element) => {
              tileRefs.current[games.length + index] = element;
            }}
            className="ps4-empty"
            style={{
              transformOrigin: "top left",
              willChange: "transform, opacity",
            }}
            aria-hidden
          />
        ))}
      </div>

      {children}
    </div>
  );
}
