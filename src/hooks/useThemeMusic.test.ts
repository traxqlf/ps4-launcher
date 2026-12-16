import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useThemeMusic, type UseThemeMusicOptions } from "./useThemeMusic";
import type { Game } from "../types";

const {
  invokeMock,
  notifyMock,
  pauseBgmMock,
  playThemeMusicMock,
  resumeBgmMock,
  stopThemeMusicMock,
} = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  notifyMock: vi.fn(),
  pauseBgmMock: vi.fn(),
  playThemeMusicMock: vi.fn(),
  resumeBgmMock: vi.fn(),
  stopThemeMusicMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  convertFileSrc: (path: string) => `asset://${path}`,
}));
vi.mock("../utils/ps4Audio", () => ({
  pauseBgm: pauseBgmMock,
  playThemeMusic: playThemeMusicMock,
  resumeBgm: resumeBgmMock,
  stopThemeMusic: stopThemeMusicMock,
}));
vi.mock("../utils/notificationStore", () => ({ notify: notifyMock }));

type InvokeHandler = (args: Record<string, unknown>) => unknown;

function installInvoke(handlers: Record<string, InvokeHandler>) {
  invokeMock.mockImplementation(
    (command: string, args?: Record<string, unknown>) => {
      if (
        command === "resume_theme_fetch" ||
        command === "cancel_theme_fetch"
      ) {
        return Promise.resolve(undefined);
      }
      const handler = handlers[command];
      if (!handler) {
        return Promise.reject(new Error(`commande inattendue : ${command}`));
      }
      try {
        return Promise.resolve(handler(args ?? {}));
      } catch (error) {
        return Promise.reject(error);
      }
    },
  );
}

function makeGame(overrides: Partial<Game> = {}): Game {
  return {
    id: "game",
    title: "Jeu",
    exe_path: "C:\\Games\\game.exe",
    steam_appid: null,
    cover_url: null,
    bg_url: null,
    last_played: null,
    playtime_seconds: 0,
    launch_options: "",
    ...overrides,
  };
}

function makeProps(
  overrides: Partial<UseThemeMusicOptions> = {},
): UseThemeMusicOptions {
  return {
    allGames: [],
    enginePaused: false,
    selectedGame: null,
    level: "ribbon",
    audioOpen: false,
    bgmMuted: false,
    launchingGame: null,
    launchingGameRef: { current: null },
    gameSessionActive: false,
    libraryOpen: false,
    isPermanent: () => false,
    onGamesUpdated: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((command: string) => {
    if (command === "resume_theme_fetch" || command === "cancel_theme_fetch") {
      return Promise.resolve(undefined);
    }
    return Promise.reject(new Error(`commande inattendue : ${command}`));
  });
  notifyMock.mockReset();
  pauseBgmMock.mockReset();
  playThemeMusicMock.mockReset();
  playThemeMusicMock.mockResolvedValue(true);
  resumeBgmMock.mockReset();
  stopThemeMusicMock.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("useThemeMusic", () => {
  it("compose la file de téléchargement et son handleThemeState", async () => {
    const alpha = makeGame({ id: "alpha", title: "Alpha" });
    const beta = makeGame({ id: "beta", title: "Beta" });
    const updated = [
      { ...alpha, themeAudioPath: "C:\\themes\\alpha.mp3" },
      beta,
    ];
    const fetchCalls: string[] = [];
    installInvoke({
      fetch_game_theme_auto: (args) => {
        fetchCalls.push(String(args.gameId));
        return "C:\\themes\\alpha.mp3";
      },
      set_game_theme_audio: () => updated,
    });
    const props = makeProps({
      allGames: [alpha, beta],
      enginePaused: true,
    });
    const { result, rerender } = renderHook(
      (current) => useThemeMusic(current),
      { initialProps: props },
    );

    expect(typeof result.current.handleThemeState).toBe("function");
    expect(typeof result.current.stopThemeAudio).toBe("function");
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("cancel_theme_fetch"),
    );
    act(() => result.current.handleThemeState("beta", "blocked"));
    rerender({ ...props, enginePaused: false });

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("resume_theme_fetch"),
    );
    await waitFor(() =>
      expect(props.onGamesUpdated).toHaveBeenCalledWith(updated),
    );
    expect(fetchCalls).toEqual(["alpha"]);
  });

  it("compose la lecture du thème et son arrêt", async () => {
    const game = makeGame({ themeAudioPath: "C:\\themes\\astro.mp3" });
    const props = makeProps({ selectedGame: game, level: "info" });
    const { result } = renderHook(() => useThemeMusic(props));

    await waitFor(() =>
      expect(playThemeMusicMock).toHaveBeenCalledWith(
        "asset://C:\\themes\\astro.mp3",
        "C:\\themes\\astro.mp3",
      ),
    );
    expect(pauseBgmMock).toHaveBeenCalledTimes(1);

    act(() => result.current.stopThemeAudio());
    expect(stopThemeMusicMock).toHaveBeenCalledWith(300);
    expect(resumeBgmMock).toHaveBeenCalledTimes(1);
  });

  it("coupe le thème quand le niveau quitte le tiroir à travers la composition", async () => {
    const game = makeGame({ themeAudioPath: "C:\\themes\\astro.mp3" });
    const props = makeProps({ selectedGame: game, level: "info" });
    const { rerender } = renderHook((current) => useThemeMusic(current), {
      initialProps: props,
    });

    await waitFor(() => expect(playThemeMusicMock).toHaveBeenCalledTimes(1));
    expect(pauseBgmMock).toHaveBeenCalledTimes(1);

    rerender({ ...props, level: "ribbon" });
    expect(stopThemeMusicMock).toHaveBeenCalledWith(300);
    expect(resumeBgmMock).toHaveBeenCalledTimes(1);
  });
});
