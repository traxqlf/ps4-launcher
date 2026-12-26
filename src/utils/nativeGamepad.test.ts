import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));

const PAD_ID =
  "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)";

function nativeState(overrides: Record<string, unknown> = {}) {
  const buttons = Array.from({ length: 18 }, () => 0);
  buttons[0] = 1; // Croix
  buttons[16] = 1; // PS
  const axes = [0.5, -0.25, 0, 0];
  return { connected: true, id: PAD_ID, buttons, axes, ...overrides };
}

type NavigatorProto = {
  getGamepads?: () => (Gamepad | null)[];
};

const navigatorProto = Object.getPrototypeOf(navigator) as NavigatorProto;
const originalDescriptor = Object.getOwnPropertyDescriptor(
  navigatorProto,
  "getGamepads",
);
let originalGamepadEvent: unknown;
let gamepadEventInstalled = false;
let browserPads: (Gamepad | null)[] = [];

function setBrowserGamepads(read: () => (Gamepad | null)[]): void {
  Object.defineProperty(navigatorProto, "getGamepads", {
    configurable: true,
    writable: true,
    value: read,
  });
}

function installFakeGamepadEvent(): void {
  originalGamepadEvent = (window as unknown as { GamepadEvent?: unknown })
    .GamepadEvent;
  class FakeGamepadEvent extends Event {
    gamepad: Gamepad;
    constructor(type: string, init: { gamepad: Gamepad }) {
      super(type);
      this.gamepad = init.gamepad;
    }
  }
  Object.defineProperty(window, "GamepadEvent", {
    configurable: true,
    writable: true,
    value: FakeGamepadEvent,
  });
  gamepadEventInstalled = true;
}

async function freshModule(): Promise<typeof import("./nativeGamepad")> {
  vi.resetModules();
  return import("./nativeGamepad");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.invoke.mockReset();
  mocks.listen.mockReset();
  delete (window as unknown as { __TAURI_INTERNALS__?: unknown })
    .__TAURI_INTERNALS__;
  delete (navigator as unknown as { getGamepads?: unknown }).getGamepads;
  browserPads = [];
  setBrowserGamepads(() => browserPads);
});

afterEach(() => {
  delete (navigator as unknown as { getGamepads?: unknown }).getGamepads;
  if (originalDescriptor) {
    Object.defineProperty(navigatorProto, "getGamepads", originalDescriptor);
  } else {
    delete navigatorProto.getGamepads;
  }
  delete (window as unknown as { __TAURI_INTERNALS__?: unknown })
    .__TAURI_INTERNALS__;
  if (gamepadEventInstalled) {
    Object.defineProperty(window, "GamepadEvent", {
      configurable: true,
      writable: true,
      value: originalGamepadEvent,
    });
    gamepadEventInstalled = false;
  }
});

describe("nativeGamepad", () => {
  it("ajoute la manette PS4 native au format W3C standard", async () => {
    const mod = await freshModule();
    mod.applyNativePadState(nativeState());

    const pads = mod.readAllGamepads();
    expect(pads).toHaveLength(1);
    const pad = pads[0] as Gamepad;
    expect(pad.id).toBe(PAD_ID);
    expect(pad.connected).toBe(true);
    expect(pad.mapping).toBe("standard");
    expect(pad.buttons).toHaveLength(17);
    expect(pad.buttons[0].pressed).toBe(true);
    expect(pad.buttons[16].pressed).toBe(true);
    expect(pad.buttons[6].pressed).toBe(false);
    expect(pad.axes).toEqual([0.5, -0.25, 0, 0]);
  });

  it("fait primer la DualShock 4 native sur la copie Sony de la WebView", async () => {
    const mod = await freshModule();
    const webviewSony = {
      id: PAD_ID,
      connected: true,
      mapping: "standard",
      buttons: [],
      axes: [],
    } as unknown as Gamepad;
    browserPads = [webviewSony];
    mod.applyNativePadState(nativeState());
    const pads = mod.readAllGamepads();
    expect(pads).toHaveLength(1);
    expect(pads[0]).not.toBe(webviewSony);
    expect(pads[0]?.id).toBe(PAD_ID);
    expect(pads[0]?.buttons[0]?.pressed).toBe(true);

    const xbox = {
      id: "Xbox 360 Controller (XInput STANDARD GAMEPAD Vendor: 045e Product: 028e)",
      connected: true,
      mapping: "standard",
      buttons: [],
      axes: [],
    } as unknown as Gamepad;
    const dualsense = {
      id: "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)",
      connected: true,
      mapping: "standard",
      buttons: [],
      axes: [],
    } as unknown as Gamepad;
    browserPads = [webviewSony, dualsense, xbox];
    const mixed = mod.readAllGamepads();
    expect(mixed).toHaveLength(3);
    expect(mixed[0]).toBe(dualsense);
    expect(mixed[1]).toBe(xbox);
    expect(mixed[2]?.id).toBe(PAD_ID);
    expect(mixed[2]?.buttons[0]?.pressed).toBe(true);
  });

  it("remplace navigator.getGamepads sans gêner les masquages locaux", async () => {
    const mod = await freshModule();
    mod.installNativeGamepadBridge();
    mod.applyNativePadState(nativeState());

    expect(navigator.getGamepads()).toHaveLength(1);
    expect(navigator.getGamepads()[0]?.id).toBe(PAD_ID);

    const target = navigator as Navigator & {
      getGamepads?: () => (Gamepad | null)[];
    };
    target.getGamepads = () => [];
    expect(navigator.getGamepads()).toEqual([]);
    expect(mod.readAllGamepads()).toHaveLength(1);

    delete (navigator as unknown as { getGamepads?: unknown }).getGamepads;
    expect(navigator.getGamepads()).toHaveLength(1);
  });

  it("oublie la manette en veille et ne rejoue pas la notification", async () => {
    installFakeGamepadEvent();
    const connected = vi.fn();
    const disconnected = vi.fn();
    window.addEventListener("gamepadconnected", connected);
    window.addEventListener("gamepaddisconnected", disconnected);
    try {
      const mod = await freshModule();
      mod.applyNativePadState(nativeState());
      expect(connected).toHaveBeenCalledTimes(1);
      expect(disconnected).not.toHaveBeenCalled();

      // Mise en veille : plus de manette native, aucune notification.
      mod.clearNativePad();
      expect(mod.readAllGamepads()).toEqual([]);
      // L'événement de déconnexion du backend arrive après le nettoyage.
      mod.applyNativePadState({ connected: false, id: "", buttons: [], axes: [] });
      expect(disconnected).not.toHaveBeenCalled();

      // Retour au premier plan : même manette, pas de nouvelle notification.
      mod.applyNativePadState(nativeState());
      expect(connected).toHaveBeenCalledTimes(1);
      expect(mod.readAllGamepads()).toHaveLength(1);

      // Vraie déconnexion pendant l'activité : notification, puis reconnexion.
      mod.applyNativePadState({ connected: false, id: "", buttons: [], axes: [] });
      expect(disconnected).toHaveBeenCalledTimes(1);
      expect(mod.readAllGamepads()).toEqual([]);
      mod.applyNativePadState(nativeState());
      expect(connected).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener("gamepadconnected", connected);
      window.removeEventListener("gamepaddisconnected", disconnected);
    }
  });

  it("annonce la manette native quand la WebView ne l'expose pas, sans doublon sinon", async () => {
    installFakeGamepadEvent();
    const connected = vi.fn();
    const disconnected = vi.fn();
    window.addEventListener("gamepadconnected", connected);
    window.addEventListener("gamepaddisconnected", disconnected);
    try {
      const webviewSony = {
        id: PAD_ID,
        connected: true,
        mapping: "standard",
        buttons: [],
        axes: [],
      } as unknown as Gamepad;
      browserPads = [webviewSony];
      const mod = await freshModule();
      mod.applyNativePadState(nativeState());
      // La WebView expose déjà la DS4 : sa notification Chromium suffit,
      // mais la lecture native reste prioritaire pour l'état de la manette.
      expect(connected).not.toHaveBeenCalled();
      const pads = mod.readAllGamepads();
      expect(pads).toHaveLength(1);
      expect(pads[0]).not.toBe(webviewSony);
      expect(pads[0]?.buttons[0]?.pressed).toBe(true);
      mod.applyNativePadState({
        connected: false,
        id: "",
        buttons: [],
        axes: [],
      });
      expect(disconnected).not.toHaveBeenCalled();
      expect(mod.readAllGamepads()).toEqual([webviewSony]);

      // La WebView n'expose pas la manette : le pont natif l'annonce.
      browserPads = [];
      mod.applyNativePadState(nativeState());
      expect(connected).toHaveBeenCalledTimes(1);
      expect(mod.readAllGamepads()).toHaveLength(1);
      mod.applyNativePadState({
        connected: false,
        id: "",
        buttons: [],
        axes: [],
      });
      expect(disconnected).toHaveBeenCalledTimes(1);
      expect(mod.readAllGamepads()).toEqual([]);
    } finally {
      window.removeEventListener("gamepadconnected", connected);
      window.removeEventListener("gamepaddisconnected", disconnected);
    }
  });

  it("branche le backend en Tauri et suit la mise en veille", async () => {
    (window as unknown as { __TAURI_INTERNALS__?: object }).__TAURI_INTERNALS__ =
      {};
    mocks.invoke.mockResolvedValue(true);
    mocks.listen.mockResolvedValue(vi.fn());

    const mod = await freshModule();
    const inputState = await import("../hooks/gamepad/inputState");
    inputState.setGamepadWindowFocused(true);
    inputState.setGamepadSuspended(false);

    mod.initNativeGamepad();

    await vi.waitFor(() =>
      expect(mocks.listen).toHaveBeenCalledWith(
        "native-gamepad",
        expect.any(Function),
      ),
    );
    await vi.waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("native_gamepad_set_active", {
        active: true,
      }),
    );
    expect(mocks.invoke).toHaveBeenCalledWith("native_gamepad_supported");

    const onEvent = mocks.listen.mock.calls[0][1] as (event: {
      payload: ReturnType<typeof nativeState>;
    }) => void;
    onEvent({ payload: nativeState() });
    expect(navigator.getGamepads()).toHaveLength(1);

    mocks.invoke.mockClear();
    inputState.setGamepadWindowFocused(false);
    expect(navigator.getGamepads()).toHaveLength(0);
    expect(mod.readAllGamepads()).toHaveLength(0);
    await vi.waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("native_gamepad_set_active", {
        active: false,
      }),
    );

    inputState.setGamepadWindowFocused(true);
    await vi.waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("native_gamepad_set_active", {
        active: true,
      }),
    );
    inputState.setGamepadSuspended(false);
  });

  it("ne fait rien hors Tauri ou sur une plateforme sans lecture HID", async () => {
    const mod = await freshModule();
    mod.initNativeGamepad();
    await Promise.resolve();
    expect(mocks.invoke).not.toHaveBeenCalled();

    (window as unknown as { __TAURI_INTERNALS__?: object }).__TAURI_INTERNALS__ =
      {};
    mocks.invoke.mockResolvedValue(false);
    const fresh = await freshModule();
    const stub = () => [];
    setBrowserGamepads(stub);
    fresh.initNativeGamepad();
    await vi.waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("native_gamepad_supported"),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.listen).not.toHaveBeenCalled();
    expect(navigator.getGamepads).toBe(stub);
  });
});
