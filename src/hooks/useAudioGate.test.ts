import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const mocks = vi.hoisted(() => {
  const focusCallbacks: Array<(event: { payload: boolean }) => void> = [];
  return {
    focusCallbacks,
    isAudioAllowedMock: vi.fn(),
    pauseBgmMock: vi.fn(),
    setAudioAllowedMock: vi.fn(),
    setGameSessionRunningMock: vi.fn(),
    setGamepadWindowFocusedMock: vi.fn(),
  };
});

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onFocusChanged: (handler: (event: { payload: boolean }) => void) => {
      mocks.focusCallbacks.push(handler);
      return Promise.resolve(vi.fn());
    },
  }),
}));
vi.mock("../utils/ps4Audio", () => ({
  isAudioAllowed: mocks.isAudioAllowedMock,
  pauseBgm: mocks.pauseBgmMock,
  setAudioAllowed: mocks.setAudioAllowedMock,
  setGameSessionRunning: mocks.setGameSessionRunningMock,
}));
vi.mock("./useGamepad", () => ({
  setGamepadWindowFocused: mocks.setGamepadWindowFocusedMock,
}));

import { setGameAudioBlocked, useAudioGate } from "./useAudioGate";

beforeEach(() => {
  // État module remis à zéro : hors session, fenêtre au premier plan.
  setGameAudioBlocked(false);
  vi.clearAllMocks();
  mocks.focusCallbacks.length = 0;
  mocks.isAudioAllowedMock.mockReturnValue(true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});

afterEach(() => {
  setGameAudioBlocked(false);
  vi.restoreAllMocks();
});

describe("useAudioGate", () => {
  it("garde le launcher muet pendant une partie même au retour au premier plan", () => {
    const { result } = renderHook(() => useAudioGate());
    expect(mocks.setAudioAllowedMock).toHaveBeenLastCalledWith(true);
    expect(result.current.canPlayAudio).toBe(true);

    act(() => setGameAudioBlocked(true));
    expect(mocks.setGameSessionRunningMock).toHaveBeenCalledWith(true);
    expect(mocks.setAudioAllowedMock).toHaveBeenLastCalledWith(false);
    expect(mocks.pauseBgmMock).toHaveBeenCalled();
    expect(result.current.canPlayAudio).toBe(false);

    // Alt-Tab : le launcher reprend le focus alors que le jeu tourne encore.
    act(() => mocks.focusCallbacks.forEach((cb) => cb({ payload: false })));
    act(() => mocks.focusCallbacks.forEach((cb) => cb({ payload: true })));
    expect(result.current.isWindowFocused).toBe(true);
    expect(mocks.setAudioAllowedMock).toHaveBeenLastCalledWith(false);
    expect(result.current.canPlayAudio).toBe(false);

    // Fin réelle de la session : le son revient au premier plan.
    act(() => setGameAudioBlocked(false));
    expect(mocks.setGameSessionRunningMock).toHaveBeenLastCalledWith(false);
    expect(mocks.setAudioAllowedMock).toHaveBeenLastCalledWith(true);
    expect(result.current.canPlayAudio).toBe(true);
  });

  it("suit le focus de la fenêtre hors session de jeu", () => {
    const { result } = renderHook(() => useAudioGate());

    act(() => mocks.focusCallbacks.forEach((cb) => cb({ payload: false })));
    expect(mocks.setAudioAllowedMock).toHaveBeenLastCalledWith(false);
    expect(result.current.isWindowFocused).toBe(false);
    expect(result.current.canPlayAudio).toBe(false);

    act(() => mocks.focusCallbacks.forEach((cb) => cb({ payload: true })));
    expect(mocks.setAudioAllowedMock).toHaveBeenLastCalledWith(true);
    expect(result.current.isWindowFocused).toBe(true);
    expect(result.current.canPlayAudio).toBe(true);
  });
});
