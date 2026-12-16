import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import {
  useLaunchSplash,
  type LaunchSplashOptions,
} from "./useLaunchSplash";
import type { Game } from "../../types";

const mocks = vi.hoisted(() => {
  const focusStops: Array<ReturnType<typeof vi.fn>> = [];
  const defaultFocus = (_handler: (event: { payload: boolean }) => void) => {
    const stop = vi.fn();
    focusStops.push(stop);
    return Promise.resolve(stop);
  };
  const onFocusChangedMock = vi.fn(defaultFocus);
  const setAlwaysOnTopMock = vi.fn((_visible: boolean) => Promise.resolve());
  return {
    focusStops,
    defaultFocus,
    onFocusChangedMock,
    setAlwaysOnTopMock,
  };
});

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    setAlwaysOnTop: mocks.setAlwaysOnTopMock,
    onFocusChanged: mocks.onFocusChangedMock,
  }),
}));

const GAME: Game = {
  id: "astro-bot",
  title: "Astro Bot",
  exe_path: "C:\\Games\\Astro\\astro.exe",
  steam_appid: null,
  cover_url: null,
  bg_url: null,
  last_played: null,
  playtime_seconds: 0,
  launch_options: "",
};

function setup(overrides: Partial<LaunchSplashOptions> = {}) {
  const isLaunchingRef = { current: true };
  const launchInvokedRef = { current: false };
  const closeSplashRef: { current: (() => void) | null } = { current: null };
  const launchAction = vi.fn(() => Promise.resolve());
  const launchActionRef: { current: () => void | Promise<void> } = {
    current: launchAction,
  };
  const options: LaunchSplashOptions = {
    launchingGame: GAME,
    isLaunchingRef,
    launchInvokedRef,
    closeSplashRef,
    launchActionRef,
    onSplashClosed: vi.fn(),
    onLaunchFailure: vi.fn(),
    ...overrides,
  };
  const view = renderHook(() => useLaunchSplash(options));
  return { unmount: view.unmount, closeSplashRef, launchAction };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.focusStops.length = 0;
  mocks.onFocusChangedMock.mockReset().mockImplementation(mocks.defaultFocus);
  mocks.setAlwaysOnTopMock.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useLaunchSplash", () => {
  it("journalise les échecs always-on-top et focus Tauri sans bloquer", async () => {
    const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const topCause = new Error("top");
    const closeCause = new Error("close");
    const focusCause = new Error("focus");
    mocks.setAlwaysOnTopMock
      .mockRejectedValueOnce(topCause)
      .mockRejectedValueOnce(closeCause);
    mocks.onFocusChangedMock.mockRejectedValueOnce(focusCause);
    const { closeSplashRef, launchAction } = setup();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(consoleSpy).toHaveBeenCalledWith("[splash] alwaysOnTop:", topCause);
    expect(consoleSpy).toHaveBeenCalledWith(
      "[splash] focus Tauri indisponible:",
      focusCause,
    );

    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(consoleSpy).toHaveBeenCalledWith(
      "[splash] alwaysOnTop:",
      closeCause,
    );
    expect(launchAction).toHaveBeenCalledTimes(1);
    expect(closeSplashRef.current).toBeNull();
  });

  it("retire un écouteur de focus Tauri résolu après le démontage", async () => {
    const { unmount } = setup();
    const stop = mocks.focusStops[0];

    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
