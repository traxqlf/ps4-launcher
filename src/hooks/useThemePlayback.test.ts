import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  useThemePlayback,
  type ThemePlaybackOptions,
} from "./useThemePlayback";
import type { Game } from "../types";

const {
  pauseBgmMock,
  playThemeMusicMock,
  resumeBgmMock,
  stopThemeMusicMock,
} = vi.hoisted(() => ({
  pauseBgmMock: vi.fn(),
  playThemeMusicMock: vi.fn(),
  resumeBgmMock: vi.fn(),
  stopThemeMusicMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://${path}`,
}));
vi.mock("../utils/ps4Audio", () => ({
  pauseBgm: pauseBgmMock,
  playThemeMusic: playThemeMusicMock,
  resumeBgm: resumeBgmMock,
  stopThemeMusic: stopThemeMusicMock,
}));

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
  overrides: Partial<ThemePlaybackOptions> = {},
): ThemePlaybackOptions {
  return {
    selectedGame: null,
    level: "ribbon",
    audioOpen: false,
    bgmMuted: false,
    launchingGame: null,
    launchingGameRef: { current: null },
    gameSessionActive: false,
    libraryOpen: false,
    ...overrides,
  };
}

beforeEach(() => {
  pauseBgmMock.mockReset();
  playThemeMusicMock.mockReset();
  playThemeMusicMock.mockResolvedValue(true);
  resumeBgmMock.mockReset();
  stopThemeMusicMock.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("useThemePlayback", () => {
  it("joue le thème du tiroir puis rend la main à la musique du menu", async () => {
    const game = makeGame({ themeAudioPath: "C:\\themes\\astro.mp3" });
    const props = makeProps({ selectedGame: game, level: "info" });
    const { rerender } = renderHook((current) => useThemePlayback(current), {
      initialProps: props,
    });

    await waitFor(() =>
      expect(playThemeMusicMock).toHaveBeenCalledWith(
        "asset://C:\\themes\\astro.mp3",
        "C:\\themes\\astro.mp3",
      ),
    );
    expect(pauseBgmMock).toHaveBeenCalledTimes(1);

    rerender({ ...props, level: "ribbon" });

    expect(stopThemeMusicMock).toHaveBeenCalledWith(300);
    expect(resumeBgmMock).toHaveBeenCalledTimes(1);
  });

  it("joue le thème depuis le panneau audio et le coupe dans la bibliothèque", async () => {
    const game = makeGame({ themeAudioPath: "C:\\themes\\astro.mp3" });
    const props = makeProps({ selectedGame: game, audioOpen: true });
    const { rerender } = renderHook((current) => useThemePlayback(current), {
      initialProps: props,
    });

    await waitFor(() => expect(playThemeMusicMock).toHaveBeenCalledTimes(1));
    expect(pauseBgmMock).toHaveBeenCalledTimes(1);

    rerender({ ...props, audioOpen: false });
    expect(stopThemeMusicMock).toHaveBeenCalledWith(300);

    rerender({ ...props, audioOpen: true, libraryOpen: true });
    expect(playThemeMusicMock).toHaveBeenCalledTimes(1);
  });

  it("ne lance aucun thème quand la musique est muette ou la session active", () => {
    const game = makeGame({ themeAudioPath: "C:\\themes\\astro.mp3" });
    const props = makeProps({
      selectedGame: game,
      level: "info",
      bgmMuted: true,
    });
    const { rerender } = renderHook((current) => useThemePlayback(current), {
      initialProps: props,
    });
    expect(playThemeMusicMock).not.toHaveBeenCalled();

    rerender({ ...props, bgmMuted: false, gameSessionActive: true });
    expect(playThemeMusicMock).not.toHaveBeenCalled();

    const ref = { current: game };
    rerender({
      ...props,
      bgmMuted: false,
      gameSessionActive: false,
      launchingGame: game,
      launchingGameRef: ref,
    });
    expect(playThemeMusicMock).not.toHaveBeenCalled();
    expect(pauseBgmMock).not.toHaveBeenCalled();
  });

  it("relance la musique du menu si le thème ne démarre pas", async () => {
    playThemeMusicMock.mockResolvedValue(false);
    const game = makeGame({ themeAudioPath: "C:\\themes\\astro.mp3" });
    const props = makeProps({ selectedGame: game, level: "info" });

    renderHook(() => useThemePlayback(props));

    await waitFor(() => expect(resumeBgmMock).toHaveBeenCalledTimes(1));
    expect(pauseBgmMock).toHaveBeenCalledTimes(1);
  });

  it("ne relance pas la musique du menu pendant un lancement", async () => {
    const game = makeGame({ themeAudioPath: "C:\\themes\\astro.mp3" });
    const launchingGameRef = { current: null as Game | null };
    const props = makeProps({
      selectedGame: game,
      level: "info",
      launchingGameRef,
    });
    const { result } = renderHook(() => useThemePlayback(props));

    await waitFor(() => expect(playThemeMusicMock).toHaveBeenCalled());
    launchingGameRef.current = game;
    act(() => result.current.stopThemeAudio());

    expect(stopThemeMusicMock).toHaveBeenCalledWith(300);
    expect(resumeBgmMock).not.toHaveBeenCalled();
  });

  it("signale une lecture impossible sans relancer la musique du menu", async () => {
    playThemeMusicMock.mockRejectedValueOnce(new Error("audio refusé"));
    const game = makeGame({ themeAudioPath: "C:\\themes\\astro.mp3" });
    const props = makeProps({ selectedGame: game, level: "info" });
    const { result } = renderHook(() => useThemePlayback(props));

    await waitFor(() =>
      expect(console.warn).toHaveBeenCalledWith(
        "[thème] lecture impossible:",
        expect.any(Error),
      ),
    );
    expect(resumeBgmMock).not.toHaveBeenCalled();
    expect(stopThemeMusicMock).not.toHaveBeenCalled();

    act(() => result.current.stopThemeAudio());
    expect(stopThemeMusicMock).toHaveBeenCalledWith(300);
    expect(resumeBgmMock).toHaveBeenCalledTimes(1);
  });

  it("ne redémarre pas le même thème quand le panneau audio prend le relais", async () => {
    const game = makeGame({ themeAudioPath: "C:\\themes\\astro.mp3" });
    const props = makeProps({ selectedGame: game, level: "info" });
    const { rerender } = renderHook((current) => useThemePlayback(current), {
      initialProps: props,
    });

    await waitFor(() => expect(playThemeMusicMock).toHaveBeenCalledTimes(1));
    rerender({ ...props, level: "ribbon", audioOpen: true });

    expect(playThemeMusicMock).toHaveBeenCalledTimes(1);
    expect(pauseBgmMock).toHaveBeenCalledTimes(1);
    expect(stopThemeMusicMock).not.toHaveBeenCalled();
  });

  it("n'arrête rien si aucun thème n'est actif", () => {
    const { result } = renderHook(() => useThemePlayback(makeProps()));

    act(() => result.current.stopThemeAudio());
    expect(stopThemeMusicMock).not.toHaveBeenCalled();
    expect(resumeBgmMock).not.toHaveBeenCalled();
  });
});
