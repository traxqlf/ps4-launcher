import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useThemeQueue, type ThemeQueueOptions } from "./useThemeQueue";
import type { Game } from "../types";

const { invokeMock, notifyMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  notifyMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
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
  overrides: Partial<ThemeQueueOptions> = {},
): ThemeQueueOptions {
  return {
    allGames: [],
    enginePaused: false,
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
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("useThemeQueue", () => {
  it("met en file les jeux sans thème et applique la liste renvoyée par Rust", async () => {
    const alpha = makeGame({ id: "alpha", title: "Alpha" });
    const beta = makeGame({
      id: "beta",
      title: "Beta",
      themeAudioPath: "C:\\themes\\beta.mp3",
    });
    const library = makeGame({ id: "library", title: "Bibliothèque" });
    const updated = [{ ...alpha, themeAudioPath: "C:\\themes\\alpha.mp3" }, beta];
    const fetchCalls: string[] = [];
    installInvoke({
      fetch_game_theme_auto: (args) => {
        fetchCalls.push(String(args.gameId));
        return "C:\\themes\\alpha.mp3";
      },
      set_game_theme_audio: (args) => {
        expect(args).toEqual({
          gameId: "alpha",
          themeAudioPath: "C:\\themes\\alpha.mp3",
        });
        return updated;
      },
    });
    const props = makeProps({
      allGames: [alpha, beta, library],
      isPermanent: (game) => game.id === "library",
    });

    renderHook(() => useThemeQueue(props));

    await waitFor(() =>
      expect(props.onGamesUpdated).toHaveBeenCalledWith(updated),
    );
    expect(fetchCalls).toEqual(["alpha"]);
  });

  it("remet un téléchargement annulé en tête et le reprend à la reprise", async () => {
    const alpha = makeGame({ id: "alpha", title: "Alpha" });
    const beta = makeGame({ id: "beta", title: "Beta" });
    const fetchCalls: string[] = [];
    let rejectFirst: ((reason: Error) => void) | null = null;
    installInvoke({
      fetch_game_theme_auto: (args) => {
        const id = String(args.gameId);
        fetchCalls.push(id);
        if (id === "alpha" && fetchCalls.length === 1) {
          return new Promise<string>((_, reject) => {
            rejectFirst = reject;
          });
        }
        return `C:\\themes\\${id}.mp3`;
      },
      set_game_theme_audio: (args) => {
        const id = String(args.gameId);
        if (id === "alpha") {
          return [{ ...alpha, themeAudioPath: "C:\\themes\\alpha.mp3" }, beta];
        }
        return [
          { ...alpha, themeAudioPath: "C:\\themes\\alpha.mp3" },
          { ...beta, themeAudioPath: "C:\\themes\\beta.mp3" },
        ];
      },
    });
    const props = makeProps({ allGames: [alpha, beta] });
    const { rerender } = renderHook((current) => useThemeQueue(current), {
      initialProps: props,
    });

    await waitFor(() => expect(fetchCalls).toEqual(["alpha"]));
    expect(rejectFirst).not.toBeNull();

    rerender({ ...props, enginePaused: true });
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("cancel_theme_fetch"),
    );
    await act(async () => {
      rejectFirst?.(new Error("téléchargement annulé"));
    });
    expect(props.onGamesUpdated).not.toHaveBeenCalled();

    rerender(props);

    await waitFor(() => expect(fetchCalls).toEqual(["alpha", "alpha", "beta"]));
    await waitFor(() =>
      expect(props.onGamesUpdated).toHaveBeenCalledTimes(2),
    );
  });

  it("vide la file et n'alerte qu'une fois quand yt-dlp est obsolète", async () => {
    const alpha = makeGame({ id: "alpha", title: "Alpha" });
    const beta = makeGame({ id: "beta", title: "Beta" });
    installInvoke({
      fetch_game_theme_auto: () => {
        throw new Error("yt-dlp obsolète");
      },
    });
    const props = makeProps({ allGames: [alpha, beta] });

    renderHook(() => useThemeQueue(props));

    await waitFor(() => expect(notifyMock).toHaveBeenCalledTimes(1));
    expect(notifyMock).toHaveBeenCalledWith({
      icon: "info",
      title: "Musiques de thème indisponibles",
      subtitle: "Mettez PulsePS4 à jour (yt-dlp périmé)",
    });
    const fetches = invokeMock.mock.calls.filter(
      ([command]) => command === "fetch_game_theme_auto",
    );
    expect(fetches).toHaveLength(1);
    expect(props.onGamesUpdated).not.toHaveBeenCalled();
  });

  it("marque un jeu en échec et continue avec le suivant", async () => {
    const alpha = makeGame({ id: "alpha", title: "Alpha" });
    const beta = makeGame({ id: "beta", title: "Beta" });
    const fetchCalls: string[] = [];
    const updated = [{ ...beta, themeAudioPath: "C:\\themes\\beta.mp3" }];
    installInvoke({
      fetch_game_theme_auto: (args) => {
        const id = String(args.gameId);
        fetchCalls.push(id);
        if (id === "alpha") throw new Error("réseau indisponible");
        return "C:\\themes\\beta.mp3";
      },
      set_game_theme_audio: () => updated,
    });
    const props = makeProps({ allGames: [alpha, beta] });

    renderHook(() => useThemeQueue(props));

    await waitFor(() =>
      expect(props.onGamesUpdated).toHaveBeenCalledWith(updated),
    );
    expect(fetchCalls).toEqual(["alpha", "beta"]);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("suspend la file pendant une session de jeu et la reprend au retour", async () => {
    const alpha = makeGame({ id: "alpha", title: "Alpha" });
    const fetchCalls: string[] = [];
    installInvoke({
      fetch_game_theme_auto: (args) => {
        fetchCalls.push(String(args.gameId));
        return "C:\\themes\\alpha.mp3";
      },
      set_game_theme_audio: () => [
        { ...alpha, themeAudioPath: "C:\\themes\\alpha.mp3" },
      ],
    });
    const props = makeProps({ allGames: [alpha], enginePaused: true });
    const { rerender } = renderHook((current) => useThemeQueue(current), {
      initialProps: props,
    });

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("cancel_theme_fetch"),
    );
    expect(fetchCalls).toEqual([]);

    rerender({ ...props, enginePaused: false });

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("resume_theme_fetch"),
    );
    await waitFor(() => expect(fetchCalls).toEqual(["alpha"]));
  });

  it("retire de la file les thèmes gérés par la modale ou déjà bloqués", async () => {
    const alpha = makeGame({ id: "alpha", title: "Alpha" });
    const beta = makeGame({ id: "beta", title: "Beta" });
    const gamma = makeGame({ id: "gamma", title: "Gamma" });
    const fetchCalls: string[] = [];
    installInvoke({
      fetch_game_theme_auto: (args) => {
        fetchCalls.push(String(args.gameId));
        return `C:\\themes\\${args.gameId}.mp3`;
      },
      set_game_theme_audio: () => [
        { ...gamma, themeAudioPath: "C:\\themes\\gamma.mp3" },
      ],
    });
    const props = makeProps({
      allGames: [alpha, beta, gamma],
      enginePaused: true,
    });
    const { result, rerender } = renderHook(
      (current) => useThemeQueue(current),
      { initialProps: props },
    );

    act(() => result.current.handleThemeState("beta", "search-start"));
    act(() => result.current.handleThemeState("beta", "search-validated"));
    act(() => result.current.handleThemeState("gamma", "blocked"));
    rerender({ ...props, enginePaused: false });

    // beta est validé et gamma bloqué : seul alpha est téléchargé.
    await waitFor(() => expect(fetchCalls).toEqual(["alpha"]));
    await waitFor(() =>
      expect(props.onGamesUpdated).toHaveBeenCalledTimes(1),
    );

    // Un nouveau rendu de la collection ne remet ni beta ni gamma en file.
    const refreshed = [alpha, beta, gamma].map((game) => ({ ...game }));
    rerender({ ...props, enginePaused: false, allGames: refreshed });
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchCalls).toEqual(["alpha"]);
  });

  it("remet un jeu en file après un search-start qui efface son échec", async () => {
    const alpha = makeGame({ id: "alpha", title: "Alpha" });
    const beta = makeGame({ id: "beta", title: "Beta" });
    const fetchCalls: string[] = [];
    installInvoke({
      fetch_game_theme_auto: (args) => {
        fetchCalls.push(String(args.gameId));
        return `C:\\themes\\${args.gameId}.mp3`;
      },
      set_game_theme_audio: () => [
        { ...alpha, themeAudioPath: "C:\\themes\\alpha.mp3" },
        { ...beta, themeAudioPath: "C:\\themes\\beta.mp3" },
      ],
    });
    const props = makeProps({ allGames: [alpha, beta], enginePaused: true });
    const { result, rerender } = renderHook(
      (current) => useThemeQueue(current),
      { initialProps: props },
    );

    act(() => result.current.handleThemeState("beta", "blocked"));
    act(() => result.current.handleThemeState("beta", "search-start"));
    const refreshed = [alpha, beta].map((game) => ({ ...game }));
    rerender({ ...props, allGames: refreshed });
    rerender({ ...props, allGames: refreshed, enginePaused: false });

    await waitFor(() => expect(fetchCalls).toEqual(["alpha", "beta"]));
    await waitFor(() =>
      expect(props.onGamesUpdated).toHaveBeenCalledTimes(2),
    );
  });

  it("retire un thème supprimé avec delete-start jusqu'au prochain rendu de la collection", async () => {
    const alpha = makeGame({ id: "alpha", title: "Alpha" });
    const beta = makeGame({ id: "beta", title: "Beta" });
    const fetchCalls: string[] = [];
    installInvoke({
      fetch_game_theme_auto: (args) => {
        fetchCalls.push(String(args.gameId));
        return `C:\\themes\\${args.gameId}.mp3`;
      },
      set_game_theme_audio: () => [
        { ...alpha, themeAudioPath: "C:\\themes\\alpha.mp3" },
      ],
    });
    const props = makeProps({ allGames: [alpha, beta], enginePaused: true });
    const { result, rerender } = renderHook(
      (current) => useThemeQueue(current),
      { initialProps: props },
    );

    act(() => result.current.handleThemeState("beta", "delete-start"));
    rerender({ ...props, enginePaused: false });

    await waitFor(() =>
      expect(props.onGamesUpdated).toHaveBeenCalledTimes(1),
    );
    expect(fetchCalls).toEqual(["alpha"]);

    // delete-start n'a pas marqué beta en échec : un nouveau rendu de la
    // collection le remet en file.
    const refreshed = [alpha, beta].map((game) => ({ ...game }));
    rerender({ ...props, enginePaused: false, allGames: refreshed });
    await waitFor(() => expect(fetchCalls).toEqual(["alpha", "beta"]));
  });
});
