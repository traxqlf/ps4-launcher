/* Écran Trophées — architecture Orbis OS à deux niveaux (PS4).

   Niveau 1 : liste des jeux et progression globale. Niveau 2 : trophées du
   jeu sélectionné. Un unique cadre blanc glisse d'une ligne à l'autre avec le
   ressort critiquement amorti du bandeau de jeux (translate3d), et les deux
   vues s'échangent par une translation GPU. */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { shouldIgnoreClick } from "../hooks/useGamepad";
import {
  TROPHY_MODAL_ANIM_MS as ANIM_MS,
  useTrophyModal,
} from "../hooks/useTrophyModal";
import type { Game } from "../types";
import {
  LOCKED_ICON,
  RANK_META,
  TROPHY_COUNTS,
  displayName,
  formatPercent,
  formatUnlockDate,
  offsetWithinRail,
  rarityColor,
  rarityText,
  rowHeight,
  trophyImage,
  trophyImageClass,
} from "./trophyHelpers";

export type { Trophy, TrophyReport } from "./trophyHelpers";

interface TrophyModalProps {
  game: Game;
  onClose: () => void;
}

// Police unique du projet : SST, imposée en inline sur chaque contrôle.
const SST_STYLE = { fontFamily: "'SST', sans-serif" } as const;

// Glissement des vues : même courbe d'inertie que la piste du ruban.
const ANIM_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

/* Cadre de sélection : mêmes constantes de ressort que le bandeau Orbis. */
const FRAME_OMEGA = 15.5;
const FRAME_MAX_DT = 0.032;
const FRAME_START_IMPULSE = 0.35;

const ORBIS_BLUE = "#0070D1";
const ORBIS_BLUE_LIGHT = "#0082F3";

// Virtualisation de la liste détaillée : hauteur des lignes en unités --u
// (108 u = 108 px en 1920 × 1080). La fenêtre glissante est calculée par
// useTrophyModal (5 trophées au-dessus, 10 en dessous).
const TROPHY_ROW_HEIGHT = 108;
// Niveau 1 : les jeux sont peu nombreux, toutes les lignes sont montées.
const GAME_ROW_HEIGHT = 96;

// Icônes officielles des boutons PS4 (modale non mise à l'échelle).
const HINT_ICON = "h-[calc(24*var(--u))] w-[calc(24*var(--u))] shrink-0 object-contain";

/** Pyramide de rareté PS4, teintée selon la proportion de joueurs. */
function RarityPyramid({ percent }: { percent: number }) {
  return (
    <svg
      viewBox="0 0 24 16"
      className="h-[calc(13*var(--u))] w-[calc(19*var(--u))] shrink-0"
      aria-hidden="true"
    >
      <path
        d="M12 1.6 22.6 14.4H1.4z"
        fill={rarityColor(percent)}
        fillOpacity="0.9"
      />
      <path
        d="M12 1.6 22.6 14.4H1.4z"
        fill="none"
        stroke="rgba(255,255,255,0.55)"
        strokeWidth="1"
      />
    </svg>
  );
}

function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="h-[calc(4*var(--u))] w-full overflow-hidden rounded-[calc(1*var(--u))] bg-white/15">
      <div
        className="h-full rounded-[calc(1*var(--u))]"
        style={{
          width: `${Math.max(0, Math.min(100, percent))}%`,
          background: `linear-gradient(90deg, ${ORBIS_BLUE} 0%, ${ORBIS_BLUE_LIGHT} 100%)`,
          boxShadow: "0 0 10px rgba(0,130,243,0.55)",
          transition: `width ${ANIM_MS}ms ${ANIM_EASE}`,
        }}
      />
    </div>
  );
}

interface FrameState {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  vw: number;
  vh: number;
  placed: boolean;
}

export function TrophyModal({ game, onClose }: TrophyModalProps) {
  const [visible, setVisible] = useState(false);
  // Entrée de la vue : translation GPU au changement de niveau.
  const [viewOffset, setViewOffset] = useState(34);
  const [viewVisible, setViewVisible] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const rowsRef = useRef<(HTMLElement | null)[]>([]);
  const frameState = useRef<FrameState>({
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    vx: 0,
    vy: 0,
    vw: 0,
    vh: 0,
    placed: false,
  });
  const frameRaf = useRef(0);
  // Rail vertical : la liste entière glisse, sans défilement natif.
  const [offsetY, setOffsetY] = useState(0);

  function animateView(direction: 1 | -1) {
    setViewVisible(false);
    setViewOffset(direction * 34);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setViewOffset(0);
        setViewVisible(true);
      });
    });
  }

  function resetLayout() {
    frameState.current.placed = false;
    setOffsetY(0);
  }

  const {
    games,
    stats,
    level,
    gamesCursor,
    activeGame,
    trophies,
    report,
    error,
    cursor,
    selectedIndex,
    detailOpen,
    focused,
    isMasked,
    focusedHidden,
    focusedMasked,
    windowStart,
    windowEnd,
    visibleTrophies,
    globalCounts,
    globalUnlocked,
    globalTotal,
    globalPercent,
    globalLevel,
    syncing,
    syncNote,
    closing,
    openGameAt,
    openTrophyAt,
    handleWheel,
    syncTrophies,
  } = useTrophyModal({
    game,
    onClose,
    onViewChange: animateView,
    onResetLayout: resetLayout,
  });

  useEffect(() => {
    panelRef.current?.focus();
    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    animateView(1);
     
  }, []);

  // Rail vertical : la ligne active est amenée au point focal (~35 % du haut)
  // et toute la liste glisse avec elle. La mesure ne lit que des coordonnées
  // statiques (`offsetTop` / `offsetHeight`) et ne tourne qu'au changement de
  // sélection ou de taille de fenêtre.
  useLayoutEffect(() => {
    const viewport = listRef.current;
    const rail = railRef.current;
    if (!viewport || !rail) return;

    const update = () => {
      const row = rowsRef.current[cursor];
      if (!row) {
        setOffsetY(0);
        return;
      }
      const topInRail = offsetWithinRail(row, rail);
      const focusLine = viewport.clientHeight * 0.35;
      const desired = topInRail + row.offsetHeight / 2 - focusLine;
      // La marge basse du conteneur reste libre : le cadre de la dernière
      // ligne ne touche jamais le bord du pied de page.
      const paddingBottom =
        parseFloat(window.getComputedStyle(viewport).paddingBottom) || 0;
      const max = Math.max(
        0,
        rail.offsetHeight - viewport.clientHeight + paddingBottom,
      );
      setOffsetY(Math.min(max, Math.max(0, desired)));
    };

    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [cursor, level, trophies.length, games.length]);

  // Cadre de sélection : un seul élément blanc, déplacé et redimensionné par
  // ressort critiquement amorti — la boucle s'arrête dès qu'il est posé.
  useEffect(() => {
    const row = rowsRef.current[cursor];
    const rail = railRef.current;
    const frame = frameRef.current;
    if (!rail || !frame) return;

    // Pendant le chargement, une erreur ou une liste vide, aucune ligne
    // n'existe : le cadre reste caché au lieu de figer sur l'ancienne ligne.
    if (!row) {
      cancelAnimationFrame(frameRaf.current);
      frameRaf.current = 0;
      frameState.current.placed = false;
      frame.style.opacity = "0";
      return;
    }
    frame.style.opacity = "1";

    const goal = {
      x: row.offsetLeft,
      y: offsetWithinRail(row, rail),
      w: row.offsetWidth,
      h: row.offsetHeight,
    };

    const state = frameState.current;
    const paint = () => {
      frame.style.transform = `translate3d(${state.x.toFixed(2)}px, ${state.y.toFixed(
        2,
      )}px, 0)`;
      frame.style.width = `${state.w.toFixed(2)}px`;
      frame.style.height = `${state.h.toFixed(2)}px`;
    };

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (!state.placed || reduced) {
      state.x = goal.x;
      state.y = goal.y;
      state.w = goal.w;
      state.h = goal.h;
      state.vx = 0;
      state.vy = 0;
      state.vw = 0;
      state.vh = 0;
      state.placed = true;
      paint();
      return;
    }

    state.vx += (goal.x - state.x) * FRAME_OMEGA * FRAME_START_IMPULSE;
    state.vy += (goal.y - state.y) * FRAME_OMEGA * FRAME_START_IMPULSE;
    state.vw += (goal.w - state.w) * FRAME_OMEGA * FRAME_START_IMPULSE;
    state.vh += (goal.h - state.h) * FRAME_OMEGA * FRAME_START_IMPULSE;

    const step = (
      current: number,
      velocity: number,
      goalValue: number,
      dt: number,
      decay: number,
    ): [number, number] => {
      const displacement = current - goalValue;
      const temp = (velocity + FRAME_OMEGA * displacement) * dt;
      return [
        goalValue + (displacement + temp) * decay,
        (velocity - FRAME_OMEGA * temp) * decay,
      ];
    };

    let last = performance.now();
    const tick = (time: number) => {
      const dt = Math.min(FRAME_MAX_DT, Math.max(0, (time - last) / 1000));
      last = time;
      const decay = dt > 0 ? Math.exp(-FRAME_OMEGA * dt) : 1;

      [state.x, state.vx] = step(state.x, state.vx, goal.x, dt, decay);
      [state.y, state.vy] = step(state.y, state.vy, goal.y, dt, decay);
      [state.w, state.vw] = step(state.w, state.vw, goal.w, dt, decay);
      [state.h, state.vh] = step(state.h, state.vh, goal.h, dt, decay);
      paint();

      const settled =
        Math.abs(state.x - goal.x) < 0.15 &&
        Math.abs(state.y - goal.y) < 0.15 &&
        Math.abs(state.w - goal.w) < 0.15 &&
        Math.abs(state.h - goal.h) < 0.15 &&
        Math.abs(state.vx) < 0.15 &&
        Math.abs(state.vy) < 0.15 &&
        Math.abs(state.vw) < 0.15 &&
        Math.abs(state.vh) < 0.15;

      if (settled) {
        state.x = goal.x;
        state.y = goal.y;
        state.w = goal.w;
        state.h = goal.h;
        state.vx = 0;
        state.vy = 0;
        state.vw = 0;
        state.vh = 0;
        paint();
        frameRaf.current = 0;
        return;
      }
      frameRaf.current = requestAnimationFrame(tick);
    };

    cancelAnimationFrame(frameRaf.current);
    frameRaf.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameRaf.current);
      frameRaf.current = 0;
    };
     
  }, [cursor, level, trophies.length, games.length]);

  const rankMeta = (rank: string) => RANK_META[rank] ?? RANK_META.bronze;

  // Action manuelle : même action au clic, à Options et au Triangle.
  const syncButton = (
    <button
      type="button"
      onClick={(event) => {
        if (shouldIgnoreClick(event)) return;
        syncTrophies();
      }}
      disabled={syncing}
      aria-label="Synchroniser les trophées"
      className="flex items-center gap-[calc(8*var(--u))] rounded-[calc(2*var(--u))] border border-white/40 bg-white/10 px-[calc(12*var(--u))] py-[calc(6*var(--u))] text-[max(12px,calc(12*var(--u)))] text-white outline-none transition-colors duration-200 hover:bg-white/20 disabled:opacity-60"
      style={{ ...SST_STYLE, fontWeight: 700 }}
    >
      <img
        src="/buttons/PS4_Triangle.png"
        alt=""
        className={`h-[calc(16*var(--u))] w-[calc(16*var(--u))] shrink-0 object-contain ${syncing ? "animate-pulse" : ""}`}
      />
      <span className={syncing ? "animate-pulse" : undefined}>
        {syncing ? "Synchronisation…" : "Synchroniser les trophées"}
      </span>
    </button>
  );

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Trophées"
      className="ps4-trophies fixed inset-0 z-50 flex flex-col overflow-hidden text-white outline-none"
      style={{
        ...SST_STYLE,
        background:
          "linear-gradient(180deg, #003791 0%, #00439C 42%, #021029 100%)",
        opacity: visible && !closing ? 1 : 0,
        transform:
          visible && !closing
            ? "translate3d(0, 0, 0)"
            : "translate3d(0, 22px, 0)",
        transitionProperty: "opacity, transform",
        transitionDuration: `${ANIM_MS}ms`,
        transitionTimingFunction: ANIM_EASE,
      }}
      onWheel={handleWheel}
    >
      <div
        className="flex min-h-0 flex-1 flex-col"
        style={{
          opacity: viewVisible ? 1 : 0,
          transform: `translate3d(${viewOffset}px, 0, 0)`,
          transition: `transform ${ANIM_MS}ms ${ANIM_EASE}, opacity ${ANIM_MS}ms ${ANIM_EASE}`,
        }}
      >
        <header className="shrink-0 px-[calc(40*var(--u))] pt-[calc(24*var(--u))]">
          {level === 0 ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-[calc(16*var(--u))]">
                <div className="flex items-center gap-[calc(16*var(--u))]">
                  <h2
                    className="text-[max(22px,calc(38*var(--u)))] leading-none tracking-wide text-white"
                    style={{ ...SST_STYLE, fontWeight: 700 }}
                  >
                    Trophées
                  </h2>
                  <span
                    className="flex h-[calc(28*var(--u))] items-center gap-[calc(6*var(--u))] rounded-[calc(2*var(--u))] border border-white/40 bg-white/10 px-[calc(10*var(--u))]"
                    style={{ ...SST_STYLE, fontWeight: 700 }}
                    title={`Niveau de trophées ${globalLevel}`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-[calc(16*var(--u))] w-[calc(16*var(--u))]"
                      fill="#F5C451"
                      aria-hidden="true"
                    >
                      <path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" />
                    </svg>
                    <span className="text-[max(12px,calc(14*var(--u)))]">{globalLevel}</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-[calc(28*var(--u))] gap-y-[calc(8*var(--u))]">
                  {TROPHY_COUNTS.map((item) => (
                    <div key={item.key} className="flex items-center gap-[calc(8*var(--u))]">
                      <img
                        src={item.icon}
                        alt=""
                        className="h-[calc(28*var(--u))] w-[calc(28*var(--u))] object-contain"
                      />
                      <span
                        className="text-[max(13px,calc(20*var(--u)))] text-white"
                        style={{ ...SST_STYLE, fontWeight: 700 }}
                      >
                        {globalCounts[item.key]}
                      </span>
                      <span
                        className="text-[max(10px,calc(10*var(--u)))] uppercase tracking-[0.2em] text-white/60"
                        style={{ ...SST_STYLE, fontWeight: 600 }}
                      >
                        {item.label}
                      </span>
                    </div>
                  ))}
                  {syncButton}
                </div>
              </div>

              {syncNote ? (
                <p
                  className="mt-[calc(8*var(--u))] text-[max(12px,calc(12*var(--u)))] text-white/70"
                  style={{ ...SST_STYLE, fontWeight: 600 }}
                  role="status"
                >
                  {syncNote}
                </p>
              ) : null}

              <div className="mt-[calc(16*var(--u))] flex items-center gap-[calc(16*var(--u))]">
                <div className="max-w-[calc(420*var(--u))] flex-1">
                  <ProgressBar percent={globalPercent} />
                </div>
                <span
                  className="text-[max(12px,calc(15*var(--u)))] text-white"
                  style={{ ...SST_STYLE, fontWeight: 700 }}
                >
                  {formatPercent(globalPercent)}
                </span>
                <span
                  className="text-[max(12px,calc(13*var(--u)))] text-white/60"
                  style={{ ...SST_STYLE, fontWeight: 600 }}
                >
                  {globalUnlocked} / {globalTotal} trophées
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-[calc(32*var(--u))] gap-y-[calc(12*var(--u))]">
                <div className="flex items-center gap-[calc(16*var(--u))]">
                  <div className="h-[calc(56*var(--u))] w-[calc(56*var(--u))] shrink-0 overflow-hidden rounded-[calc(2*var(--u))] border border-white/30 bg-white/10">
                    {activeGame.cover_url ? (
                      <img
                        src={activeGame.cover_url}
                        alt=""
                        draggable={false}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-[max(13px,calc(20*var(--u)))] font-bold text-white/40">
                        {activeGame.title.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 max-w-[calc(360*var(--u))]">
                    <h2
                      className="truncate text-[max(16px,calc(26*var(--u)))] leading-tight text-white"
                      style={{ ...SST_STYLE, fontWeight: 700 }}
                    >
                      {activeGame.title}
                    </h2>
                    <p
                      className="mt-[calc(4*var(--u))] text-[max(12px,calc(12*var(--u)))] text-white/60"
                      style={{ ...SST_STYLE, fontWeight: 600 }}
                    >
                      {report
                        ? `${report.unlocked} / ${report.total} trophées${
                            report.offline ? " · cache hors ligne" : ""
                          }`
                        : "Chargement des trophées…"}
                    </p>
                  </div>
                </div>

                <div className="ml-auto flex flex-wrap items-center gap-x-[calc(24*var(--u))] gap-y-[calc(8*var(--u))]">
                  {TROPHY_COUNTS.map((item) => (
                    <div key={item.key} className="flex items-center gap-[calc(8*var(--u))]">
                      <img
                        src={item.icon}
                        alt=""
                        className="h-[calc(24*var(--u))] w-[calc(24*var(--u))] object-contain"
                      />
                      <span
                        className="text-[max(12px,calc(18*var(--u)))] text-white"
                        style={{ ...SST_STYLE, fontWeight: 700 }}
                      >
                        {report?.counts[item.key] ?? 0}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-[calc(16*var(--u))] flex flex-wrap items-center gap-[calc(16*var(--u))]">
                <div className="max-w-[calc(420*var(--u))] flex-1">
                  <ProgressBar percent={report?.progress ?? 0} />
                </div>
                <span
                  className="text-[max(12px,calc(15*var(--u)))] text-white"
                  style={{ ...SST_STYLE, fontWeight: 700 }}
                >
                  {formatPercent(report?.progress ?? 0)}
                </span>
                {syncButton}
                {syncNote ? (
                  <span
                    className="text-[max(12px,calc(12*var(--u)))] text-white/70"
                    style={{ ...SST_STYLE, fontWeight: 600 }}
                    role="status"
                  >
                    {syncNote}
                  </span>
                ) : null}
              </div>
            </>
          )}
        </header>

        <div
          ref={listRef}
          className="ps4-trophies-scroll relative mt-[calc(12*var(--u))] min-h-0 flex-1 overflow-hidden px-[calc(40*var(--u))] pb-[calc(8*var(--u))]"
        >
          <div
            ref={railRef}
            className="relative will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ transform: `translate3d(0, -${offsetY}px, 0)` }}
          >
            {/* Cadre blanc unique : glisse et s'étire d'une ligne à l'autre. */}
            <div
              ref={frameRef}
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 z-0 rounded-[calc(2*var(--u))] border-[calc(2*var(--u))] border-white bg-white/[0.10] shadow-[0_0_18px_rgba(120,190,255,0.38)]"
              style={{ width: 0, height: 0, opacity: 0, willChange: "transform" }}
            />

            {level === 0 ? (
              <ul className="relative flex flex-col">
                {games.map((entry, index) => {
                  const entryReport = stats[entry.id] ?? null;
                  const percent = stats[entry.id]?.progress ?? 0;
                  const isFocused = index === gamesCursor;
                  return (
                    <li
                      key={entry.id}
                      ref={(node) => {
                        rowsRef.current[index] = node;
                      }}
                      style={{ height: rowHeight(GAME_ROW_HEIGHT) }}
                      className="relative z-10 shrink-0 border-t border-white/[0.14] first:border-t-0"
                    >
                      <button
                        type="button"
                        onClick={(event) => {
                          if (shouldIgnoreClick(event)) return;
                          openGameAt(entry, index);
                        }}
                        aria-current={isFocused ? "true" : undefined}
                        className="flex h-full w-full items-center gap-[calc(20*var(--u))] px-[calc(16*var(--u))] text-left outline-none"
                      >
                        <div className="h-[calc(62*var(--u))] w-[calc(62*var(--u))] shrink-0 overflow-hidden rounded-[calc(2*var(--u))] border border-white/30 bg-white/10">
                          {entry.cover_url ? (
                            <img
                              src={entry.cover_url}
                              alt=""
                              draggable={false}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span
                              className="flex h-full w-full items-center justify-center text-[max(12px,calc(18*var(--u)))] text-white/40"
                              style={{ ...SST_STYLE, fontWeight: 700 }}
                            >
                              {entry.title.slice(0, 1).toUpperCase()}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p
                            className="truncate text-[max(13px,calc(19*var(--u)))] leading-tight text-white"
                            style={{ ...SST_STYLE, fontWeight: 700 }}
                          >
                            {entry.title}
                          </p>
                          <div className="mt-[calc(8*var(--u))] flex flex-wrap items-center gap-x-[calc(16*var(--u))] gap-y-[calc(4*var(--u))]">
                            {TROPHY_COUNTS.map((item) => (
                              <span
                                key={item.key}
                                className="flex items-center gap-[calc(6*var(--u))]"
                              >
                                <img
                                  src={item.icon}
                                  alt=""
                                  className="h-[calc(16*var(--u))] w-[calc(16*var(--u))] object-contain"
                                />
                                <span
                                  className="text-[max(12px,calc(12*var(--u)))] text-white/85"
                                  style={{ ...SST_STYLE, fontWeight: 700 }}
                                >
                                  {entryReport?.counts[item.key] ?? 0}
                                </span>
                              </span>
                            ))}
                          </div>
                          <div className="mt-[calc(8*var(--u))] max-w-[calc(420*var(--u))]">
                            <ProgressBar percent={percent} />
                          </div>
                        </div>

                        <div className="w-[calc(92*var(--u))] shrink-0 text-right">
                          <p
                            className="text-[max(14px,calc(22*var(--u)))] leading-none text-white"
                            style={{ ...SST_STYLE, fontWeight: 700 }}
                          >
                            {entryReport ? formatPercent(percent) : "—"}
                          </p>
                          <p
                            className="mt-[calc(4*var(--u))] text-[max(11px,calc(11*var(--u)))] text-white/55"
                            style={{ ...SST_STYLE, fontWeight: 600 }}
                          >
                            {entryReport
                              ? `${entryReport.unlocked} / ${entryReport.total}`
                              : entry.steam_appid
                                ? "Chargement"
                                : "Pas de trophées"}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : error ? (
              <p
                className="px-[calc(8*var(--u))] py-[calc(48*var(--u))] text-center text-[max(12px,calc(15*var(--u)))] text-red-200"
                style={{ ...SST_STYLE, fontWeight: 600 }}
              >
                {error}
              </p>
            ) : !report ? (
              <p
                className="px-[calc(8*var(--u))] py-[calc(48*var(--u))] text-center text-[max(12px,calc(15*var(--u)))] text-white/60"
                style={{ ...SST_STYLE, fontWeight: 600 }}
              >
                Chargement des trophées…
              </p>
            ) : trophies.length === 0 ? (
              <p
                className="px-[calc(8*var(--u))] py-[calc(48*var(--u))] text-center text-[max(12px,calc(15*var(--u)))] text-white/60"
                style={{ ...SST_STYLE, fontWeight: 600 }}
              >
                Aucun trophée disponible pour ce jeu.
              </p>
            ) : (
              <ul className="relative flex flex-col">
                {windowStart > 0 ? (
                  <li
                    aria-hidden="true"
                    className="shrink-0"
                    style={{ height: rowHeight(windowStart * TROPHY_ROW_HEIGHT) }}
                  />
                ) : null}
                {visibleTrophies.map((trophy, offset) => {
                  const index = windowStart + offset;
                  const meta = rankMeta(trophy.rank);
                  const isFocused = index === selectedIndex;
                  const description = trophy.description.trim();
                  const maskedTrophy = isMasked(trophy);

                  return (
                    <li
                      key={trophy.id}
                      ref={(node) => {
                        rowsRef.current[index] = node;
                      }}
                      style={{ height: rowHeight(TROPHY_ROW_HEIGHT) }}
                      className="relative z-10 shrink-0 border-t border-white/[0.14] first:border-t-0"
                    >
                      <button
                        type="button"
                        onClick={(event) => {
                          if (shouldIgnoreClick(event)) return;
                          openTrophyAt(index);
                        }}
                        aria-current={isFocused ? "true" : undefined}
                        className="flex h-full w-full items-center gap-[calc(20*var(--u))] overflow-hidden px-[calc(16*var(--u))] py-[calc(12*var(--u))] text-left outline-none"
                      >
                        <div className="flex h-[calc(64*var(--u))] w-[calc(64*var(--u))] shrink-0 items-center justify-center rounded-[calc(2*var(--u))] border border-white/25 bg-white/10 p-[calc(8*var(--u))]">
                          <img
                            src={maskedTrophy ? LOCKED_ICON : trophyImage(trophy)}
                            alt=""
                            draggable={false}
                            className={`h-full w-full object-contain ${
                              maskedTrophy
                                ? "opacity-70"
                                : trophyImageClass(trophy)
                            }`}
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p
                            className="truncate text-[max(13px,calc(20*var(--u)))] leading-tight text-white"
                            style={{ ...SST_STYLE, fontWeight: 700 }}
                          >
                            {maskedTrophy ? "Trophée masqué" : displayName(trophy)}
                          </p>
                          <p
                            className="mt-[calc(4*var(--u))] line-clamp-2 text-[max(12px,calc(14*var(--u)))] leading-snug text-white/75"
                            style={{ ...SST_STYLE, fontWeight: 600 }}
                          >
                            {maskedTrophy
                              ? "Appuyez sur Carré pour révéler ce trophée."
                              : description
                                ? description
                                : trophy.unlocked
                                  ? "Description indisponible"
                                  : "Trophée masqué • Verrouillé"}
                          </p>
                        </div>

                        <div className="shrink-0 pl-[calc(8*var(--u))] text-right">
                          <div className="flex items-center justify-end gap-[calc(8*var(--u))]">
                            <img
                              src={meta.icon}
                              alt=""
                              className="h-[calc(20*var(--u))] w-[calc(20*var(--u))] object-contain"
                            />
                            <span
                              className="text-[max(12px,calc(14*var(--u)))] text-white"
                              style={{ ...SST_STYLE, fontWeight: 700 }}
                            >
                              {meta.label}
                            </span>
                          </div>
                          <p
                            className="mt-[calc(6*var(--u))] flex items-center justify-end gap-[calc(6*var(--u))] text-[max(12px,calc(12*var(--u)))] text-white/70"
                            style={{ ...SST_STYLE, fontWeight: 600 }}
                          >
                            <RarityPyramid percent={trophy.percent} />
                            {rarityText(trophy)}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
                {windowEnd < trophies.length ? (
                  <li
                    aria-hidden="true"
                    className="shrink-0"
                    style={{
                      height: rowHeight((trophies.length - windowEnd) * TROPHY_ROW_HEIGHT),
                    }}
                  />
                ) : null}
              </ul>
            )}
          </div>
        </div>
      </div>

      <footer className="relative z-10 flex shrink-0 flex-wrap items-center gap-x-[calc(32*var(--u))] gap-y-[calc(8*var(--u))] border-t border-white/[0.14] px-[calc(40*var(--u))] py-[calc(12*var(--u))] text-[max(12px,calc(13*var(--u)))] text-white/70">
        <span className="flex items-center gap-[calc(8*var(--u))]">
          <img src="/buttons/PS4_Cross.png" alt="" className={HINT_ICON} />
          {level === 0 ? "Ouvrir" : "Détails"}
        </span>
        {level === 1 && focusedHidden ? (
          <span className="flex items-center gap-[calc(8*var(--u))]">
            <img src="/buttons/PS4_Square.png" alt="" className={HINT_ICON} />
            <span style={{ ...SST_STYLE, fontWeight: 600 }}>
              {focusedMasked
                ? "Afficher les informations"
                : "Masquer les informations"}
            </span>
          </span>
        ) : null}
        <span className="flex items-center gap-[calc(8*var(--u))]">
          <img src="/buttons/PS4_Circle.png" alt="" className={HINT_ICON} />
          <span style={{ ...SST_STYLE, fontWeight: 600 }}>
            {level === 0 ? "Fermer" : "Retour"}
          </span>
        </span>
        <span className="flex items-center gap-[calc(8*var(--u))]">
          <img src="/buttons/PS4_Triangle.png" alt="" className={HINT_ICON} />
          <span style={{ ...SST_STYLE, fontWeight: 600 }}>
            {syncing ? "Synchronisation…" : "Synchroniser"}
          </span>
        </span>
        <span className="flex items-center gap-[calc(6*var(--u))]">
          <img src="/buttons/PS4_Dpad_Up.png" alt="" className={HINT_ICON} />
          <img src="/buttons/PS4_Dpad_Down.png" alt="" className={HINT_ICON} />
          <span style={{ ...SST_STYLE, fontWeight: 600 }}>Parcourir</span>
        </span>
        <span
          className="ml-auto truncate text-white/40"
          style={{ ...SST_STYLE, fontWeight: 600 }}
        >
          {level === 0 ? "Trophées" : activeGame.title}
        </span>
      </footer>

      {detailOpen && focused ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 px-[calc(40*var(--u))] py-[calc(40*var(--u))]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Détails du trophée ${displayName(focused)}`}
            className="w-full max-w-[calc(760*var(--u))] rounded-[calc(2*var(--u))] border-[calc(2*var(--u))] border-white px-[calc(36*var(--u))] py-[calc(32*var(--u))] shadow-[0_0_40px_rgba(0,0,0,0.65)]"
            style={{
              background:
                "linear-gradient(180deg, rgba(0,67,156,0.96) 0%, rgba(0,38,99,0.97) 55%, rgba(2,16,41,0.98) 100%)",
            }}
          >
            <div className="flex items-start gap-[calc(28*var(--u))]">
              <div className="flex h-[calc(120*var(--u))] w-[calc(120*var(--u))] shrink-0 items-center justify-center rounded-[calc(2*var(--u))] border border-white/25 bg-white/10 p-[calc(12*var(--u))]">
                <img
                  src={focusedMasked ? LOCKED_ICON : trophyImage(focused)}
                  alt=""
                  className={`h-full w-full object-contain ${
                    focusedMasked ? "opacity-70" : trophyImageClass(focused)
                  }`}
                />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-[calc(10*var(--u))]">
                  <img
                    src={rankMeta(focused.rank).icon}
                    alt=""
                    className="h-[calc(24*var(--u))] w-[calc(24*var(--u))] object-contain"
                  />
                  <span
                    className="text-[max(12px,calc(13*var(--u)))] uppercase tracking-[0.24em] text-white/65"
                    style={{ ...SST_STYLE, fontWeight: 600 }}
                  >
                    {rankMeta(focused.rank).label}
                  </span>
                </div>

                <h3
                  className="mt-[calc(8*var(--u))] text-[max(17px,calc(28*var(--u)))] leading-tight text-white"
                  style={{ ...SST_STYLE, fontWeight: 700 }}
                >
                  {focusedMasked ? "Trophée masqué" : displayName(focused)}
                </h3>

                <p
                  className="mt-[calc(12*var(--u))] text-[max(12px,calc(16*var(--u)))] leading-snug text-white/80"
                  style={{ ...SST_STYLE, fontWeight: 600 }}
                >
                  {focusedMasked
                    ? "Appuyez sur Carré pour révéler ce trophée."
                    : focused.description.trim()
                      ? focused.description
                      : focused.unlocked
                        ? "Description indisponible"
                        : "Trophée masqué • Verrouillé"}
                </p>

                <div
                  className="mt-[calc(20*var(--u))] flex flex-wrap items-center gap-[calc(12*var(--u))] text-[max(12px,calc(14*var(--u)))]"
                  style={{ ...SST_STYLE, fontWeight: 600 }}
                >
                  <span className="flex items-center gap-[calc(8*var(--u))] rounded-[calc(2*var(--u))] border border-white/25 bg-white/10 px-[calc(10*var(--u))] py-[calc(4*var(--u))] text-white/85">
                    <RarityPyramid percent={focused.percent} />
                    {rarityText(focused)}
                  </span>
                  <span className="text-white/65">
                    {focused.unlocked
                      ? formatUnlockDate(focused.unlocked_at)
                        ? `Débloqué le ${formatUnlockDate(focused.unlocked_at)}`
                        : "Débloqué"
                      : "Verrouillé"}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-[calc(28*var(--u))] flex items-center gap-[calc(28*var(--u))] border-t border-white/[0.14] pt-[calc(16*var(--u))] text-[max(12px,calc(12*var(--u)))] text-white/60">
              <span
                className="flex items-center gap-[calc(8*var(--u))]"
                style={{ ...SST_STYLE, fontWeight: 600 }}
              >
                <img
                  src="/buttons/PS4_Circle.png"
                  alt=""
                  className="h-[calc(20*var(--u))] w-[calc(20*var(--u))] object-contain"
                />
                Retour
              </span>
              <span
                className="ml-auto truncate"
                style={{ ...SST_STYLE, fontWeight: 600 }}
              >
                {activeGame.title}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
