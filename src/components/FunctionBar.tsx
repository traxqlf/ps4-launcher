import { useEffect, useRef, useState } from "react";
import {
  getInputMode,
  hasSystemModifier,
  isTypingTarget,
  shouldIgnoreClick,
} from "../hooks/useGamepad";
import { playNav } from "../utils/ps4Audio";
import { avatarSrc } from "../utils/avatar";
import type { UserProfile } from "../types";
import { Ps4Clock } from "./Ps4Clock";

// Barre de fonctions : le focus est un cadre blanc unique, sans fond permanent.
// Trophées, Ajouter un jeu, Profil, Audio, Alimentation.
const HEADER_COUNT = 5;
const HEADER_TRANSITION =
  "color 200ms ease, opacity 200ms ease, border-color 200ms ease, background-color 200ms ease, box-shadow 200ms ease, transform 200ms ease, filter 200ms ease";

export interface FunctionBarHandle {
  move: (delta: number) => void;
  activate: () => void;
  leave: () => void;
}

export interface FunctionBarProps {
  /** Mode système actif : clavier capturé et cadre de focus visible. */
  active: boolean;
  inputBlocked: boolean;
  canOpenTrophies: boolean;
  busy: boolean;
  bgmMuted: boolean;
  profile: UserProfile | null;
  batteryLevel: number | null;
  clockPaused: boolean;
  onTrophies: () => void;
  onAddGame: () => void;
  onProfile: () => void;
  onAudio: () => void;
  onPower: () => void;
  /** Quitte le mode système (le bruitage de navigation est joué ici). */
  onLeave: () => void;
  controlRef?: { current: FunctionBarHandle | null };
}

/** Icône batterie PS4 : coque et trois barres, affichée dès qu'une manette répond. */
function ControllerBattery({ level }: { level: number }) {
  const bars = level >= 75 ? 3 : level >= 40 ? 2 : level >= 15 ? 1 : 0;
  return (
    <span
      role="img"
      aria-label={`Batterie de la manette : ${level} %`}
      title={`Manette : ${level} %`}
      className="flex items-center"
    >
      <span className="relative flex h-[calc(22*var(--u))] w-[calc(46*var(--u))] items-center gap-[calc(3*var(--u))] rounded-[calc(3*var(--u))] border border-white/60 px-[calc(3*var(--u))]">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className={`h-[calc(10*var(--u))] flex-1 rounded-[1px] ${
              index < bars ? "bg-white" : "bg-white/20"
            }`}
          />
        ))}
        <span className="absolute -right-[calc(5*var(--u))] h-[calc(8*var(--u))] w-[calc(3*var(--u))] rounded-r-[1px] bg-white/60" />
      </span>
    </span>
  );
}

/**
 * Barre de fonctions du haut de l'accueil.
 *
 * Elle possède son focus, sa capture clavier et ses règles de répétition.
 * Le parent pilote la manette via `controlRef` (déplacer, valider, quitter).
 */
export function FunctionBar({
  active,
  inputBlocked,
  canOpenTrophies,
  busy,
  bgmMuted,
  profile,
  batteryLevel,
  clockPaused,
  onTrophies,
  onAddGame,
  onProfile,
  onAudio,
  onPower,
  onLeave,
  controlRef,
}: FunctionBarProps) {
  const [headerIndex, setHeaderIndex] = useState(0);
  const headerIndexRef = useRef(0);
  headerIndexRef.current = headerIndex;
  const lastNavRef = useRef(0);
  const keyDownRef = useRef<(event: KeyboardEvent) => void>(() => {});

  function focusHeader(index: number) {
    headerIndexRef.current = index;
    setHeaderIndex(index);
  }

  /** Survol de la barre de fonctions : ignoré hors mode souris. */
  function hoverHeader(index: number) {
    if (getInputMode() !== "mouse") return;
    focusHeader(index);
  }

  function moveHeader(delta: number) {
    const next = Math.max(
      0,
      Math.min(HEADER_COUNT - 1, headerIndexRef.current + delta),
    );
    if (next === headerIndexRef.current) return;
    focusHeader(next);
    playNav();
  }

  function leaveHeader() {
    playNav();
    onLeave();
  }

  function activateHeader() {
    if (headerIndexRef.current === 0) onTrophies();
    else if (headerIndexRef.current === 1) onAddGame();
    else if (headerIndexRef.current === 2) onProfile();
    else if (headerIndexRef.current === 3) onAudio();
    else onPower();
  }

  function headerFocusClass(index: number) {
    if (!active) return "border-transparent";
    return headerIndex === index
      ? "border-white bg-white/15 !text-white !opacity-100 shadow-[0_0_calc(22*var(--u))_rgba(255,255,255,0.5)]"
      : "border-transparent !opacity-75";
  }

  keyDownRef.current = (event) => {
    if (hasSystemModifier(event)) return;
    if (isTypingTarget(event.target)) return;

    const id = event.key.toLowerCase();
    const up = id === "arrowup" || id === "z" || id === "w";
    const down = id === "arrowdown" || id === "s";
    // A reste la validation : la gauche clavier est Q ou la flèche.
    const left = id === "arrowleft" || id === "q";
    const right = id === "arrowright" || id === "d";
    const confirm = id === "a" || id === "enter";
    const back = id === "b" || id === "escape" || id === "backspace";
    if (!up && !down && !left && !right && !confirm && !back) return;

    // Zone verrouillée : aucun raccourci global (ruban, lancement) ne passe.
    event.preventDefault();
    event.stopImmediatePropagation();

    if (back || down) {
      // Un appui maintenu ne doit pas enchaîner plusieurs sorties.
      if (event.repeat) return;
      leaveHeader();
      return;
    }
    if (confirm) {
      if (!event.repeat) activateHeader();
      return;
    }
    if (up) return;

    // Appui maintenu : répétition lente, comme la croix directionnelle.
    const now = performance.now();
    if (event.repeat && now - lastNavRef.current < 160) return;
    lastNavRef.current = now;
    moveHeader(left ? -1 : 1);
  };

  // Capture : ce listener passe avant le hook gamepad global d'App.
  useEffect(() => {
    if (!active || inputBlocked) return;
    const onKeyDown = (event: KeyboardEvent) => keyDownRef.current(event);
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [active, inputBlocked]);

  if (controlRef) {
    controlRef.current = {
      move: moveHeader,
      activate: activateHeader,
      leave: leaveHeader,
    };
  }

  return (
    <header className="ps4-topbar">
      <div className="ps4-top-left">
        <button
          type="button"
          onClick={(event) => {
            if (shouldIgnoreClick(event)) return;
            onTrophies();
          }}
          onMouseEnter={() => hoverHeader(0)}
          onFocus={() => focusHeader(0)}
          disabled={!canOpenTrophies}
          title={
            canOpenTrophies
              ? "Trophées du jeu sélectionné"
              : "Sélectionnez un jeu avec un AppID Steam"
          }
          style={{ transition: HEADER_TRANSITION }}
          className={`ps4-top-button rounded-[calc(6*var(--u))] border-[calc(2*var(--u))] px-[calc(14*var(--u))] py-[calc(8*var(--u))] ${headerFocusClass(0)}`}
        >
          <img
            src="/trophies/hide.png"
            alt=""
            className="ps4-top-icon object-contain brightness-0 invert"
          />
          <span>Trophées</span>
        </button>

        <button
          type="button"
          onClick={(event) => {
            if (shouldIgnoreClick(event)) return;
            onAddGame();
          }}
          onMouseEnter={() => hoverHeader(1)}
          onFocus={() => focusHeader(1)}
          disabled={busy}
          style={{ transition: HEADER_TRANSITION }}
          className={`ps4-top-button rounded-[calc(6*var(--u))] border-[calc(2*var(--u))] px-[calc(14*var(--u))] py-[calc(8*var(--u))] ${headerFocusClass(1)}`}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            className={`ps4-plus ${
              active && headerIndex === 1 ? "!text-white" : ""
            }`}
            aria-hidden="true"
          >
            <path d="M12 5.5v13M5.5 12h13" />
          </svg>
          <span>Ajouter un jeu</span>
        </button>
      </div>

      <div className="ps4-top-right">
        <button
          type="button"
          onClick={(event) => {
            if (shouldIgnoreClick(event)) return;
            onProfile();
          }}
          onMouseEnter={() => hoverHeader(2)}
          onFocus={() => focusHeader(2)}
          title={profile ? `${profile.username} — En ligne` : "Profil du joueur"}
          aria-label="Ouvrir le profil du joueur"
          style={{ transition: HEADER_TRANSITION }}
          className={`ps4-user flex items-center gap-[calc(18*var(--u))] rounded-[calc(6*var(--u))] border-[calc(2*var(--u))] py-[calc(4*var(--u))] pl-[calc(4*var(--u))] pr-[calc(16*var(--u))] hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline focus-visible:[outline-width:calc(2*var(--u))] focus-visible:[outline-offset:calc(2*var(--u))] focus-visible:outline-white/70 ${headerFocusClass(2)}`}
        >
          <span className="ps4-avatar overflow-hidden">
            {profile?.avatar_data_url ? (
              <img
                src={avatarSrc(profile.avatar_data_url) ?? ""}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              (profile?.username ?? "Thibault").slice(0, 1).toUpperCase()
            )}
          </span>
          <span className="ps4-username">
            {profile?.username ?? "Thibault"}
          </span>
          <span
            className="ps4-online"
            style={{
              background: "#3ddc84",
              boxShadow: "0 0 calc(10 * var(--u)) rgba(61, 220, 132, 0.9)",
            }}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          onClick={(event) => {
            if (shouldIgnoreClick(event)) return;
            onAudio();
          }}
          onMouseEnter={() => hoverHeader(3)}
          onFocus={() => focusHeader(3)}
          title="Paramètres audio et égaliseur"
          aria-label="Paramètres audio et égaliseur"
          aria-pressed={bgmMuted}
          style={{ transition: HEADER_TRANSITION }}
          className={`ps4-top-icon-button rounded-[calc(6*var(--u))] border-[calc(2*var(--u))] px-[calc(10*var(--u))] py-[calc(6*var(--u))] ${headerFocusClass(3)}`}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="ps4-mute-icon"
            aria-hidden="true"
          >
            <path d="M4 9.5h3.5L13 5.5v13L7.5 14.5H4z" />
            {bgmMuted ? (
              <path d="M17 9.5l5 5M22 9.5l-5 5" />
            ) : (
              <>
                <path d="M16.5 9a4.2 4.2 0 0 1 0 6" />
                <path d="M19.2 6.5a8 8 0 0 1 0 11" />
              </>
            )}
          </svg>
        </button>

        {batteryLevel !== null ? (
          <ControllerBattery level={batteryLevel} />
        ) : null}
        <Ps4Clock paused={clockPaused} />

        <button
          type="button"
          onClick={(event) => {
            if (shouldIgnoreClick(event)) return;
            onPower();
          }}
          onMouseEnter={() => hoverHeader(4)}
          onFocus={() => focusHeader(4)}
          title="Alimentation"
          aria-label="Alimentation"
          style={{ transition: HEADER_TRANSITION }}
          className={`ps4-top-icon-button rounded-[calc(6*var(--u))] border-[calc(2*var(--u))] px-[calc(10*var(--u))] py-[calc(6*var(--u))] ${headerFocusClass(4)}`}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            className="h-[calc(40*var(--u))] w-[calc(40*var(--u))]"
            aria-hidden="true"
          >
            <path d="M12 3.2v8.6" />
            <path d="M7.4 6.1a7.4 7.4 0 1 0 9.2 0" />
          </svg>
        </button>
      </div>
    </header>
  );
}
