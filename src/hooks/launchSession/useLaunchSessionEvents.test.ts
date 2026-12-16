import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useLaunchSessionEvents,
  type LaunchSessionEventsOptions,
} from "./useLaunchSessionEvents";
import type { Game } from "../../types";

const mocks = vi.hoisted(() => {
  const listeners = new Map<
    string,
    (event: { payload: unknown }) => void
  >();
  const unlisteners: Array<ReturnType<typeof vi.fn>> = [];
  const makeListen = (
    name: string,
    handler: (event: { payload: unknown }) => void,
  ): Promise<() => void> => {
    listeners.set(name, handler);
    const stop = vi.fn();
    unlisteners.push(stop);
    return Promise.resolve(stop);
  };
  const listenMock = vi.fn(makeListen);
  return { listeners, unlisteners, listenMock, makeListen };
});

vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listenMock }));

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

function makeCallbacks(
  overrides: Partial<LaunchSessionEventsOptions> = {},
): LaunchSessionEventsOptions {
  return {
    onGamesUpdated: vi.fn(),
    onSessionEnded: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  mocks.listeners.clear();
  mocks.unlisteners.length = 0;
  mocks.listenMock.mockReset().mockImplementation(mocks.makeListen);
});

describe("useLaunchSessionEvents", () => {
  it("utilise les callbacks les plus récents sans réabonner les écouteurs", () => {
    const firstGames = vi.fn();
    const firstEnded = vi.fn();
    const props = makeCallbacks({
      onGamesUpdated: firstGames,
      onSessionEnded: firstEnded,
    });
    const { rerender } = renderHook(() => useLaunchSessionEvents(props));

    const nextGames = vi.fn();
    const nextEnded = vi.fn();
    props.onGamesUpdated = nextGames;
    props.onSessionEnded = nextEnded;
    rerender();
    expect(mocks.listenMock).toHaveBeenCalledTimes(2);

    mocks.listeners.get("games-updated")!({ payload: [] });
    expect(firstGames).not.toHaveBeenCalled();
    expect(nextGames).toHaveBeenCalledWith([]);

    const payload = { gameId: GAME.id, durationSeconds: 12 };
    mocks.listeners.get("game-session-ended")!({ payload });
    expect(firstEnded).not.toHaveBeenCalled();
    expect(nextEnded).toHaveBeenCalledWith(payload);
  });

  it("ignore les événements après démontage et ferme un abonnement résolu trop tard", async () => {
    const pending: Array<() => void> = [];
    mocks.listenMock.mockImplementation((name, handler) => {
      mocks.listeners.set(name, handler);
      const stop = vi.fn();
      mocks.unlisteners.push(stop);
      return new Promise<() => void>((resolve) => {
        pending.push(() => resolve(stop));
      });
    });
    const props = makeCallbacks();
    const { unmount } = renderHook(() => useLaunchSessionEvents(props));
    const updated = mocks.listeners.get("games-updated")!;
    const ended = mocks.listeners.get("game-session-ended")!;

    unmount();
    updated({ payload: [GAME] });
    ended({ payload: { gameId: GAME.id, durationSeconds: 2 } });
    expect(props.onGamesUpdated).not.toHaveBeenCalled();
    expect(props.onSessionEnded).not.toHaveBeenCalled();

    expect(pending).toHaveLength(2);
    for (const resolve of pending) resolve();
    await act(async () => {
      await Promise.resolve();
    });
    for (const stop of mocks.unlisteners) {
      expect(stop).toHaveBeenCalledTimes(1);
    }
  });

  it.each(["games-updated", "game-session-ended"])(
    "journalise l'échec de %s sans bloquer l'autre écouteur",
    async (failing) => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      mocks.listenMock.mockImplementation((name, handler) => {
        if (name === failing) return Promise.reject(new Error(name));
        return mocks.makeListen(name, handler);
      });
      const props = makeCallbacks();
      const { unmount } = renderHook(() => useLaunchSessionEvents(props));

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(consoleSpy).toHaveBeenCalledWith(
        `Écoute ${failing}:`,
        expect.any(Error),
      );
      if (failing === "games-updated") {
        mocks.listeners.get("game-session-ended")!({
          payload: { gameId: GAME.id, durationSeconds: 1 },
        });
        expect(props.onSessionEnded).toHaveBeenCalledTimes(1);
        expect(props.onGamesUpdated).not.toHaveBeenCalled();
      } else {
        mocks.listeners.get("games-updated")!({ payload: [GAME] });
        expect(props.onGamesUpdated).toHaveBeenCalledWith([GAME]);
        expect(props.onSessionEnded).not.toHaveBeenCalled();
      }
      unmount();
    },
  );
});
