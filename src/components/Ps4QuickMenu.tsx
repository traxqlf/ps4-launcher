/* Menu rapide PS4 (Orbis OS) : panneau latéral droit ouvert par le bouton PS,
   la touche P ou la touche Home. Même habillage que le panneau audio
   (AudioSettingsModal) : voile bleu nuit, panneau dégradé bleu roi translucide,
   lignes séparées par de fins filets, cadre blanc qui glisse d'une ligne à
   l'autre. La navigation clavier / manette est locale au panneau ; Ps4Home
   garde la main sur les actions et sur l'ouverture. */

import { useEffect, useRef, useState } from "react";
import {
  getInputMode,
  hasSystemModifier,
  shouldIgnoreClick,
} from "../hooks/useGamepad";
import { playNav } from "../utils/ps4Audio";

export type Ps4QuickRow = "app" | "audio" | "notifications" | "power";

export interface Ps4QuickMenuApp {
  title: string;
  coverUrl: string | null;
}

interface Ps4QuickMenuProps {
  open: boolean;
  /** Un panneau (audio) est ouvert par-dessus : le menu rapide ne lit plus les entrées. */
  suspended: boolean;
  index: number;
  app: Ps4QuickMenuApp | null;
  username: string;
  audioMuted: boolean;
  unread: number;
  getGamepads?: (() => (Gamepad | null)[]) | null;
  onFocus: (index: number) => void;
  onSelect: (row: Ps4QuickRow) => void;
  onClose: () => void;
}

// Police unique du projet : SST, appliquée en inline sur chaque contrôle.
const SST_STYLE = { fontFamily: "'SST', sans-serif" } as const;

// Glissement du panneau : même courbe d'inertie que le panneau audio.
const ANIM_MS = 320;
const ANIM_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const MOVE_REPEAT_MS = 160;
const PAD_REPEAT_MS = 180;

function RowIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex h-[calc(44*var(--u))] w-[calc(44*var(--u))] shrink-0 items-center justify-center rounded-full bg-white/10 text-white">
      {children}
    </span>
  );
}

function AppIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[calc(22*var(--u))] w-[calc(22*var(--u))]"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="3.4"
        y="5"
        width="17.2"
        height="14"
        rx="2.4"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M10 9.2v5.6l4.6-2.8L10 9.2Z"
        fill="currentColor"
      />
    </svg>
  );
}

function SpeakerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[calc(22*var(--u))] w-[calc(22*var(--u))]"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4.5 9.4h3.3L12 5.6v12.8l-4.2-3.8H4.5V9.4Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M15.2 9.2a3.9 3.9 0 0 1 0 5.6M17.8 6.6a7.6 7.6 0 0 1 0 10.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[calc(22*var(--u))] w-[calc(22*var(--u))]"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M6.2 16.2v-5.6a5.8 5.8 0 0 1 11.6 0v5.6l1.7 1.9H4.5l1.7-1.9ZM10 20.2a2.2 2.2 0 0 0 4 0"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PowerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[calc(22*var(--u))] w-[calc(22*var(--u))]"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 4.4v7.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M7.6 7.3a7.2 7.2 0 1 0 8.8 0"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="ml-auto h-[calc(18*var(--u))] w-[calc(18*var(--u))] shrink-0 text-white/40"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="m9.2 5.6 6.4 6.4-6.4 6.4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const ROW_TITLE =
  "block truncate text-[max(12px,calc(15*var(--u)))] font-light leading-tight text-white/95";
const ROW_SUBTITLE =
  "mt-[calc(2*var(--u))] block truncate text-[max(11px,calc(11*var(--u)))] text-white/55";

function QuickRowBody({
  row,
  app,
  audioMuted,
  unread,
}: {
  row: Ps4QuickRow;
  app: Ps4QuickMenuApp | null;
  audioMuted: boolean;
  unread: number;
}) {
  if (row === "app" && app) {
    return (
      <>
        <span className="flex h-[calc(44*var(--u))] w-[calc(44*var(--u))] shrink-0 items-center justify-center overflow-hidden rounded-[calc(3*var(--u))] border border-white/20 bg-white/10 text-white">
          {app.coverUrl ? (
            <img
              src={app.coverUrl}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <AppIcon />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span style={SST_STYLE} className={ROW_TITLE}>
            {app.title}
          </span>
          <span style={SST_STYLE} className={ROW_SUBTITLE}>
            Lancer le jeu
          </span>
        </span>
        <ChevronIcon />
      </>
    );
  }

  if (row === "audio") {
    return (
      <>
        <RowIcon>
          <SpeakerIcon />
        </RowIcon>
        <span className="min-w-0 flex-1">
          <span style={SST_STYLE} className={ROW_TITLE}>
            Son et périphériques
          </span>
          <span style={SST_STYLE} className={ROW_SUBTITLE}>
            {audioMuted ? "Muet" : "Mixage et égaliseur"}
          </span>
        </span>
        <ChevronIcon />
      </>
    );
  }

  if (row === "notifications") {
    return (
      <>
        <RowIcon>
          <BellIcon />
        </RowIcon>
        <span className="min-w-0 flex-1">
          <span style={SST_STYLE} className={ROW_TITLE}>
            Notifications
          </span>
          <span style={SST_STYLE} className={ROW_SUBTITLE}>
            {unread > 0
              ? `${unread} nouvelle${unread > 1 ? "s" : ""}`
              : "Aucune nouvelle notification"}
          </span>
        </span>
        {unread > 0 ? (
          <span
            style={SST_STYLE}
            className="ml-auto flex h-[calc(26*var(--u))] min-w-[calc(26*var(--u))] shrink-0 items-center justify-center rounded-full bg-[#0070D1] px-[calc(8*var(--u))] text-[max(11px,calc(11*var(--u)))] font-semibold text-white shadow-[0_0_10px_rgba(0,130,243,0.5)]"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : (
          <ChevronIcon />
        )}
      </>
    );
  }

  return (
    <>
      <RowIcon>
        <PowerIcon />
      </RowIcon>
      <span className="min-w-0 flex-1">
        <span style={SST_STYLE} className={ROW_TITLE}>
          Alimentation
        </span>
        <span style={SST_STYLE} className={ROW_SUBTITLE}>
          Fermer PulsePS4
        </span>
      </span>
    </>
  );
}

export function Ps4QuickMenu({
  open,
  suspended,
  index,
  app,
  username,
  audioMuted,
  unread,
  getGamepads,
  onFocus,
  onSelect,
  onClose,
}: Ps4QuickMenuProps) {
  // Le panneau survit à la fermeture pour jouer le glissement GPU.
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);

  const rows: Ps4QuickRow[] = app
    ? ["app", "audio", "notifications", "power"]
    : ["audio", "notifications", "power"];
  const activeIndex = Math.max(0, Math.min(rows.length - 1, index));

  const stateRef = useRef({ rows, activeIndex, onFocus, onSelect, onClose });
  stateRef.current = { rows, activeIndex, onFocus, onSelect, onClose };
  const lastNav = useRef(0);

  useEffect(() => {
    if (open) {
      setMounted(true);
      // Deux frames : le premier style (hors écran) doit être peint avant que
      // la transition ne parte, sinon la WebView la saute.
      let second = 1;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    setShown(false);
    const timer = window.setTimeout(() => setMounted(false), ANIM_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  function move(delta: number) {
    const state = stateRef.current;
    const next = Math.max(
      0,
      Math.min(state.rows.length - 1, state.activeIndex + delta),
    );
    if (next === state.activeIndex) return;
    state.onFocus(next);
    playNav();
  }

  function selectActive() {
    const state = stateRef.current;
    const row = state.rows[state.activeIndex];
    if (row) state.onSelect(row);
  }

  function hoverRow(rowIndex: number) {
    if (getInputMode() !== "mouse") return;
    if (rowIndex === stateRef.current.activeIndex) return;
    stateRef.current.onFocus(rowIndex);
  }

  // Actif dès que le panneau est posé et qu'aucun panneau audio ne le couvre.
  const listening = open && mounted && !suspended;

  // Clavier : ↑↓ / Z S changent de ligne, A / Entrée valident, Rond ferme.
  useEffect(() => {
    if (!listening) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasSystemModifier(event)) return;
      const id = event.key.toLowerCase();
      const up = id === "arrowup" || id === "z" || id === "w";
      const down = id === "arrowdown" || id === "s";
      const confirm = id === "a" || event.key === "Enter";
      const cancel = id === "b" || id === "escape" || id === "backspace";
      if (!up && !down && !confirm && !cancel) return;

      // Le panneau garde la main : aucun raccourci global ne passe.
      event.preventDefault();
      event.stopImmediatePropagation();

      if (cancel) {
        if (!event.repeat) stateRef.current.onClose();
        return;
      }
      if (up || down) {
        const now = performance.now();
        if (event.repeat && now - lastNav.current < MOVE_REPEAT_MS) return;
        lastNav.current = now;
        move(up ? -1 : 1);
        return;
      }
      if (event.repeat) return;
      selectActive();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
     
  }, [listening]);

  // Manette : D-pad / stick pour les lignes, Croix / Rond.
  useEffect(() => {
    if (!listening) return;
    let frame = 0;
    let lastMove = 0;
    // Un bouton encore enfoncé à la reprise (fermeture du panneau audio au
    // Rond) ne doit pas refermer le menu rapide : on attend son relâchement.
    let lastConfirm = true;
    let lastCancel = true;

    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      let up = false;
      let down = false;
      let confirm = false;
      let cancel = false;

      for (const pad of getGamepads?.() ?? []) {
        if (!pad?.connected) continue;
        up = up || Boolean(pad.buttons[12]?.pressed) || pad.axes[1] < -0.5;
        down = down || Boolean(pad.buttons[13]?.pressed) || pad.axes[1] > 0.5;
        confirm = confirm || Boolean(pad.buttons[0]?.pressed);
        cancel = cancel || Boolean(pad.buttons[1]?.pressed);
      }

      if ((up || down) && time - lastMove >= PAD_REPEAT_MS) {
        lastMove = time;
        move(up ? -1 : 1);
      }
      if (confirm && !lastConfirm) selectActive();
      if (cancel && !lastCancel) stateRef.current.onClose();
      lastConfirm = confirm;
      lastCancel = cancel;
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
     
  }, [listening, getGamepads]);

  if (!mounted) return null;

  return (
    <div
      className="fixed inset-0 z-[75]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-menu-title"
      style={SST_STYLE}
    >
      <div
        aria-hidden="true"
        onClick={(event) => {
          if (shouldIgnoreClick(event)) return;
          onClose();
        }}
        className="absolute inset-0 bg-[#021029]"
        style={{
          opacity: shown ? 0.4 : 0,
          transitionProperty: "opacity",
          transitionDuration: `${ANIM_MS}ms`,
          transitionTimingFunction: ANIM_EASE,
        }}
      />

      <div
        className="absolute right-0 top-0 flex w-[calc(440*var(--u))] max-w-full flex-col border-l border-white/[0.18] text-white"
        style={{
          ...SST_STYLE,
          height: "100vh",
          background:
            "linear-gradient(180deg, rgba(0, 67, 156, 0.86) 0%, rgba(0, 38, 99, 0.90) 55%, rgba(2, 16, 41, 0.94) 100%)",
          backdropFilter: "blur(22px)",
          WebkitBackdropFilter: "blur(22px)",
          opacity: shown ? 1 : 0,
          transform: shown
            ? "translate3d(0, 0, 0)"
            : "translate3d(100%, 0, 0)",
          transitionProperty: "transform, opacity",
          transitionDuration: `${ANIM_MS}ms`,
          transitionTimingFunction: ANIM_EASE,
          willChange: "transform",
        }}
      >
        <header className="shrink-0 px-[calc(20*var(--u))] pb-[calc(16*var(--u))] pt-[calc(20*var(--u))]">
          <h2
            id="quick-menu-title"
            className="leading-tight text-white"
            style={{
              fontFamily: "'SST', sans-serif",
              fontSize: "max(16px, calc(26 * var(--u)))",
              fontWeight: 300,
            }}
          >
            Menu rapide
          </h2>
          <p
            style={SST_STYLE}
            className="mt-[calc(4*var(--u))] flex items-center gap-[calc(8*var(--u))] text-[max(12px,calc(12*var(--u)))] text-white/60"
          >
            <span
              aria-hidden="true"
              className="inline-block h-[calc(7*var(--u))] w-[calc(7*var(--u))] rounded-full bg-[#4aa8ff] shadow-[0_0_8px_rgba(74,168,255,0.8)]"
            />
            {username} · En ligne
          </p>
        </header>

        <div className="flex-1 overflow-y-auto px-[calc(20*var(--u))] pb-[calc(20*var(--u))]">
          <div className="relative">
            {/* Cadre blanc unique : glisse d'une ligne à l'autre. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 z-0 h-[calc(76*var(--u))] w-full rounded-[calc(1*var(--u))] border-[calc(2*var(--u))] border-white bg-white/[0.10] shadow-[0_0_18px_rgba(120,190,255,0.38)] motion-reduce:transition-none"
              style={{
                transform: `translateY(${activeIndex * 100}%)`,
                transition: "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
                willChange: "transform",
              }}
            />

            {rows.map((row, rowIndex) => (
              <div
                key={row}
                role="button"
                tabIndex={-1}
                onMouseEnter={() => hoverRow(rowIndex)}
                onClick={(event) => {
                  if (shouldIgnoreClick(event)) return;
                  onFocus(rowIndex);
                  onSelect(row);
                }}
                className={`relative z-10 flex h-[calc(76*var(--u))] cursor-pointer items-center gap-[calc(14*var(--u))] border-t border-white/[0.14] px-[calc(12*var(--u))] transition-colors duration-150 ease-out ${
                  rowIndex === activeIndex ? "bg-transparent" : "hover:bg-white/[0.05]"
                }`}
              >
                <QuickRowBody
                  row={row}
                  app={app}
                  audioMuted={audioMuted}
                  unread={unread}
                />
              </div>
            ))}
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-[calc(8*var(--u))] border-t border-white/[0.14] px-[calc(20*var(--u))] py-[calc(12*var(--u))] text-[max(11px,calc(11*var(--u)))] text-white/60">
          <span style={SST_STYLE}>↑↓ · ✕ Sélectionner</span>
          <span style={SST_STYLE} className="flex items-center gap-[calc(6*var(--u))]">
            <img
              src="/buttons/PS4_Circle.png"
              alt=""
              className="h-[calc(14*var(--u))] w-[calc(14*var(--u))] object-contain opacity-80"
            />
            Fermer
          </span>
        </footer>
      </div>
    </div>
  );
}
