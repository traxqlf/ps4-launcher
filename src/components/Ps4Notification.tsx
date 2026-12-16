import { useEffect, useState } from "react";
import { isBgmMuted, playNotification } from "../utils/ps4Audio";
import {
  dequeueNotification,
  getNotificationSnapshot,
  markNotificationsRead,
  notify,
  recordNotification,
  removeNotification,
  subscribeHistory,
  subscribeQueue,
  type NotificationSnapshot,
  type Ps4NotificationIcon,
  type Ps4NotificationItem,
} from "../utils/notificationStore";

/**
 * Notifications façon Orbis OS : bandeau qui glisse depuis le bord gauche,
 * reste 4 secondes, puis repart hors écran (une seule à la fois, les suivantes
 * attendent en file) + historique persistant consultable dans la liste des
 * notifications ouverte depuis le menu rapide. Chaque entrée est horodatée et
 * garde son état « lue / non lue » jusqu'à l'ouverture de la liste.
 */

export { markNotificationsRead, notify, recordNotification, removeNotification };

const DISPLAY_MS = 4000;
const SLIDE_MS = 420;

/** Historique + compteur de notifications non lues, réactif pour React. */
export function useNotificationHistory(): NotificationSnapshot {
  const [value, setValue] = useState(getNotificationSnapshot);
  useEffect(() => {
    const listener = () => setValue(getNotificationSnapshot());
    setValue(getNotificationSnapshot());
    return subscribeHistory(listener);
  }, []);
  return value;
}

/** Nom lisible d'une manette : « DualSense Wireless Controller ». */
function describeGamepad(gamepad: Gamepad | null | undefined): string {
  const id = gamepad?.id?.replace(/\s*\(.*?\)\s*/g, " ").trim();
  return id ? id : "Manette sans fil";
}

function GamepadIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[calc(20*var(--u))] w-[calc(20*var(--u))]" fill="none" aria-hidden="true">
      <path
        d="M7.5 7h9a4.5 4.5 0 0 1 4.37 3.4l.9 3.6a2.7 2.7 0 0 1-4.72 2.5L15.6 15H8.4l-1.45 1.5a2.7 2.7 0 0 1-4.72-2.5l.9-3.6A4.5 4.5 0 0 1 7.5 7Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M8 10.4v2.4M6.8 11.6h2.4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="15.4" cy="10.8" r="0.9" fill="currentColor" />
      <circle cx="17.4" cy="12.6" r="0.9" fill="currentColor" />
      {off ? (
        <path
          d="M4.5 4.5 19.5 19.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ) : null}
    </svg>
  );
}

function GameIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[calc(20*var(--u))] w-[calc(20*var(--u))]" fill="none" aria-hidden="true">
      <rect
        x="3.2"
        y="4.6"
        width="17.6"
        height="14.8"
        rx="2.4"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M8 12.2h4M10 10.2v4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="15.8" cy="11" r="0.9" fill="currentColor" />
      <circle cx="17.4" cy="13" r="0.9" fill="currentColor" />
    </svg>
  );
}

function PlaytimeIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[calc(20*var(--u))] w-[calc(20*var(--u))]" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.4" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M12 7.6V12l3 1.9"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[calc(20*var(--u))] w-[calc(20*var(--u))]" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.4" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M12 11v5.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle cx="12" cy="8" r="1.05" fill="currentColor" />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[calc(20*var(--u))] w-[calc(20*var(--u))]" fill="none" aria-hidden="true">
      <path
        d="M8 4.6h8v4.6a4 4 0 0 1-8 0V4.6Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M8 6.2H5.4v1.5A2.8 2.8 0 0 0 8 10.4M16 6.2h2.6v1.5A2.8 2.8 0 0 1 16 10.4M12 13.2V16.4M9.8 16.4h4.4v3.1H9.8zM8.6 19.5h6.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function NotificationIcon({ icon }: { icon: Ps4NotificationIcon }) {
  switch (icon) {
    case "gamepad":
      return <GamepadIcon off={false} />;
    case "gamepad-off":
      return <GamepadIcon off />;
    case "game":
      return <GameIcon />;
    case "playtime":
      return <PlaytimeIcon />;
    case "trophy":
      return <TrophyIcon />;
    default:
      return <InfoIcon />;
  }
}

export function Ps4Notification() {
  const [current, setCurrent] = useState<Ps4NotificationItem | null>(null);
  const [shown, setShown] = useState(false);
  // Incrémenté à chaque ajout dans la file : relance le dépilement à l'inactivité.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const listener = () => setVersion((value) => value + 1);
    return subscribeQueue(listener);
  }, []);

  // Dépilement : une notification à la fois, la file attend son tour.
  useEffect(() => {
    if (current) return;
    const next = dequeueNotification();
    if (!next) return;
    setShown(false);
    setCurrent(next);
  }, [current, version]);

  // Cycle de vie d'une notification : entrée, maintien, sortie.
  useEffect(() => {
    if (!current) return;
    if (!isBgmMuted()) playNotification();

    setShown(false);
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setShown(true));
    });
    const slideOut = window.setTimeout(() => setShown(false), DISPLAY_MS);
    const release = window.setTimeout(
      () => setCurrent(null),
      DISPLAY_MS + SLIDE_MS,
    );

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(slideOut);
      window.clearTimeout(release);
    };
  }, [current]);

  // Connexion / déconnexion d'une manette, quel que soit l'écran affiché.
  useEffect(() => {
    const handleConnected = (event: Event) => {
      const pad = (event as GamepadEvent).gamepad;
      notify({
        icon: "gamepad",
        title: "Manette sans fil connectée",
        subtitle: describeGamepad(pad),
      });
    };
    const handleDisconnected = (event: Event) => {
      const pad = (event as GamepadEvent).gamepad;
      notify({
        icon: "gamepad-off",
        title: "Manette sans fil déconnectée",
        subtitle: describeGamepad(pad),
      });
    };

    window.addEventListener("gamepadconnected", handleConnected);
    window.addEventListener("gamepaddisconnected", handleDisconnected);
    return () => {
      window.removeEventListener("gamepadconnected", handleConnected);
      window.removeEventListener("gamepaddisconnected", handleDisconnected);
    };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed left-0 top-[calc(32*var(--u))] z-[60] will-change-transform"
      style={{
        transform: shown ? "translateX(0)" : "translateX(-100%)",
        transition: `transform ${SLIDE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      }}
    >
      {current ? (
        <div className="relative flex w-[calc(336*var(--u))] items-center gap-[calc(12*var(--u))] rounded-r-[calc(12*var(--u))] bg-[#101828]/90 py-[calc(12*var(--u))] pl-[calc(20*var(--u))] pr-[calc(24*var(--u))] shadow-[0_calc(18*var(--u))_calc(40*var(--u))_rgba(0,0,0,0.55)] backdrop-blur-md">
          <span
            aria-hidden="true"
            className="absolute left-0 top-1/2 h-[calc(44*var(--u))] w-[calc(3*var(--u))] -translate-y-1/2 rounded-r-full bg-white"
          />
          <span className="flex h-[calc(40*var(--u))] w-[calc(40*var(--u))] shrink-0 items-center justify-center rounded-full bg-white/10 text-white">
            <NotificationIcon icon={current.icon ?? "info"} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[calc(14*var(--u))] font-bold leading-tight text-white">
              {current.title}
            </p>
            {current.subtitle ? (
              <p className="mt-[calc(2*var(--u))] truncate text-[max(12px,calc(12*var(--u)))] font-normal text-white/65">
                {current.subtitle}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
