/* Note de mise à jour PS4 (Orbis OS), affichée une fois par version au
   lancement de l'app. Plein écran bleu roi, fermeture avec Croix / Entrée /
   clic sur OK ou avec Rond / Échap. Le polling manette ne tourne que pendant
   l'affichage de la note : aucune boucle active en jeu. */

import { useEffect, useRef, useState } from "react";
import { hasSystemModifier, shouldIgnoreClick } from "../hooks/useGamepad";
import { playBack, playDialogYes } from "../utils/ps4Audio";
import type { ReleaseNote } from "../utils/releaseNotes";

interface Ps4UpdateNoteProps {
  note: ReleaseNote;
  getGamepads?: (() => (Gamepad | null)[]) | null;
  onClose: () => void;
}

// Police unique du projet : SST, appliquée en inline sur chaque contrôle.
const SST_STYLE = { fontFamily: "'SST', sans-serif" } as const;

// Ouverture : même courbe et durée que les autres écrans PS4.
const ANIM_MS = 280;
const ANIM_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const HINT_ICON =
  "h-[calc(22*var(--u))] w-[calc(22*var(--u))] shrink-0 object-contain";

export function Ps4UpdateNote({
  note,
  getGamepads,
  onClose,
}: Ps4UpdateNoteProps) {
  const [shown, setShown] = useState(false);
  const okRef = useRef<HTMLButtonElement | null>(null);
  const closingRef = useRef(false);
  const getGamepadsRef = useRef(getGamepads);
  getGamepadsRef.current = getGamepads;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const dismiss = (via: "confirm" | "back") => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (via === "confirm") playDialogYes();
    else playBack();
    closeRef.current();
  };
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  // Apparition en fondu + focus sur OK pour la Croix / Entrée dès l'ouverture.
  useEffect(() => {
    okRef.current?.focus({ preventScroll: true });
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setShown(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  // Clavier : Entrée / Espace / A valident, Échap / B / Retour arrière
  // ferment. Tab reste piégé sur OK. Capture prioritaire : aucun raccourci
  // global ne passe pendant la note.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasSystemModifier(event)) return;
      // Un seul contrôle focusable : Tab ne doit jamais sortir vers l'accueil.
      if (event.key === "Tab") {
        event.preventDefault();
        event.stopImmediatePropagation();
        okRef.current?.focus({ preventScroll: true });
        return;
      }
      if (event.repeat) return;
      const id = event.key.toLowerCase();
      const confirm = id === "enter" || id === "a" || event.key === " ";
      const back = id === "b" || id === "escape" || id === "backspace";
      if (!confirm && !back) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      dismissRef.current(confirm ? "confirm" : "back");
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // Manette : Croix valide, Rond ferme. Un bouton déjà enfoncé à l'ouverture
  // ne déclenche rien avant son relâchement.
  useEffect(() => {
    let frame = 0;
    let lastConfirm = true;
    let lastBack = true;

    const tick = () => {
      frame = requestAnimationFrame(tick);
      let confirm = false;
      let back = false;
      for (const pad of getGamepadsRef.current?.() ?? []) {
        if (!pad?.connected) continue;
        confirm = confirm || Boolean(pad.buttons[0]?.pressed);
        back = back || Boolean(pad.buttons[1]?.pressed);
      }
      if (confirm && !lastConfirm) dismissRef.current("confirm");
      else if (back && !lastBack) dismissRef.current("back");
      lastConfirm = confirm;
      lastBack = back;
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-note-title"
      className="fixed inset-0 z-[70] flex flex-col overflow-hidden text-white"
      style={{
        ...SST_STYLE,
        background:
          "radial-gradient(58% 52% at 16% 0%, rgba(96, 176, 255, 0.22), transparent 70%), radial-gradient(50% 58% at 88% 100%, rgba(0, 96, 214, 0.28), transparent 72%), linear-gradient(180deg, #003791 0%, #00439C 46%, #021029 100%)",
        opacity: shown ? 1 : 0,
        transform: shown ? "translate3d(0, 0, 0)" : "translate3d(0, 18px, 0)",
        transitionProperty: "opacity, transform",
        transitionDuration: `${ANIM_MS}ms`,
        transitionTimingFunction: ANIM_EASE,
      }}
    >
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-[calc(16*var(--u))] px-[calc(40*var(--u))] pb-[calc(18*var(--u))] pt-[calc(32*var(--u))]">
        <div className="min-w-0">
          <p
            style={SST_STYLE}
            className="text-[max(11px,calc(13*var(--u)))] uppercase tracking-[0.4em] text-white/55"
          >
            Logiciel système
          </p>
          <h1
            id="update-note-title"
            style={{ ...SST_STYLE, fontWeight: 300 }}
            className="mt-[calc(8*var(--u))] text-[max(22px,calc(34*var(--u)))] leading-tight tracking-wide text-white"
          >
            Mise à jour du logiciel système
          </h1>
        </div>
        <span
          style={SST_STYLE}
          className="rounded-full border border-white/25 bg-white/10 px-[calc(18*var(--u))] py-[calc(8*var(--u))] text-[max(12px,calc(15*var(--u)))] tracking-wide text-white/85"
        >
          Version {note.version}
        </span>
      </header>

      <div
        aria-hidden="true"
        className="mx-[calc(40*var(--u))] h-[calc(1*var(--u))] shrink-0 bg-white/20"
      />

      <main className="min-h-0 flex-1 overflow-y-auto px-[calc(40*var(--u))] py-[calc(28*var(--u))]">
        <p
          style={SST_STYLE}
          className="text-[max(14px,calc(19*var(--u)))] font-light text-white/85"
        >
          PulsePS4 a été mis à jour. Voici les nouveautés de cette version :
        </p>
        <ul className="mt-[calc(24*var(--u))] space-y-[calc(16*var(--u))]">
          {note.highlights.map((highlight, index) => (
            <li
              key={highlight}
              className="flex items-start gap-[calc(16*var(--u))] rounded-[calc(2*var(--u))] border-[calc(2*var(--u))] border-white/15 bg-white/[0.06] px-[calc(20*var(--u))] py-[calc(16*var(--u))]"
            >
              <span
                aria-hidden="true"
                style={SST_STYLE}
                className="mt-[calc(1*var(--u))] flex h-[calc(28*var(--u))] w-[calc(28*var(--u))] shrink-0 items-center justify-center rounded-full bg-white/15 text-[max(12px,calc(14*var(--u)))] font-bold text-white"
              >
                {index + 1}
              </span>
              <span
                style={SST_STYLE}
                className="min-w-0 text-[max(13px,calc(17*var(--u)))] leading-relaxed text-white/90"
              >
                {highlight}
              </span>
            </li>
          ))}
        </ul>
      </main>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-[calc(16*var(--u))] border-t border-white/[0.14] px-[calc(40*var(--u))] py-[calc(14*var(--u))] text-[max(11px,calc(13*var(--u)))] text-white/65">
        <div className="flex items-center gap-[calc(28*var(--u))]">
          <span
            style={SST_STYLE}
            className="flex items-center gap-[calc(8*var(--u))]"
          >
            <img src="/buttons/PS4_Cross.png" alt="" className={HINT_ICON} />
            OK
          </span>
          <span
            style={SST_STYLE}
            className="flex items-center gap-[calc(8*var(--u))]"
          >
            <img src="/buttons/PS4_Circle.png" alt="" className={HINT_ICON} />
            Fermer
          </span>
        </div>
        <button
          ref={okRef}
          type="button"
          onClick={(event) => {
            if (shouldIgnoreClick(event)) return;
            dismissRef.current("confirm");
          }}
          className="min-w-[calc(150*var(--u))] rounded-[calc(2*var(--u))] border-[calc(3*var(--u))] border-white bg-[#00439c]/70 px-[calc(28*var(--u))] py-[calc(10*var(--u))] text-[max(14px,calc(18*var(--u)))] font-medium text-white shadow-[0_0_calc(22*var(--u))_rgba(255,255,255,0.5)] outline-none transition hover:bg-[#0b5bc4]/80"
        >
          OK
        </button>
      </footer>
    </div>
  );
}
