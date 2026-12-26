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

/** État du pont natif vu par l'interface (écran de diagnostic F8). */
export interface NativeBridgeDiagnostics {
  initialized: boolean;
  supported: boolean | null;
  bridgeInstalled: boolean;
  listening: boolean;
  eventsReceived: number;
  lastEventAt: number | null;
  activeRequested: boolean | null;
  activeSent: boolean | null;
  activeError: string | null;
  initError: string | null;
  nativeConnected: boolean;
  suspended: boolean;
  browserPads: { id: string; connected: boolean }[];
  exportedPads: { id: string; connected: boolean }[];
}

const NATIVE_EVENT = "native-gamepad";
// DualShock 4 exposée par la WebView : écartée quand la lecture native est
// active, car WebView2 peut en exposer une copie figée ou peu fiable. Les
// DualSense (même constructeur 054c, autres produits) restent visibles.
const DS4_PAD_ID =
  /vendor:\s*054c\s+product:\s*(?:05c4|09cc|0ba0)\b|054c[-:](?:05c4|09cc|0ba0)\b|dualshock/i;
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
// Diagnostic en direct : ce que le pont natif a réellement reçu et envoyé.
let supportedDiag: boolean | null = null;
let listeningDiag = false;
let eventsReceived = 0;
let lastEventAt: number | null = null;
let activeRequested: boolean | null = null;
let activeSent: boolean | null = null;
let activeError: string | null = null;
let initError: string | null = null;
// Dernière manette annoncée par une notification de connexion : évite de
// rejouer « Manette connectée » à chaque retour au premier plan.
let announcedPadId: string | null = null;

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function readBrowserGamepads(): (Gamepad | null)[] {
  return baseGetGamepads ? (baseGetGamepads() ?? []) : [];
}

function isDs4Pad(entry: Gamepad | null): boolean {
  return Boolean(entry?.connected && DS4_PAD_ID.test(entry.id ?? ""));
}

function browserShowsDs4Pad(): boolean {
  return readBrowserGamepads().some((entry) => isDs4Pad(entry));
}

/** Retire les copies DualShock 4 de la WebView quand la lecture native prime. */
function withoutDs4Pads(pads: (Gamepad | null)[]): (Gamepad | null)[] {
  return pads.filter((entry) => !isDs4Pad(entry));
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
    if (announced && pad && !browserShowsDs4Pad()) {
      dispatchGamepadEvent("gamepaddisconnected", pad);
    }
    return;
  }
  nativeState = state;
  nativePad = buildSyntheticPad(state);
  // Si la WebView liste déjà la DualShock 4, Chromium émet sa propre
  // notification de connexion : ne pas la doubler. Sinon (WebView2 ne
  // l'expose pas), le pont natif annonce la manette une seule fois.
  if (
    !previous?.connected &&
    announcedPadId !== state.id &&
    !browserShowsDs4Pad()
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

/** Photographie du pont natif pour l'écran de diagnostic. */
export function getNativeGamepadDiagnostics(): NativeBridgeDiagnostics {
  const connectedPads = (pads: (Gamepad | null)[]) =>
    pads
      .filter((pad): pad is Gamepad => Boolean(pad?.connected))
      .map((pad) => ({ id: pad.id, connected: true }));
  return {
    initialized,
    supported: supportedDiag,
    bridgeInstalled,
    listening: listeningDiag,
    eventsReceived,
    lastEventAt,
    activeRequested,
    activeSent,
    activeError,
    initError,
    nativeConnected: Boolean(nativeState?.connected),
    suspended: isGamepadSuspended(),
    browserPads: connectedPads(readBrowserGamepads()),
    exportedPads: connectedPads(readAllGamepads()),
  };
}

/** Manettes de la WebView + manette PS4 lue en HID natif (prioritaire). */
export function readAllGamepads(): (Gamepad | null)[] {
  const browserPads = Array.from(readBrowserGamepads());
  const pad = nativePad;
  if (!nativeState?.connected || !pad) return browserPads;
  // La DualShock 4 native prime sur la copie que la WebView2 peut exposer :
  // on écarte les copies DualShock 4 de la WebView pour éviter doublons et
  // états incohérents. Les autres manettes (Xbox, DualSense, etc.) restent.
  const pads = withoutDs4Pads(browserPads);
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

let activeQueue: Promise<void> = Promise.resolve();
let pendingActive: boolean | null = null;

function setNativeActive(active: boolean): void {
  // Les commandes Rust asynchrones peuvent s'exécuter dans le désordre si
  // deux bascules se croisent (blur puis focus) : on les envoie une par une,
  // et seule la dernière demande en attente part. Le lecteur ne peut donc
  // jamais rester arrêté alors que le launcher est actif.
  pendingActive = active;
  activeRequested = active;
  activeQueue = activeQueue
    .catch(() => {})
    .then(() => {
      if (pendingActive === null) return;
      const next = pendingActive;
      pendingActive = null;
      return invoke<boolean>("native_gamepad_set_active", { active: next })
        .then(() => {
          activeSent = next;
          activeError = null;
        })
        .catch((cause) => {
          activeError = String(cause);
          console.warn("[manette] lecture HID native indisponible:", cause);
        });
    });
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
      supportedDiag = supported;
      if (!supported || !installNativeGamepadBridge()) return;
      return listen<NativePadState>(NATIVE_EVENT, (event) => {
        eventsReceived += 1;
        lastEventAt = Date.now();
        applyNativePadState(event.payload);
      }).then(() => {
        listeningDiag = true;
        subscribeGamepadSuspension((suspended) => {
          if (suspended) clearNativePad();
          setNativeActive(!suspended);
        });
        setNativeActive(!isGamepadSuspended());
      });
    })
    .catch((cause) => {
      initError = String(cause);
      console.warn("[manette] pont HID natif indisponible:", cause);
    });
}
