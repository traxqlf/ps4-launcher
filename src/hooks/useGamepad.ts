/* Point d'entrée public des entrées : réexporte l'API existante et branche le
   hook useGamepad sur les modules internes (état / suspension, clavier, boucle
   manette et retour haptique). */

import { useEffect, useRef } from "react";
import type { GamepadHandlers, GamepadOptions } from "./gamepad/types";
import {
  isGamepadSuspended,
  isGlobalGamepadLocked,
  subscribeGamepadSuspension,
} from "./gamepad/inputState";
import { attachKeyboardListeners } from "./gamepad/keyboard";
import { createGamepadPoller } from "./gamepad/polling";

export type {
  GamepadHandlers,
  GamepadOptions,
  InputMode,
} from "./gamepad/types";
export {
  getInputMode,
  isGamepadSuspended,
  setGamepadSuspended,
  setGamepadWindowFocused,
  setGlobalGamepadLock,
  setInputMode,
  shouldIgnoreClick,
  subscribeGamepadSuspension,
} from "./gamepad/inputState";
export { triggerHaptic } from "./gamepad/haptics";
export {
  hasSystemModifier,
  isMenuKey,
  isTypingTarget,
} from "./gamepad/keyboard";

export function useGamepad(
  handlers: GamepadHandlers,
  options?: GamepadOptions,
) {
  const suspendable = options?.suspendable === true;
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const heldKeys = new Set<string>();
    const isLocked = () => suspendable && isGlobalGamepadLocked();
    const poller = createGamepadPoller({
      handlersRef,
      heldKeys,
      isLocked,
    });
    const unsubscribe = subscribeGamepadSuspension((suspended) => {
      if (suspended) {
        heldKeys.clear();
        poller.stop();
      } else {
        poller.resume();
      }
    });
    poller.start();
    const detachKeyboard = attachKeyboardListeners({
      handlersRef,
      isSuspended: isGamepadSuspended,
      isLocked,
      onDirectionDown: (key) => {
        heldKeys.add(key);
        poller.stepFromKeyboard(performance.now());
      },
      onDirectionUp: (key) => {
        heldKeys.delete(key);
      },
      onWindowBlur: () => heldKeys.clear(),
    });

    return () => {
      unsubscribe();
      poller.stop();
      detachKeyboard();
    };
  }, [suspendable]);
}
