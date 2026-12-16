import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useControllerBattery } from "./useControllerBattery";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

let batteryLevel: number | null = 80;

function batteryCalls() {
  return invokeMock.mock.calls.filter(
    ([command]) => command === "get_controller_battery",
  ).length;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

function setup(initialPaused = false) {
  return renderHook(
    ({ paused }) => useControllerBattery({ paused }),
    { initialProps: { paused: initialPaused } },
  );
}

beforeEach(() => {
  batteryLevel = 80;
  invokeMock.mockReset();
  invokeMock.mockImplementation((command: string) => {
    if (command === "get_controller_battery") {
      return Promise.resolve(batteryLevel);
    }
    return Promise.reject(new Error(`commande inattendue : ${command}`));
  });
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useControllerBattery", () => {
  it("lit la batterie au montage et la rafraîchit toutes les 5 secondes", async () => {
    const { result } = setup();
    await flush();
    expect(result.current).toBe(80);
    expect(batteryCalls()).toBe(1);

    batteryLevel = 55;
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current).toBe(55);
    expect(batteryCalls()).toBe(2);

    batteryLevel = null;
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current).toBeNull();
    expect(batteryCalls()).toBe(3);
  });

  it("ignore l'échec de lecture de la batterie", async () => {
    invokeMock.mockImplementation(() =>
      Promise.reject(new Error("pas de manette")),
    );
    const { result } = setup();
    await flush();

    expect(result.current).toBeNull();
    expect(batteryCalls()).toBe(1);
  });

  it("ne lit rien en pause et relit immédiatement à la reprise", async () => {
    const { result, rerender } = setup(true);
    await flush();
    expect(result.current).toBeNull();
    expect(batteryCalls()).toBe(0);

    rerender({ paused: false });
    await flush();
    expect(result.current).toBe(80);
    expect(batteryCalls()).toBe(1);

    rerender({ paused: true });
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });
    expect(batteryCalls()).toBe(1);

    batteryLevel = 42;
    rerender({ paused: false });
    await flush();
    expect(result.current).toBe(42);
    expect(batteryCalls()).toBe(2);
  });

  it("ignore une lecture résolue après la mise en pause", async () => {
    let resolveBattery!: (level: number | null) => void;
    invokeMock.mockImplementation(
      () =>
        new Promise<number | null>((resolve) => {
          resolveBattery = resolve;
        }),
    );
    const { result, rerender } = setup();
    await flush();
    expect(result.current).toBeNull();

    rerender({ paused: true });
    await act(async () => {
      resolveBattery(42);
      await Promise.resolve();
    });
    expect(result.current).toBeNull();
  });

  it("arrête le minuteur au démontage", async () => {
    const { unmount } = setup();
    await flush();
    expect(batteryCalls()).toBe(1);

    unmount();
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });
    expect(batteryCalls()).toBe(1);
  });
});
