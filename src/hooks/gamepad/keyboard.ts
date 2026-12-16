/* Clavier commun : correspondance ZQSD / flèches, touches d'action, aides de
   détection (saisie, modificateurs) et écoute globale des touches. */

import type { GamepadHandlers } from "./types";

type Direction = "up" | "down" | "left" | "right";

/**
 * Clavier ZQSD + flèches. Les touches de direction sont suivies dans la boucle
 * rAF (comme le stick) : un appui maintenu fait défiler en continu.
 */
const DIRECTION_KEYS: Record<string, Direction> = {
  arrowup: "up",
  z: "up",
  w: "up",
  arrowdown: "down",
  s: "down",
  arrowleft: "left",
  q: "left",
  arrowright: "right",
  d: "right",
};

// Boutons d'action : un seul déclenchement par pression (pas de répétition).
const CONFIRM_KEYS = new Set(["a", "enter"]);
const BACK_KEYS = new Set(["b", "escape", "backspace"]);
const OPTIONS_KEYS = new Set(["y", "o"]);
const SQUARE_KEYS = new Set(["x"]);

/** Identifiant de touche insensible à la casse et à la disposition du clavier. */
function keyId(key: string): string {
  return key.toLowerCase();
}

/**
 * Vrai si la frappe part vers un champ de saisie (input, textarea, select ou
 * contenu éditable) : aucun raccourci ZQSD / A / B / Y / X ne doit alors partir.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  const candidates: (EventTarget | Element | null)[] = [
    target,
    document.activeElement,
  ];
  return candidates.some((candidate) => {
    const element = candidate as HTMLElement | null;
    if (!element || typeof element.tagName !== "string") return false;
    return (
      element.isContentEditable ||
      element.tagName === "INPUT" ||
      element.tagName === "TEXTAREA" ||
      element.tagName === "SELECT"
    );
  });
}

/** Vrai si la touche fait partie du mappage manette (à avaler par les modales). */
export function isMenuKey(key: string): boolean {
  const id = keyId(key);
  return (
    id in DIRECTION_KEYS ||
    CONFIRM_KEYS.has(id) ||
    BACK_KEYS.has(id) ||
    OPTIONS_KEYS.has(id) ||
    SQUARE_KEYS.has(id)
  );
}

/** Vrai si une touche modifier système accompagne la frappe (Cmd, Ctrl, Alt). */
export function hasSystemModifier(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey || event.altKey;
}

export function heldDirection(
  heldKeys: ReadonlySet<string>,
  direction: Direction,
): boolean {
  for (const key of heldKeys) {
    if (DIRECTION_KEYS[key] === direction) return true;
  }
  return false;
}

interface KeyboardListenerOptions {
  handlersRef: { current: GamepadHandlers };
  isSuspended: () => boolean;
  isLocked: () => boolean;
  onDirectionDown: (key: string) => void;
  onDirectionUp: (key: string) => void;
  onWindowBlur: () => void;
}

export function attachKeyboardListeners({
  handlersRef,
  isSuspended,
  isLocked,
  onDirectionDown,
  onDirectionUp,
  onWindowBlur,
}: KeyboardListenerOptions): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (isSuspended()) return;
    if (hasSystemModifier(event)) return;
    if (isLocked()) return;

    const id = keyId(event.key);

    if (isTypingTarget(event.target)) {
      // En saisie, seul Échap agit : il quitte proprement le champ. Les
      // lettres continuent d'écrire (A, B, X, Y, Z, Q, S, D restent du texte).
      if (id === "escape") {
        event.stopPropagation();
        const active = document.activeElement as HTMLElement | null;
        if (active && typeof active.blur === "function") active.blur();
      }
      return;
    }

    const direction = DIRECTION_KEYS[id];
    if (direction) {
      event.preventDefault();
      onDirectionDown(id);
      return;
    }

    if (event.repeat) return;

    const current = handlersRef.current;

    if (CONFIRM_KEYS.has(id)) {
      event.preventDefault();
      current.onConfirm?.();
    } else if (BACK_KEYS.has(id)) {
      event.preventDefault();
      current.onBack?.();
    } else if (OPTIONS_KEYS.has(id)) {
      event.preventDefault();
      current.onOptions?.();
    } else if (SQUARE_KEYS.has(id)) {
      event.preventDefault();
      current.onSquare?.();
    }
  };

  const onKeyUp = (event: KeyboardEvent) => {
    const id = keyId(event.key);
    if (id in DIRECTION_KEYS) onDirectionUp(id);
  };

  const handleBlur = () => onWindowBlur();

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", handleBlur);

  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", handleBlur);
  };
}
