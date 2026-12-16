/* Boucle manette commune : polling requestAnimationFrame, fronts de boutons,
   gâchettes analogiques / axes et détection d'activité. La boucle s'arrête
   complètement en veille (0 % CPU). */

import type { GamepadHandlers } from "./types";
import { isGamepadSuspended, setInputMode } from "./inputState";
import { heldDirection } from "./keyboard";

const COOLDOWN_MS = 180;
// Seuil de réveil manette : tout bouton ou stick qui dépasse ces valeurs
// rebascule l'interface en mode manette (curseur masqué).
const ACTIVITY_BUTTON = 0.1;
const ACTIVITY_AXIS = 0.25;
const STICK_DEADZONE = 0.6;
const DPAD_UP = 12;
const DPAD_DOWN = 13;
const DPAD_LEFT = 14;
const DPAD_RIGHT = 15;
const BUTTON_CONFIRM = 0;
const BUTTON_BACK = 1;
const BUTTON_SQUARE = 2;
// Standard W3C : 3 = Triangle / Y, 9 = Options / Start / Menu. Le bouton
// physique Options est donc 9 ; 3 reste un raccourci secondaire (Triangle ouvre
// l'écran d'informations sur PS4).
const BUTTON_TRIANGLE = 3;
const BUTTON_OPTIONS = 9;
// Gâchettes hautes et basses (standard W3C).
const BUTTON_L1 = 4;
const BUTTON_R1 = 5;
const BUTTON_L2 = 6;
const BUTTON_R2 = 7;
// Bouton PS / Home (DualShock 4, DualSense) dans le mappage standard.
const BUTTON_PS = 16;
const TRIGGER_THRESHOLD = 0.6;

/**
 * Gâchette basse enfoncée : bouton numérique, valeur analogique du bouton
 * (standard W3C), ou axe dédié sur les manettes à mapping non standard.
 * L'axe n'est lu que si la manette expose plus de quatre axes, pour ne jamais
 * confondre L2 / R2 avec le stick droit.
 */
function triggerDown(pad: Gamepad, button: number, axis: number): boolean {
  const state = pad.buttons[button];
  if (state?.pressed === true) return true;
  if ((state?.value ?? 0) > TRIGGER_THRESHOLD) return true;
  if ((pad.mapping || "").toLowerCase() === "standard") return false;
  if (pad.axes.length <= 4) return false;
  return (pad.axes[axis] ?? 0) > TRIGGER_THRESHOLD;
}

// Référence native capturée avant les masquages locaux (panneau d'options) :
// la détection du mode manette doit continuer à voir la vraie manette.
const nativeGetGamepads =
  typeof navigator !== "undefined" && typeof navigator.getGamepads === "function"
    ? navigator.getGamepads.bind(navigator)
    : null;

/** Vrai dès qu'un bouton est pressé ou qu'un stick dépasse la zone morte. */
function gamepadActivity(): boolean {
  for (const pad of nativeGetGamepads?.() ?? []) {
    if (!pad?.connected) continue;
    if (
      pad.buttons.some(
        (button) => button.pressed || button.value > ACTIVITY_BUTTON,
      )
    ) {
      return true;
    }
    if (pad.axes.some((axis) => Math.abs(axis) > ACTIVITY_AXIS)) return true;
  }
  return false;
}

interface GamepadPollerOptions {
  handlersRef: { current: GamepadHandlers };
  heldKeys: Set<string>;
  isLocked: () => boolean;
}

interface GamepadPoller {
  start: () => void;
  stop: () => void;
  resume: () => void;
  stepFromKeyboard: (time: number) => void;
}

export function createGamepadPoller({
  handlersRef,
  heldKeys,
  isLocked,
}: GamepadPollerOptions): GamepadPoller {
  let frame = 0;
  let animating = false;
  let lastNav = 0;
  let confirmHeld = false;
  let backHeld = false;
  let optionsHeld = false;
  let psHeld = false;
  let squareHeld = false;
  let l1Held = false;
  let r1Held = false;
  let l2Held = false;
  let r2Held = false;

  const stepDirection = (
    now: number,
    left: boolean,
    right: boolean,
    up: boolean,
    down: boolean,
  ) => {
    if (!(left || right || up || down)) return;
    if (now - lastNav < COOLDOWN_MS) return;
    const current = handlersRef.current;
    const handler = left
      ? current.onLeft
      : right
        ? current.onRight
        : up
          ? current.onUp
          : current.onDown;
    if (!handler) return;
    lastNav = now;
    handler();
  };

  const syncActionEdges = () => {
    let confirm = false;
    let back = false;
    let options = false;
    let square = false;
    let l1 = false;
    let r1 = false;
    let l2 = false;
    let r2 = false;
    let ps = false;

    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      const pressed = (index: number) => pad.buttons[index]?.pressed === true;
      confirm = confirm || pressed(BUTTON_CONFIRM);
      back = back || pressed(BUTTON_BACK);
      options =
        options || pressed(BUTTON_OPTIONS) || pressed(BUTTON_TRIANGLE);
      square = square || pressed(BUTTON_SQUARE);
      l1 = l1 || pressed(BUTTON_L1);
      r1 = r1 || pressed(BUTTON_R1);
      l2 = l2 || triggerDown(pad, BUTTON_L2, 2);
      r2 = r2 || triggerDown(pad, BUTTON_R2, 5);
      ps = ps || pressed(BUTTON_PS);
    }

    confirmHeld = confirm;
    backHeld = back;
    optionsHeld = options;
    squareHeld = square;
    psHeld = ps;
    l1Held = l1;
    r1Held = r1;
    l2Held = l2;
    r2Held = r2;
  };

  const tick = (now: number) => {
    // Jeu en cours : la boucle s'arrête net au lieu de continuer à vide.
    if (isGamepadSuspended()) {
      animating = false;
      frame = 0;
      return;
    }
    // Toute activité manette masque immédiatement le curseur, y compris
    // pendant qu'une zone locale (modale, menu du haut) tient la navigation.
    if (gamepadActivity()) setInputMode("gamepad");
    frame = requestAnimationFrame(tick);

    // Zone locale active : on garde les fronts à jour pour qu'un bouton
    // maintenu pendant le verrouillage ne parte pas au déverrouillage.
    if (isLocked()) {
      heldKeys.clear();
      syncActionEdges();
      return;
    }

    let left = heldDirection(heldKeys, "left");
    let right = heldDirection(heldKeys, "right");
    let up = heldDirection(heldKeys, "up");
    let down = heldDirection(heldKeys, "down");
    let confirm = false;
    let back = false;
    let options = false;
    let square = false;
    let l1 = false;
    let r1 = false;
    let l2 = false;
    let r2 = false;
    let ps = false;

    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      const pressed = (index: number) => pad.buttons[index]?.pressed === true;
      left = left || pressed(DPAD_LEFT) || pad.axes[0] < -STICK_DEADZONE;
      right = right || pressed(DPAD_RIGHT) || pad.axes[0] > STICK_DEADZONE;
      up = up || pressed(DPAD_UP) || pad.axes[1] < -STICK_DEADZONE;
      down = down || pressed(DPAD_DOWN) || pad.axes[1] > STICK_DEADZONE;
      confirm = confirm || pressed(BUTTON_CONFIRM);
      back = back || pressed(BUTTON_BACK);
      options = options || pressed(BUTTON_OPTIONS) || pressed(BUTTON_TRIANGLE);
      square = square || pressed(BUTTON_SQUARE);
      l1 = l1 || pressed(BUTTON_L1);
      r1 = r1 || pressed(BUTTON_R1);
      l2 = l2 || triggerDown(pad, BUTTON_L2, 2);
      r2 = r2 || triggerDown(pad, BUTTON_R2, 5);
      ps = ps || pressed(BUTTON_PS);
    }

    stepDirection(now, left, right, up, down);

    if (ps && !psHeld) handlersRef.current.onPs?.();
    psHeld = ps;

    if (confirm && !confirmHeld) handlersRef.current.onConfirm?.();
    confirmHeld = confirm;

    if (back && !backHeld) handlersRef.current.onBack?.();
    backHeld = back;

    if (options && !optionsHeld) handlersRef.current.onOptions?.();
    optionsHeld = options;

    if (square && !squareHeld) handlersRef.current.onSquare?.();
    squareHeld = square;

    if (l1 && !l1Held) handlersRef.current.onL1?.();
    l1Held = l1;

    if (r1 && !r1Held) handlersRef.current.onR1?.();
    r1Held = r1;

    if (l2 && !l2Held) handlersRef.current.onL2?.();
    l2Held = l2;

    if (r2 && !r2Held) handlersRef.current.onR2?.();
    r2Held = r2;
  };

  const startLoop = () => {
    if (animating || isGamepadSuspended()) return;
    animating = true;
    frame = requestAnimationFrame(tick);
  };

  const stopLoop = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    animating = false;
  };

  const stepFromKeyboard = (time: number) => {
    stepDirection(
      time,
      heldDirection(heldKeys, "left"),
      heldDirection(heldKeys, "right"),
      heldDirection(heldKeys, "up"),
      heldDirection(heldKeys, "down"),
    );
  };

  return {
    start: startLoop,
    stop: stopLoop,
    resume: () => {
      lastNav = 0;
      startLoop();
    },
    stepFromKeyboard,
  };
}
