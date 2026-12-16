import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useModalGamepadGuard } from "./useModalGamepadGuard";

let frames: Map<number, FrameRequestCallback>;
let nextFrameId = 1;

function runFrame(time: number) {
  const batch = Array.from(frames.values());
  frames.clear();
  act(() => {
    for (const callback of batch) callback(time);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  frames = new Map();
  nextFrameId = 1;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = nextFrameId++;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
});

describe("useModalGamepadGuard", () => {
  it("capture la vraie API des manettes avant tout masquage local", () => {
    const original = navigator.getGamepads;
    const real = vi.fn(
      () => [{ connected: true, buttons: [] }] as unknown as Gamepad[],
    );
    const masked = vi.fn(() => [] as Gamepad[]);
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: real,
    });

    try {
      const { result, rerender } = renderHook(() =>
        useModalGamepadGuard({ modalOpen: false }),
      );
      expect(result.current.modalGuard).toBe(false);
      expect(result.current.realGamepads).toBeTypeOf("function");
      expect(result.current.realGamepads?.()).toHaveLength(1);
      expect(real).toHaveBeenCalledTimes(1);

      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: masked,
      });
      rerender();

      expect(result.current.realGamepads?.()).toHaveLength(1);
      expect(real).toHaveBeenCalledTimes(2);
      expect(masked).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: original,
      });
    }
  });

  it("garde le verrou jusqu'au relâchement des boutons et après 200 ms", () => {
    let pressed = false;
    const getGamepads = vi.fn(
      () =>
        [
          { connected: true, buttons: [{ pressed }] },
        ] as unknown as Gamepad[],
    );
    const original = navigator.getGamepads;
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: getGamepads,
    });
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);

    try {
      const { result } = renderHook(() =>
        useModalGamepadGuard({ modalOpen: false }),
      );
      expect(result.current.realGamepads?.()).toHaveLength(1);

      act(() => result.current.armModalGuard());
      expect(result.current.modalGuard).toBe(true);
      expect(frames.size).toBe(1);

      runFrame(1100);
      expect(result.current.modalGuard).toBe(true);
      expect(frames.size).toBe(1);

      pressed = true;
      runFrame(1300);
      expect(result.current.modalGuard).toBe(true);
      expect(frames.size).toBe(1);

      pressed = false;
      runFrame(1500);
      expect(result.current.modalGuard).toBe(false);
      expect(frames.size).toBe(0);
      expect(now).toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: original,
      });
    }
  });

  it("ignore les boutons d'une manette déconnectée", () => {
    const original = navigator.getGamepads;
    const getGamepads = vi.fn(
      () =>
        [
          { connected: false, buttons: [{ pressed: true }] },
        ] as unknown as Gamepad[],
    );
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: getGamepads,
    });
    vi.spyOn(performance, "now").mockReturnValue(1000);

    try {
      const { result } = renderHook(() =>
        useModalGamepadGuard({ modalOpen: false }),
      );

      act(() => result.current.armModalGuard());
      expect(frames.size).toBe(1);

      runFrame(1200);
      expect(result.current.modalGuard).toBe(false);
      expect(frames.size).toBe(0);
    } finally {
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: original,
      });
    }
  });

  it("attend la fermeture de la modale avant de lancer la garde", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const { result, rerender } = renderHook(
      ({ modalOpen }) => useModalGamepadGuard({ modalOpen }),
      { initialProps: { modalOpen: true } },
    );

    act(() => result.current.armModalGuard());
    expect(result.current.modalGuard).toBe(true);
    expect(frames.size).toBe(0);

    rerender({ modalOpen: false });
    expect(frames.size).toBe(1);

    runFrame(1200);
    expect(result.current.modalGuard).toBe(false);
    expect(frames.size).toBe(0);
  });

  it("annule la garde quand une autre modale s'ouvre et nettoie au démontage", () => {
    const { result, rerender, unmount } = renderHook(
      ({ modalOpen }) => useModalGamepadGuard({ modalOpen }),
      { initialProps: { modalOpen: false } },
    );

    act(() => result.current.armModalGuard());
    expect(frames.size).toBe(1);

    rerender({ modalOpen: true });
    expect(frames.size).toBe(0);

    rerender({ modalOpen: false });
    expect(frames.size).toBe(1);

    unmount();
    expect(frames.size).toBe(0);
  });

  it("libère la garde après 200 ms quand l'API des manettes est absente", () => {
    const original = navigator.getGamepads;
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: undefined,
    });
    vi.spyOn(performance, "now").mockReturnValue(1000);

    try {
      const { result } = renderHook(() =>
        useModalGamepadGuard({ modalOpen: false }),
      );
      expect(result.current.realGamepads).toBeNull();

      act(() => result.current.armModalGuard());
      expect(frames.size).toBe(1);

      runFrame(1200);
      expect(result.current.modalGuard).toBe(false);
      expect(frames.size).toBe(0);
    } finally {
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: original,
      });
    }
  });
});
