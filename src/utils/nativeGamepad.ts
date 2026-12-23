/* Manette DualShock 4 lue en HID natif sous Windows (src-tauri/src/ds4.rs).
   WebView2 n'expose pas toujours la manette PS4 dans l'API Gamepad sans
   DS4Windows : le backend Rust lit la manette et pousse son état ici, au
   format W3C standard. Le pont n'est activé que sur Windows, et seulement
   quand le launcher est actif (aucune lecture pendant un jeu). */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  isGamepadSuspended,
  subscribeGamepadSuspension,
} from "../hooks/gamepad/inputState";

export interface NativePadState {
  connected: boolean;
  id: string;
  buttons: number[];
  axes: number[];
}

const NATIVE_EVENT = "native-gamepad";
// Manette Sony déjà exposée par la WebView : ne pas la lire deux fois.
const SONY_PAD_ID = /vendor:\s*054c\b|dualshock|054c:/i;
const STANDARD_BUTTONS = 17;
const STANDARD_AXES = 4;

function currentGetGamepads(): (() => (Gamepad | null)[]) | null {
  return typeof navigator !== "undefined" &&
    typeof navigator.getGamepads === "function"
    ? navigator.getGamepads.bind(navigator)
    : null;
}

let nativeState: NativePadState | null = null;
let nativePad: (Gamepad & { index: number }) | null = null;
// Référence native capturée au chargement, avant les masquages locaux : la
// détection du mode manette continue à voir la vraie manette.
let baseGetGamepads: (() => (Gamepad | null)[]) | null = currentGetGamepads();
let bridgeInstalled = false;
let initialized = false;
// Dernière manette annoncée par une notification de connexion : évite de
// rejouer « Manette connectée » à chaque retour au premier plan.
let announcedPadId: string | null = null;

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function readBrowserGamepads(): (Gamepad | null)[] {
  return baseGetGamepads ? (baseGetGamepads() ?? []) : [];
}

function browserShowsSonyPad(): boolean {
  return readBrowserGamepads().some(
    (entry) => entry?.connected && SONY_PAD_ID.test(entry.id ?? ""),
  );
}

function buildSyntheticPad(state: NativePadState): Gamepad {
  const buttons = [];
  for (let index = 0; index < STANDARD_BUTTONS; index += 1) {
    const value = state.buttons[index] ?? 0;
    buttons.push({ pressed: value > 0.5, touched: value > 0, value });
  }
  const axes: number[] = [];
  for (let index = 0; index < STANDARD_AXES; index += 1) {
    axes.push(state.axes[index] ?? 0);
  }
  return {
    id: state.id,
    index: 0,
    connected: true,
    mapping: "standard",
    timestamp: performance.now(),
    axes,
    buttons,
    hapticActuators: [],
    vibrationActuator: null,
  } as unknown as Gamepad & { index: number };
}

function dispatchGamepadEvent(
  type: "gamepadconnected" | "gamepaddisconnected",
  gamepad: Gamepad,
): void {
  if (
    typeof window === "undefined" ||
    typeof window.GamepadEvent !== "function"
  ) {
    return;
  }
  try {
    window.dispatchEvent(new GamepadEvent(type, { gamepad }));
  } catch {
    // L'événement n'est qu'un confort (notification) : la navigation reste active.
  }
}

/** Applique un état envoyé par le backend Rust. */
export function applyNativePadState(state: NativePadState): void {
  const previous = nativeState;
  if (!state?.connected) {
    const pad = nativePad;
    const announced = previous?.connected === true && announcedPadId !== null;
    if (announced) announcedPadId = null;
    nativeState = null;
    nativePad = null;
    if (announced && pad && !browserShowsSonyPad()) {
      dispatchGamepadEvent("gamepaddisconnected", pad);
    }
    return;
  }
  nativeState = state;
  nativePad = buildSyntheticPad(state);
  // La WebView peut exposer la même manette (elle a alors sa propre
  // notification) : ne pas annoncer une seconde fois la connexion.
  if (
    !previous?.connected &&
    announcedPadId !== state.id &&
    !browserShowsSonyPad()
  ) {
    announcedPadId = state.id;
    dispatchGamepadEvent("gamepadconnected", nativePad);
  }
}

/** Oublie l'état natif à la mise en veille, sans notification de déconnexion. */
export function clearNativePad(): void {
  nativeState = null;
  nativePad = null;
}

/** Manettes de la WebView + manette PS4 lue en HID natif si elle manque. */
export function readAllGamepads(): (Gamepad | null)[] {
  const pads = Array.from(readBrowserGamepads());
  const pad = nativePad;
  if (!nativeState?.connected || !pad) return pads;
  if (browserShowsSonyPad()) return pads;
  pad.index = pads.length;
  pads.push(pad);
  return pads;
}

/** Remplace navigator.getGamepads par le pont, une seule fois par page. */
export function installNativeGamepadBridge(): boolean {
  if (typeof navigator === "undefined" || bridgeInstalled) {
    return bridgeInstalled;
  }
  if (!baseGetGamepads) baseGetGamepads = currentGetGamepads();
  const proto = Object.getPrototypeOf(navigator) as object;
  const existing = Object.getOwnPropertyDescriptor(proto, "getGamepads");
  Object.defineProperty(proto, "getGamepads", {
    configurable: true,
    enumerable: existing?.enumerable ?? true,
    writable: true,
    value: function getGamepads() {
      return readAllGamepads();
    },
  });
  bridgeInstalled = true;
  return true;
}

function setNativeActive(active: boolean): void {
  void invoke<boolean>("native_gamepad_set_active", { active }).catch(
    (cause) => {
      console.warn("[manette] lecture HID native indisponible:", cause);
    },
  );
}

/**
 * Branche la lecture HID native quand la plateforme la propose (Windows).
 * À appeler une fois au démarrage, avant le rendu de l'application.
 */
export function initNativeGamepad(): void {
  if (initialized || !isTauriRuntime()) return;
  initialized = true;
  void invoke<boolean>("native_gamepad_supported")
    .then((supported) => {
      if (!supported || !installNativeGamepadBridge()) return;
      return listen<NativePadState>(NATIVE_EVENT, (event) => {
        applyNativePadState(event.payload);
      }).then(() => {
        subscribeGamepadSuspension((suspended) => {
          if (suspended) clearNativePad();
          setNativeActive(!suspended);
        });
        setNativeActive(!isGamepadSuspended());
      });
    })
    .catch((cause) => {
      console.warn("[manette] pont HID natif indisponible:", cause);
    });
}
