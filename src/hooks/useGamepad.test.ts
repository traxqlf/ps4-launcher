import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook } from "@testing-library/react";
import {
  getInputMode,
  hasSystemModifier,
  isGamepadSuspended,
  isMenuKey,
  isTypingTarget,
  setGamepadSuspended,
  setGamepadWindowFocused,
  setGlobalGamepadLock,
  setInputMode,
  shouldIgnoreClick,
  subscribeGamepadSuspension,
  triggerHaptic,
  useGamepad,
} from "./useGamepad";

const originalGetGamepads = navigator.getGamepads;
let pads: (Gamepad | null)[] = [];
let getGamepadsMock = vi.fn((): (Gamepad | null)[] => pads);

let frames: Map<number, FrameRequestCallback>;
let nextFrameId = 1;

function runFrame(time: number) {
  const batch = Array.from(frames.values());
  frames.clear();
  act(() => {
    for (const callback of batch) callback(time);
  });
}

function makePad({
  pressed = [],
  values = {},
  axes = [0, 0, 0, 0],
  mapping = "standard",
}: {
  pressed?: number[];
  values?: Record<number, number>;
  axes?: number[];
  mapping?: string;
} = {}): Gamepad {
  const buttons = Array.from({ length: 17 }, (_, index) => ({
    pressed: pressed.includes(index),
    touched: pressed.includes(index),
    value: values[index] ?? (pressed.includes(index) ? 1 : 0),
  }));
  return { connected: true, buttons, axes, mapping } as unknown as Gamepad;
}

function resetGamepadState() {
  setGamepadSuspended(false);
  setGamepadWindowFocused(true);
  setGlobalGamepadLock(false);
  setInputMode("mouse");
  document.documentElement.classList.remove(
    "input-mode-gamepad",
    "ps4-launcher-suspended",
  );
  document.body.classList.remove("input-mode-gamepad");
}

beforeEach(() => {
  vi.clearAllMocks();
  pads = [];
  frames = new Map();
  nextFrameId = 1;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = nextFrameId;
    nextFrameId += 1;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
  getGamepadsMock = vi.fn(() => pads);
  Object.defineProperty(navigator, "getGamepads", {
    configurable: true,
    value: getGamepadsMock,
  });
  resetGamepadState();
});

afterEach(() => {
  resetGamepadState();
  if (originalGetGamepads) {
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: originalGetGamepads,
    });
  } else {
    delete (navigator as unknown as { getGamepads?: unknown }).getGamepads;
  }
});

describe("useGamepad", () => {
  it("arrête la boucle en arrière-plan puis la reprend au retour au premier plan", () => {
    const onConfirm = vi.fn();
    const listener = vi.fn();
    const unsubscribe = subscribeGamepadSuspension(listener);

    try {
      const { unmount } = renderHook(() => useGamepad({ onConfirm }));
      expect(frames.size).toBe(1);

      runFrame(1000);
      expect(getGamepadsMock).toHaveBeenCalledTimes(1);
      expect(frames.size).toBe(1);

      setGamepadWindowFocused(false);
      expect(isGamepadSuspended()).toBe(true);
      expect(listener).toHaveBeenLastCalledWith(true);
      expect(
        document.documentElement.classList.contains("ps4-launcher-suspended"),
      ).toBe(true);
      expect(frames.size).toBe(0);
      getGamepadsMock.mockClear();

      fireEvent.keyDown(window, { key: "Enter" });
      expect(onConfirm).not.toHaveBeenCalled();
      setGamepadSuspended(true);
      expect(isGamepadSuspended()).toBe(true);
      expect(getGamepadsMock).not.toHaveBeenCalled();
      expect(frames.size).toBe(0);

      setGamepadWindowFocused(true);
      expect(isGamepadSuspended()).toBe(false);
      expect(listener).toHaveBeenLastCalledWith(false);
      expect(
        document.documentElement.classList.contains("ps4-launcher-suspended"),
      ).toBe(false);
      expect(frames.size).toBe(1);

      setGamepadSuspended(false);
      setGamepadSuspended(true);
      expect(isGamepadSuspended()).toBe(false);
      expect(frames.size).toBe(1);
      fireEvent.keyDown(window, { key: "Enter" });
      expect(onConfirm).toHaveBeenCalledTimes(1);
      runFrame(1100);
      expect(getGamepadsMock).toHaveBeenCalledTimes(1);

      unmount();
      expect(frames.size).toBe(0);
    } finally {
      unsubscribe();
    }
  });

  it("bloque les entrées avec le verrou global sans rejouer un bouton maintenu", () => {
    const onConfirm = vi.fn();
    const onRight = vi.fn();
    vi.spyOn(performance, "now").mockReturnValue(5000);
    const { unmount } = renderHook(() =>
      useGamepad({ onConfirm, onRight }, { suspendable: true }),
    );

    setGlobalGamepadLock(true);
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyUp(window, { key: "ArrowRight" });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onRight).not.toHaveBeenCalled();

    pads = [makePad({ pressed: [0] })];
    runFrame(1000);
    expect(onConfirm).not.toHaveBeenCalled();

    setGlobalGamepadLock(false);
    runFrame(1016);
    expect(onConfirm).not.toHaveBeenCalled();

    pads = [makePad()];
    runFrame(1032);
    pads = [makePad({ pressed: [0] })];
    runFrame(1048);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyUp(window, { key: "ArrowRight" });
    expect(onRight).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("ignore le verrou global pour un hook non suspendable", () => {
    setGlobalGamepadLock(true);
    const onConfirm = vi.fn();
    const { unmount } = renderHook(() => useGamepad({ onConfirm }));

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("déclenche une seule fois par front les boutons d'action, les gâchettes et Triangle", () => {
    const confirm = vi.fn();
    const back = vi.fn();
    const options = vi.fn();
    const square = vi.fn();
    const l1 = vi.fn();
    const r1 = vi.fn();
    const l2 = vi.fn();
    const r2 = vi.fn();
    const ps = vi.fn();
    const { unmount } = renderHook(() =>
      useGamepad({
        onConfirm: confirm,
        onBack: back,
        onOptions: options,
        onSquare: square,
        onL1: l1,
        onR1: r1,
        onL2: l2,
        onR2: r2,
        onPs: ps,
      }),
    );
    const cases: Array<[number, typeof confirm]> = [
      [0, confirm],
      [1, back],
      [9, options],
      [2, square],
      [4, l1],
      [5, r1],
      [6, l2],
      [7, r2],
      [16, ps],
    ];
    let time = 1000;

    for (const [button, spy] of cases) {
      pads = [makePad({ pressed: [button] })];
      runFrame(time);
      time += 16;
      expect(spy).toHaveBeenCalledTimes(1);

      runFrame(time);
      time += 16;
      expect(spy).toHaveBeenCalledTimes(1);

      pads = [makePad()];
      runFrame(time);
      time += 16;

      pads = [makePad({ pressed: [button] })];
      runFrame(time);
      time += 16;
      expect(spy).toHaveBeenCalledTimes(2);

      pads = [makePad()];
      runFrame(time);
      time += 16;
    }

    pads = [makePad({ pressed: [3] })];
    runFrame(time);
    expect(options).toHaveBeenCalledTimes(3);
    unmount();
  });

  it("lit les gâchettes analogiques et les axes hors mapping standard", () => {
    const onL2 = vi.fn();
    const onR2 = vi.fn();
    const { unmount } = renderHook(() => useGamepad({ onL2, onR2 }));

    pads = [makePad({ values: { 6: 0.7 } })];
    runFrame(1000);
    expect(onL2).toHaveBeenCalledTimes(1);

    pads = [makePad({ values: { 6: 0.6 } })];
    runFrame(1016);
    pads = [makePad({ values: { 7: 0.8 } })];
    runFrame(1032);
    expect(onR2).toHaveBeenCalledTimes(1);

    pads = [
      makePad({ axes: [0, 0, 0.9, 0, 0, 0.9], mapping: "standard" }),
    ];
    runFrame(1048);
    expect(onL2).toHaveBeenCalledTimes(1);
    expect(onR2).toHaveBeenCalledTimes(1);

    pads = [makePad({ axes: [0, 0, 0.8, 0, 0, 0.7], mapping: "" })];
    runFrame(1064);
    expect(onL2).toHaveBeenCalledTimes(2);
    expect(onR2).toHaveBeenCalledTimes(2);

    pads = [makePad({ axes: [0, 0, 0, 0], mapping: "" })];
    runFrame(1080);
    pads = [makePad({ axes: [0, 0, 0.8, 0], mapping: "" })];
    runFrame(1096);
    expect(onL2).toHaveBeenCalledTimes(2);
    expect(onR2).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("route la croix directionnelle et le stick avec le cooldown de 180 ms", () => {
    const onLeft = vi.fn();
    const onRight = vi.fn();
    const { unmount } = renderHook(() => useGamepad({ onLeft, onRight }));

    pads = [makePad({ pressed: [15] })];
    runFrame(1000);
    expect(onRight).toHaveBeenCalledTimes(1);
    runFrame(1100);
    expect(onRight).toHaveBeenCalledTimes(1);
    runFrame(1180);
    expect(onRight).toHaveBeenCalledTimes(2);

    pads = [makePad()];
    runFrame(1200);
    pads = [makePad({ axes: [-0.8, 0, 0, 0] })];
    runFrame(1400);
    expect(onLeft).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("route les touches clavier et ignore saisie, modificateurs et répétitions", () => {
    const onConfirm = vi.fn();
    const onBack = vi.fn();
    const onOptions = vi.fn();
    const onSquare = vi.fn();
    const onUp = vi.fn();
    const onDown = vi.fn();
    const { unmount } = renderHook(() =>
      useGamepad({ onConfirm, onBack, onOptions, onSquare, onUp, onDown }),
    );
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "a" });
    fireEvent.keyDown(input, { key: "y" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "z" });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    expect(onOptions).not.toHaveBeenCalled();
    expect(onDown).not.toHaveBeenCalled();
    expect(onUp).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(document.activeElement).not.toBe(input);
    expect(onBack).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Enter", repeat: true });
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    fireEvent.keyDown(window, { key: "a", metaKey: true });
    fireEvent.keyDown(window, { key: "a", altKey: true });
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "a" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onConfirm).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(window, { key: "b" });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(onBack).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(window, { key: "y" });
    fireEvent.keyDown(window, { key: "o" });
    expect(onOptions).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(window, { key: "x" });
    expect(onSquare).toHaveBeenCalledTimes(1);

    input.remove();
    unmount();
  });

  it("route les directions clavier ZQSD et flèches avec le cooldown de 180 ms", () => {
    let time = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => time);
    const onLeft = vi.fn();
    const onRight = vi.fn();
    const onUp = vi.fn();
    const onDown = vi.fn();
    const { unmount } = renderHook(() =>
      useGamepad({ onLeft, onRight, onUp, onDown }),
    );
    const press = (key: string, at: number) => {
      time = at;
      fireEvent.keyDown(window, { key });
      fireEvent.keyUp(window, { key });
    };

    press("ArrowLeft", 1200);
    press("q", 1400);
    expect(onLeft).toHaveBeenCalledTimes(2);
    press("ArrowRight", 1600);
    press("d", 1800);
    expect(onRight).toHaveBeenCalledTimes(2);
    press("ArrowUp", 2000);
    press("z", 2200);
    expect(onUp).toHaveBeenCalledTimes(2);
    press("ArrowDown", 2400);
    press("s", 2600);
    expect(onDown).toHaveBeenCalledTimes(2);

    time = 2700;
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.keyUp(window, { key: "ArrowLeft" });
    expect(onLeft).toHaveBeenCalledTimes(2);

    time = 3000;
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onRight).toHaveBeenCalledTimes(3);
    runFrame(3100);
    expect(onRight).toHaveBeenCalledTimes(3);
    runFrame(3180);
    expect(onRight).toHaveBeenCalledTimes(4);
    fireEvent.keyUp(window, { key: "ArrowRight" });
    runFrame(3400);
    expect(onRight).toHaveBeenCalledTimes(4);
    unmount();
  });

  it("gère le mode d'entrée, les clics ignorés et les aides clavier", () => {
    expect(getInputMode()).toBe("mouse");
    expect(shouldIgnoreClick({ detail: 1 })).toBe(false);

    setInputMode("gamepad");
    expect(getInputMode()).toBe("gamepad");
    expect(
      document.documentElement.classList.contains("input-mode-gamepad"),
    ).toBe(true);
    expect(document.body.classList.contains("input-mode-gamepad")).toBe(true);
    expect(shouldIgnoreClick({ detail: 1 })).toBe(true);
    expect(shouldIgnoreClick({ detail: 0 })).toBe(false);

    setInputMode("mouse");
    expect(
      document.documentElement.classList.contains("input-mode-gamepad"),
    ).toBe(false);
    expect(document.body.classList.contains("input-mode-gamepad")).toBe(false);

    for (const key of [
      "ArrowUp",
      "z",
      "Enter",
      "a",
      "Escape",
      "b",
      "y",
      "o",
      "x",
    ]) {
      expect(isMenuKey(key)).toBe(true);
    }
    expect(isMenuKey("F1")).toBe(false);

    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    document.body.append(input, textarea, select);
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(textarea)).toBe(true);
    expect(isTypingTarget(select)).toBe(true);
    expect(isTypingTarget(document.body)).toBe(false);
    input.focus();
    expect(isTypingTarget(null)).toBe(true);
    input.blur();
    input.remove();
    textarea.remove();
    select.remove();

    expect(hasSystemModifier(new KeyboardEvent("keydown", { key: "a" }))).toBe(
      false,
    );
    expect(
      hasSystemModifier(
        new KeyboardEvent("keydown", { key: "a", ctrlKey: true }),
      ),
    ).toBe(true);
    expect(
      hasSystemModifier(
        new KeyboardEvent("keydown", { key: "a", metaKey: true }),
      ),
    ).toBe(true);
    expect(
      hasSystemModifier(
        new KeyboardEvent("keydown", { key: "a", altKey: true }),
      ),
    ).toBe(true);
  });

  it("efface les directions maintenues au blur et retire ses écouteurs au démontage", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const onRight = vi.fn();
    const onConfirm = vi.fn();
    const { unmount } = renderHook(() =>
      useGamepad({ onRight, onConfirm }),
    );

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onRight).toHaveBeenCalledTimes(1);
    runFrame(1200);
    expect(onRight).toHaveBeenCalledTimes(2);

    fireEvent.blur(window);
    runFrame(1400);
    expect(onRight).toHaveBeenCalledTimes(2);
    fireEvent.keyUp(window, { key: "ArrowRight" });

    unmount();
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onRight).toHaveBeenCalledTimes(2);
  });

  it("empêche les actions par défaut des touches et stoppe Échap dans un champ", () => {
    vi.spyOn(performance, "now").mockReturnValue(5000);
    const onConfirm = vi.fn();
    const onBack = vi.fn();
    const { unmount } = renderHook(() =>
      useGamepad({ onConfirm, onBack }),
    );

    const confirmEvent = new KeyboardEvent("keydown", {
      key: "a",
      bubbles: true,
      cancelable: true,
    });
    fireEvent(window, confirmEvent);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(confirmEvent.defaultPrevented).toBe(true);

    const rightEvent = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true,
    });
    fireEvent(window, rightEvent);
    expect(rightEvent.defaultPrevented).toBe(true);

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    const escapeEvent = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    const stopPropagation = vi.spyOn(escapeEvent, "stopPropagation");
    fireEvent(input, escapeEvent);
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(escapeEvent.defaultPrevented).toBe(false);
    expect(document.activeElement).not.toBe(input);
    expect(onBack).not.toHaveBeenCalled();

    input.remove();
    unmount();
  });

  it("déclenche le retour haptique quand le vibreur existe", () => {
    const playEffect = vi.fn(() => Promise.resolve());
    pads = [
      {
        connected: true,
        vibrationActuator: { playEffect },
      } as unknown as Gamepad,
    ];

    triggerHaptic(90, 0.25, 0.35);
    expect(playEffect).toHaveBeenCalledWith("dual-rumble", {
      startDelay: 0,
      duration: 90,
      weakMagnitude: 0.25,
      strongMagnitude: 0.35,
    });

    pads = [{ connected: true } as unknown as Gamepad];
    expect(() => triggerHaptic()).not.toThrow();
  });

  it("passe en mode manette dès que la boucle détecte une activité", async () => {
    vi.resetModules();
    pads = [makePad({ axes: [0.3, 0, 0, 0] })];
    const fresh = await import("./useGamepad");
    fresh.setInputMode("mouse");
    const { unmount } = renderHook(() => fresh.useGamepad({}));

    runFrame(1000);
    expect(fresh.getInputMode()).toBe("gamepad");
    expect(
      document.documentElement.classList.contains("input-mode-gamepad"),
    ).toBe(true);
    unmount();
  });
});
