/* État global des entrées : suspension (jeu / arrière-plan), verrou global
   des zones locales, mode souris / manette et abonnés à la suspension. */

import type { InputMode } from "./types";

let globalInputLocked = false;
// « Jeu en cours » et « launcher en veille » sont deux états distincts. Un jeu
// continue de tourner après un Alt-Tab, mais le launcher doit redevenir
// immédiatement navigable dès qu'il reprend le focus.
let gameRunning = false;
let windowFocused = true;
if (typeof document !== "undefined") {
  windowFocused = !document.hidden && document.hasFocus();
}
// Veille de jeu : un jeu tourne ET le launcher n'a pas le focus. Le launcher
// en arrière-plan est également mis en veille hors session, pour ne laisser
// aucune boucle active (0 % CPU).
let gameSuspended = false;
let backgroundSuspended = false;
let gamepadSuspended = false;

/** Bloque les hooks globaux pendant qu'une zone locale navigue. */
export function setGlobalGamepadLock(locked: boolean) {
  globalInputLocked = locked;
}

/** Lecture interne du verrou global par le clavier et la boucle manette. */
export function isGlobalGamepadLocked(): boolean {
  return globalInputLocked;
}

// Mode d'entrée global : la manette masque le curseur, la souris le restaure.
let inputMode: InputMode = "mouse";

export function getInputMode(): InputMode {
  return inputMode;
}

/** Applique le mode d'entrée et la classe CSS qui masque / restaure le pointeur. */
export function setInputMode(mode: InputMode) {
  if (inputMode === mode) return;
  inputMode = mode;
  if (typeof document !== "undefined") {
    const gamepadMode = mode === "gamepad";
    document.documentElement.classList.toggle("input-mode-gamepad", gamepadMode);
    document.body?.classList.toggle("input-mode-gamepad", gamepadMode);
  }
}

/**
 * Vrai quand un clic doit être ignoré : en mode manette, seul le clic réel
 * d'une souris (`detail > 0`) est bloqué, afin qu'aucune action ni bruitage ne
 * parte de l'élément situé sous le pointeur invisible. L'activation clavier
 * (`detail === 0`) et l'activation programmée par la manette
 * (`element.click()`, également `detail === 0`) restent opérationnelles.
 */
export function shouldIgnoreClick(event: { detail: number }): boolean {
  return inputMode !== "mouse" && event.detail > 0;
}

// La veille arrête complètement le polling : plus aucune boucle
// requestAnimationFrame ne tourne tant que la fenêtre est en arrière-plan.
const suspensionListeners = new Set<(suspended: boolean) => void>();

/** Prévient les écouteurs souris globaux des suspensions de la boucle manette. */
export function subscribeGamepadSuspension(
  listener: (suspended: boolean) => void,
): () => void {
  suspensionListeners.add(listener);
  return () => {
    suspensionListeners.delete(listener);
  };
}

function syncSuspension() {
  gameSuspended = gameRunning && !windowFocused;
  backgroundSuspended = !windowFocused;
  const next = gameSuspended || backgroundSuspended;

  // Les animations CSS du launcher se figent aussi hors premier plan :
  // aucun travail de composition GPU en arrière-plan.
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle(
      "ps4-launcher-suspended",
      backgroundSuspended,
    );
  }

  if (gamepadSuspended === next) return;
  gamepadSuspended = next;
  for (const listener of suspensionListeners) listener(next);
}

/**
 * Signale qu'une session de jeu est active. Ce drapeau seul ne suspend aucune
 * entrée : la veille n'est effective que si la fenêtre du launcher perd le
 * focus, puis le retour au premier plan réveille l'interface aussitôt.
 */
export function setGamepadSuspended(gameIsRunning: boolean) {
  if (gameRunning === gameIsRunning) return;
  gameRunning = gameIsRunning;
  syncSuspension();
}

/**
 * Suit le focus réel de la fenêtre (DOM + événement natif Tauri, via
 * `useAudioGate`). Fenêtre au premier plan : la boucle et les entrées
 * reprennent immédiatement, même si un jeu tourne encore en arrière-plan.
 */
export function setGamepadWindowFocused(focused: boolean) {
  if (windowFocused === focused) return;
  windowFocused = focused;
  syncSuspension();
}

/** Vrai quand le launcher est en veille : aucune entrée n'est lue. */
export function isGamepadSuspended(): boolean {
  return gamepadSuspended;
}
