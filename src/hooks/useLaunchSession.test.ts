import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type {
  LaunchSessionHandle,
  LaunchSessionProps,
} from "../components/LaunchSession";
import { useLaunchSession } from "./useLaunchSession";
import type { Game } from "../types";

const mocks = vi.hoisted(() => {
  const listeners = new Map<
    string,
    (event: { payload: unknown }) => void
  >();
  const listenMock = vi.fn(
    (name: string, handler: (event: { payload: unknown }) => void) => {
      listeners.set(name, handler);
      return Promise.resolve(vi.fn());
    },
  );
  const setAlwaysOnTopMock = vi.fn((_visible: boolean) => Promise.resolve());
  const onFocusChangedMock = vi.fn(() => Promise.resolve(vi.fn()));
  return {
    listeners,
    listenMock,
    setAlwaysOnTopMock,
    onFocusChangedMock,
  };
});

vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listenMock }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    setAlwaysOnTop: mocks.setAlwaysOnTopMock,
    onFocusChanged: mocks.onFocusChangedMock,
  }),
}));
vi.mock("./useAudioGate", () => ({ setGameAudioBlocked: vi.fn() }));
vi.mock("./useGamepad", () => ({ setGamepadSuspended: vi.fn() }));
vi.mock("../utils/ps4Audio", () => ({
  pauseBgm: vi.fn(),
  playGameStart: vi.fn(),
  resumeBgm: vi.fn(),
}));
vi.mock("../components/Ps4Notification", () => ({ notify: vi.fn() }));

const ASTRO: Game = {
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

const OTHER: Game = {
  ...ASTRO,
  id: "autre-jeu",
  title: "Autre jeu",
};

function makeProps(
  overrides: Partial<LaunchSessionProps> = {},
): LaunchSessionProps {
  const controlRef = { current: null as LaunchSessionHandle | null };
  return {
    selectedGame: ASTRO,
    busy: false,
    onStateChange: vi.fn(),
    onLaunchGame: vi.fn(),
    onCloseLibrary: vi.fn(),
    stopThemeAudio: vi.fn(),
    onGamesUpdated: vi.fn(),
    resolveGame: () => ASTRO,
    onPlaytimeUpdated: vi.fn(),
    controlRef,
    ...overrides,
  };
}

function setup(overrides: Partial<LaunchSessionProps> = {}) {
  const props = makeProps(overrides);
  const view = renderHook(() => useLaunchSession(props));
  return { props, ...view };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.listeners.clear();
  mocks.listenMock.mockClear();
  mocks.setAlwaysOnTopMock.mockReset().mockResolvedValue(undefined);
  mocks.onFocusChangedMock.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useLaunchSession", () => {
  it("maintient le verrou pendant la session, le libère à la fin réelle et autorise un nouveau lancement", () => {
    const { props, result } = setup();

    act(() => props.controlRef!.current!.launchSelected());
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(props.onStateChange).toHaveBeenLastCalledWith(null, true);
    expect(props.onLaunchGame).toHaveBeenCalledTimes(1);

    act(() => {
      props.controlRef!.current!.launchSelected();
      props.controlRef!.current!.launchFromLibrary(ASTRO);
    });
    expect(props.onCloseLibrary).not.toHaveBeenCalled();
    expect(props.onStateChange).toHaveBeenLastCalledWith(null, true);
    expect(props.onLaunchGame).toHaveBeenCalledTimes(1);

    const ended = mocks.listeners.get("game-session-ended")!;
    act(() =>
      ended({ payload: { gameId: ASTRO.id, durationSeconds: 0 } }),
    );
    expect(props.onStateChange).toHaveBeenLastCalledWith(null, false);

    act(() => props.controlRef!.current!.launchSelected());
    expect(result.current.launchingGame).toBe(ASTRO);
    expect(props.onStateChange).toHaveBeenLastCalledWith(ASTRO, false);
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(props.onLaunchGame).toHaveBeenCalledTimes(2);
    expect(props.onLaunchGame).toHaveBeenLastCalledWith(ASTRO.id);
  });

  it("met le miroir d'état à jour avec le dernier callback après un rendu", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { props, rerender } = setup({ onStateChange: first });

    act(() => props.controlRef!.current!.launchSelected());
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith(ASTRO, false);

    props.onStateChange = second;
    rerender();
    const ended = mocks.listeners.get("game-session-ended")!;
    act(() =>
      ended({ payload: { gameId: ASTRO.id, durationSeconds: 0 } }),
    );
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith(null, false);
  });

  it("conserve le splash et le lancement différé si games-updated arrive pendant le compte à rebours", () => {
    const { props, result } = setup();

    act(() => props.controlRef!.current!.launchSelected());
    const updated = mocks.listeners.get("games-updated")!;
    act(() => updated({ payload: [ASTRO] }));
    expect(props.onGamesUpdated).toHaveBeenCalledWith([ASTRO]);
    expect(props.onStateChange).toHaveBeenLastCalledWith(ASTRO, false);
    expect(result.current.launchingGame).toBe(ASTRO);

    act(() => props.controlRef!.current!.launchFromLibrary(OTHER));
    expect(props.onCloseLibrary).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(props.onLaunchGame).toHaveBeenCalledTimes(1);
    expect(props.onLaunchGame).toHaveBeenCalledWith(ASTRO.id);

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(result.current.launchingGame).toBeNull();
    expect(props.onStateChange).toHaveBeenLastCalledWith(null, true);
  });

  it("ferme le splash actif et annule le lancement différé sur game-session-ended", () => {
    const { props, result } = setup();

    act(() => props.controlRef!.current!.launchSelected());
    const ended = mocks.listeners.get("game-session-ended")!;
    act(() =>
      ended({ payload: { gameId: ASTRO.id, durationSeconds: 0 } }),
    );
    expect(result.current.launchingGame).toBeNull();
    expect(props.onStateChange).toHaveBeenLastCalledWith(null, false);
    expect(mocks.setAlwaysOnTopMock).toHaveBeenLastCalledWith(false);

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(props.onLaunchGame).not.toHaveBeenCalled();
  });

  it("met le handle à jour à chaque rendu et supporte son absence", () => {
    const firstRef = { current: null as LaunchSessionHandle | null };
    const { props, result, rerender } = setup({ controlRef: firstRef });
    const firstHandle = firstRef.current;
    expect(firstHandle).not.toBeNull();

    const nextRef = { current: null as LaunchSessionHandle | null };
    props.selectedGame = OTHER;
    props.controlRef = nextRef;
    rerender();
    expect(nextRef.current).not.toBeNull();
    expect(nextRef.current).not.toBe(firstHandle);

    act(() => nextRef.current!.launchSelected());
    expect(props.onStateChange).toHaveBeenLastCalledWith(OTHER, false);
    expect(result.current.launchingGame).toBe(OTHER);

    props.controlRef = undefined;
    rerender();
    expect(result.current.launchingGame).toBe(OTHER);
    expect(props.onStateChange).toHaveBeenLastCalledWith(OTHER, false);
  });
});
