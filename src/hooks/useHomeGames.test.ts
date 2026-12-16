import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useHomeGames, type HomeGamesOptions } from "./useHomeGames";
import type { Game } from "../types";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));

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

const ALPHA = makeGame({ id: "alpha", title: "Alpha", pinned: true });
const BETA = makeGame({ id: "beta", title: "Beta" });

function makeProps(
  overrides: Partial<HomeGamesOptions> = {},
): HomeGamesOptions {
  return { games: [ALPHA, BETA], selectedIndex: 0, ...overrides };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.invoke.mockResolvedValue([]);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("useHomeGames", () => {
  it("borne l'index aux jeux réels et sélectionne le bon jeu", () => {
    const props = makeProps({ selectedIndex: 99 });
    const { result, rerender } = renderHook(() => useHomeGames(props));
    expect(result.current.activeIndex).toBe(1);
    expect(result.current.selected?.id).toBe("beta");

    props.selectedIndex = -5;
    rerender();
    expect(result.current.activeIndex).toBe(0);
    expect(result.current.selected?.id).toBe("alpha");

    props.games = [];
    rerender();
    expect(result.current.activeIndex).toBe(0);
    expect(result.current.selected).toBeNull();
  });

  it("fusionne les visuels rafraîchis en gardant l'épinglage de la liste App", () => {
    const { result } = renderHook(() => useHomeGames(makeProps()));

    act(() => {
      result.current.applyGamesList([
        {
          ...ALPHA,
          title: "Alpha remasterisé",
          playtime_seconds: 3600,
          pinned: false,
        },
      ]);
    });

    expect(result.current.displayGames[0]).toEqual({
      ...ALPHA,
      title: "Alpha remasterisé",
      playtime_seconds: 3600,
      pinned: true,
    });
    expect(result.current.displayGames[1]).toBe(BETA);
    expect(result.current.liveGames.alpha?.playtime_seconds).toBe(3600);
  });

  it("applique directement une liste fournie à la fermeture du jeu", () => {
    const { result } = renderHook(() => useHomeGames(makeProps()));
    const updated = {
      ...BETA,
      title: "Beta mis à jour",
      playtime_seconds: 90,
    };

    act(() => {
      result.current.handleGamesUpdated([ALPHA, updated]);
    });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(result.current.displayGames[1]).toEqual(updated);
  });

  it("applique une liste vide sans recharger via IPC", () => {
    const { result } = renderHook(() => useHomeGames(makeProps()));
    act(() => {
      result.current.applyGamesList([{ ...ALPHA, title: "Alpha live" }]);
    });
    expect(result.current.liveGames.alpha?.title).toBe("Alpha live");

    act(() => {
      result.current.handleGamesUpdated([]);
    });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(result.current.liveGames).toEqual({});
    expect(result.current.displayGames).toEqual([ALPHA, BETA]);
  });

  it("recharge get_games quand la liste de fermeture est absente", async () => {
    const reloaded = { ...ALPHA, title: "Alpha rechargé" };
    mocks.invoke.mockResolvedValueOnce([reloaded, BETA]);
    const { result } = renderHook(() => useHomeGames(makeProps()));

    await act(async () => {
      result.current.handleGamesUpdated(null);
      await flush();
    });
    expect(mocks.invoke).toHaveBeenCalledWith("get_games");
    expect(result.current.liveGames.alpha).toEqual(reloaded);
    expect(result.current.displayGames[0].title).toBe("Alpha rechargé");
  });

  it("journalise l'échec du rechargement de get_games", async () => {
    const failure = new Error("Rust indisponible");
    mocks.invoke.mockRejectedValueOnce(failure);
    const { result } = renderHook(() => useHomeGames(makeProps()));

    await act(async () => {
      result.current.handleGamesUpdated(null);
      await flush();
    });
    expect(console.error).toHaveBeenCalledWith(
      "Rafraîchissement des temps de jeu:",
      failure,
    );
    expect(result.current.liveGames).toEqual({});
  });

  it("retrouve un jeu dans les visuels live puis dans la liste affichée", () => {
    const { result } = renderHook(() => useHomeGames(makeProps()));
    expect(result.current.resolveGame("alpha")?.title).toBe("Alpha");
    expect(result.current.resolveGame("inconnu")).toBeNull();

    act(() => {
      result.current.applyGamesList([
        { ...ALPHA, title: "Alpha live" },
        BETA,
        { ...makeGame({ id: "solo", title: "Solo" }) },
      ]);
    });
    expect(result.current.resolveGame("alpha")?.title).toBe("Alpha live");
    expect(result.current.resolveGame("solo")?.title).toBe("Solo");
    expect(result.current.resolveGame("beta")?.title).toBe("Beta");
  });

  it("met à jour le temps de jeu de la session sans toucher aux autres jeux", () => {
    const { result } = renderHook(() => useHomeGames(makeProps()));
    act(() => {
      result.current.applyGamesList([ALPHA, BETA]);
      result.current.applySessionPlaytime({
        ...BETA,
        playtime_seconds: 120,
      });
    });
    expect(result.current.liveGames.alpha).toEqual(ALPHA);
    expect(result.current.liveGames.beta?.playtime_seconds).toBe(120);
    expect(result.current.displayGames[1].playtime_seconds).toBe(120);
  });
});
