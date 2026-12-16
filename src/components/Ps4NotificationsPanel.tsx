/* Liste des notifications PS4 (Orbis OS) : écran plein bleu roi ouvert depuis
   le menu rapide. Les entrées viennent de l'historique persistant de
   Ps4Notification (notifications système + trophées débloqués), les plus
   récentes en tête. Navigation clavier / manette locale au panneau : ↑↓ pour
   parcourir, Triangle (ou Y / Suppr) pour supprimer, Rond pour fermer. */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  getInputMode,
  hasSystemModifier,
  shouldIgnoreClick,
} from "../hooks/useGamepad";
import { playNav } from "../utils/ps4Audio";
import {
  markNotificationsRead,
  NotificationIcon,
  removeNotification,
  useNotificationHistory,
} from "./Ps4Notification";

interface Ps4NotificationsPanelProps {
  open: boolean;
  getGamepads?: (() => (Gamepad | null)[]) | null;
  onClose: () => void;
}

// Police unique du projet : SST, appliquée en inline sur chaque contrôle.
const SST_STYLE = { fontFamily: "'SST', sans-serif" } as const;

// Ouverture / fermeture : même courbe et durée que la Bibliothèque.
const ANIM_MS = 320;
const ANIM_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const MOVE_REPEAT_MS = 160;
const PAD_REPEAT_MS = 180;

/** Date courte façon PS4 : « Aujourd'hui 14:32 », « Hier 09:05 », « 12/12, 21:40 ». */
function formatNotificationTime(at: number): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const time = date.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (date.toDateString() === now.toDateString()) return `Aujourd'hui ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Hier ${time}`;
  const day = date.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
  });
  return `${day}, ${time}`;
}

function EmptyBellIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[calc(44*var(--u))] w-[calc(44*var(--u))]"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M6.2 16.2v-5.6a5.8 5.8 0 0 1 11.6 0v5.6l1.7 1.9H4.5l1.7-1.9ZM10 20.2a2.2 2.2 0 0 0 4 0"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Ps4NotificationsPanel({
  open,
  getGamepads,
  onClose,
}: Ps4NotificationsPanelProps) {
  const { entries } = useNotificationHistory();
  // Le panneau survit à la fermeture pour jouer le fondu / glissement.
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const [index, setIndex] = useState(0);

  const listCount = entries.length;
  const activeIndex = listCount === 0 ? 0 : Math.min(index, listCount - 1);

  const stateRef = useRef({ entries, activeIndex, onClose });
  stateRef.current = { entries, activeIndex, onClose };
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const lastNav = useRef(0);

  useEffect(() => {
    if (open) {
      setMounted(true);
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

  // À l'ouverture, le curseur repart du haut de la liste avant la première
  // peinture (pas de frame avec l'ancien index lors d'une réouverture rapide).
  useLayoutEffect(() => {
    if (!open) return;
    setIndex(0);
  }, [open]);

  // Toute notification affichée pendant que la liste est ouverte est lue.
  useEffect(() => {
    if (!open) return;
    markNotificationsRead();
     
  }, [open, listCount]);

  // Suppression : l'index reste borné à la nouvelle longueur.
  useEffect(() => {
    if (index > listCount - 1) setIndex(Math.max(0, listCount - 1));
  }, [index, listCount]);

  // La ligne active reste visible dans la zone de défilement (y compris
  // quand une notification arrive en tête pendant que la liste est ouverte).
  useEffect(() => {
    if (!open) return;
    rowRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, listCount]);

  function move(delta: number) {
    const state = stateRef.current;
    if (state.entries.length === 0) return;
    const next = Math.max(
      0,
      Math.min(state.entries.length - 1, state.activeIndex + delta),
    );
    if (next === state.activeIndex) return;
    setIndex(next);
    playNav();
  }

  function removeActive() {
    const state = stateRef.current;
    const target = state.entries[state.activeIndex];
    if (!target) return;
    removeNotification(target.id);
  }

  function hoverRow(rowIndex: number) {
    if (getInputMode() !== "mouse") return;
    if (rowIndex === stateRef.current.activeIndex) return;
    setIndex(rowIndex);
  }

  const listening = open && mounted;

  // Clavier : ↑↓ / Z S parcourent, Y / O / Suppr suppriment, Rond ferme.
  useEffect(() => {
    if (!listening) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasSystemModifier(event)) return;
      const id = event.key.toLowerCase();
      const up = id === "arrowup" || id === "z" || id === "w";
      const down = id === "arrowdown" || id === "s";
      const remove = id === "y" || id === "o" || id === "delete";
      const cancel = id === "b" || id === "escape" || id === "backspace";
      const confirm = id === "a" || event.key === "Enter";
      if (!up && !down && !remove && !cancel && !confirm) return;

      // Le panneau garde la main : aucun raccourci global ne passe.
      event.preventDefault();
      event.stopImmediatePropagation();

      if (cancel) {
        if (!event.repeat) stateRef.current.onClose();
        return;
      }
      if (remove) {
        if (!event.repeat) removeActive();
        return;
      }
      if (up || down) {
        const now = performance.now();
        if (event.repeat && now - lastNav.current < MOVE_REPEAT_MS) return;
        lastNav.current = now;
        move(up ? -1 : 1);
      }
      // a / Entrée : une notification n'a pas d'écran de détail ici.
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
     
  }, [listening]);

  // Manette : D-pad / stick, Triangle pour supprimer, Rond pour fermer.
  useEffect(() => {
    if (!listening) return;
    let frame = 0;
    let lastMove = 0;
    // Un bouton encore enfoncé à l'ouverture ne déclenche rien.
    let lastCancel = true;
    let lastRemove = true;

    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      let up = false;
      let down = false;
      let cancel = false;
      let remove = false;

      for (const pad of getGamepads?.() ?? []) {
        if (!pad?.connected) continue;
        up = up || Boolean(pad.buttons[12]?.pressed) || pad.axes[1] < -0.5;
        down = down || Boolean(pad.buttons[13]?.pressed) || pad.axes[1] > 0.5;
        cancel = cancel || Boolean(pad.buttons[1]?.pressed);
        remove = remove || Boolean(pad.buttons[3]?.pressed);
      }

      if ((up || down) && time - lastMove >= PAD_REPEAT_MS) {
        lastMove = time;
        move(up ? -1 : 1);
      }
      if (remove && !lastRemove) removeActive();
      if (cancel && !lastCancel) stateRef.current.onClose();
      lastRemove = remove;
      lastCancel = cancel;
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
     
  }, [listening, getGamepads]);

  if (!mounted) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col overflow-hidden text-white"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notifications-title"
      style={{
        ...SST_STYLE,
        background:
          "radial-gradient(58% 52% at 16% 0%, rgba(96, 176, 255, 0.22), transparent 70%), radial-gradient(50% 58% at 88% 100%, rgba(0, 96, 214, 0.28), transparent 72%), linear-gradient(180deg, #003791 0%, #00439C 46%, #021029 100%)",
        opacity: shown ? 1 : 0,
        transform: shown
          ? "translate3d(0, 0, 0)"
          : "translate3d(0, 20px, 0)",
        transitionProperty: "opacity, transform",
        transitionDuration: `${ANIM_MS}ms`,
        transitionTimingFunction: ANIM_EASE,
      }}
    >
      <header className="flex shrink-0 items-end justify-between gap-[calc(16*var(--u))] px-[calc(40*var(--u))] pb-[calc(18*var(--u))] pt-[calc(32*var(--u))]">
        <div className="min-w-0">
          <h1
            id="notifications-title"
            className="text-[max(20px,calc(34*var(--u)))] leading-none tracking-wide text-white"
            style={{ ...SST_STYLE, fontWeight: 300 }}
          >
            Notifications
          </h1>
          <p
            style={SST_STYLE}
            className="mt-[calc(8*var(--u))] text-[max(12px,calc(12*var(--u)))] text-white/55"
          >
            {entries.length === 0
              ? "Historique vide"
              : `${entries.length} notification${entries.length > 1 ? "s" : ""}`}
          </p>
        </div>
      </header>

      <div
        aria-hidden="true"
        className="mx-[calc(40*var(--u))] h-[calc(1*var(--u))] shrink-0 bg-white/20"
      />

      <div className="ps4-notifications-scroll min-h-0 flex-1 overflow-y-auto px-[calc(40*var(--u))] py-[calc(16*var(--u))]">
        {entries.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-[calc(10*var(--u))] pb-[calc(40*var(--u))] text-center">
            <span className="flex h-[calc(96*var(--u))] w-[calc(96*var(--u))] items-center justify-center rounded-full bg-white/[0.08] text-white/70">
              <EmptyBellIcon />
            </span>
            <p
              style={SST_STYLE}
              className="mt-[calc(6*var(--u))] text-[max(15px,calc(20*var(--u)))] font-light text-white/85"
            >
              Aucune notification
            </p>
            <p
              style={SST_STYLE}
              className="max-w-[calc(520*var(--u))] text-[max(12px,calc(13*var(--u)))] leading-relaxed text-white/50"
            >
              Les notifications système et les trophées débloqués s'afficheront
              ici.
            </p>
          </div>
        ) : (
          <div className="flex flex-col">
            {entries.map((entry, rowIndex) => {
              const active = rowIndex === activeIndex;
              return (
                <div
                  key={entry.id}
                  ref={(node) => {
                    rowRefs.current[rowIndex] = node;
                  }}
                  role="button"
                  tabIndex={-1}
                  aria-current={active ? "true" : undefined}
                  onMouseEnter={() => hoverRow(rowIndex)}
                  onFocus={() => hoverRow(rowIndex)}
                  onClick={(event) => {
                    if (shouldIgnoreClick(event)) return;
                    hoverRow(rowIndex);
                  }}
                  className={`flex h-[calc(86*var(--u))] shrink-0 cursor-pointer items-center gap-[calc(16*var(--u))] rounded-[calc(1*var(--u))] border-[calc(2*var(--u))] px-[calc(16*var(--u))] transition-colors duration-150 ease-out ${
                    active
                      ? "border-white bg-white/[0.10] shadow-[0_0_calc(22*var(--u))_rgba(255,255,255,0.35)]"
                      : "border-transparent hover:bg-white/[0.05]"
                  }`}
                >
                  <span className="flex h-[calc(42*var(--u))] w-[calc(42*var(--u))] shrink-0 items-center justify-center rounded-full bg-white/10 text-white">
                    <NotificationIcon icon={entry.icon ?? "info"} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      style={SST_STYLE}
                      className={`block truncate text-[max(13px,calc(16*var(--u)))] font-light leading-tight ${
                        active ? "text-white" : "text-white/90"
                      }`}
                    >
                      {entry.title}
                    </span>
                    {entry.subtitle ? (
                      <span
                        style={SST_STYLE}
                        className="mt-[calc(3*var(--u))] block truncate text-[max(11px,calc(12*var(--u)))] text-white/55"
                      >
                        {entry.subtitle}
                      </span>
                    ) : null}
                  </span>
                  <span
                    style={SST_STYLE}
                    className="shrink-0 whitespace-nowrap text-[max(11px,calc(11*var(--u)))] text-white/50"
                  >
                    {formatNotificationTime(entry.at)}
                  </span>
                  <button
                    type="button"
                    tabIndex={-1}
                    title="Supprimer la notification"
                    aria-label="Supprimer la notification"
                    aria-hidden={!active}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (shouldIgnoreClick(event)) return;
                      removeNotification(entry.id);
                    }}
                    className={`flex h-[calc(34*var(--u))] w-[calc(34*var(--u))] shrink-0 items-center justify-center rounded-full text-white/70 transition-[color,background-color,opacity] duration-150 hover:bg-white/15 hover:text-white ${
                      active ? "opacity-100" : "pointer-events-none opacity-0"
                    }`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-[calc(18*var(--u))] w-[calc(18*var(--u))]"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M5.5 7.5h13M9.5 7.5V5.2h5v2.3M7.2 7.5l.8 11.3h8l.8-11.3M10.2 11v4.6M13.8 11v4.6"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <footer className="flex shrink-0 items-center justify-between gap-[calc(16*var(--u))] border-t border-white/[0.14] px-[calc(40*var(--u))] py-[calc(14*var(--u))] text-[max(11px,calc(12*var(--u)))] text-white/60">
        <div className="flex items-center gap-[calc(28*var(--u))]">
          <span style={SST_STYLE} className="flex items-center gap-[calc(8*var(--u))]">
            <span
              aria-hidden="true"
              className="text-[max(12px,calc(14*var(--u)))]"
            >
              ↑↓
            </span>
            Parcourir
          </span>
          {entries.length > 0 ? (
            <span
              style={SST_STYLE}
              className="flex items-center gap-[calc(8*var(--u))]"
            >
              <img
                src="/buttons/PS4_Triangle.png"
                alt=""
                className="h-[calc(16*var(--u))] w-[calc(16*var(--u))] object-contain opacity-80"
              />
              Supprimer
            </span>
          ) : null}
        </div>
        <span style={SST_STYLE} className="flex items-center gap-[calc(6*var(--u))]">
          <img
            src="/buttons/PS4_Circle.png"
            alt=""
            className="h-[calc(16*var(--u))] w-[calc(16*var(--u))] object-contain opacity-80"
          />
          Fermer
        </span>
      </footer>
    </div>
  );
}
