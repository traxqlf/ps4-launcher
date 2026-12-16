import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useLaunchMirrors } from "./useLaunchMirrors";
import type { Game } from "../types";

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

const GAME = makeGame({ id: "game", title: "Jeu" });
const OTHER = makeGame({ id: "other", title: "Autre jeu" });

describe("useLaunchMirrors", () => {
  it("démarre sans lancement, session ni session de contrôle", () => {
    const { result } = renderHook(() => useLaunchMirrors());
    expect(result.current.launchingGame).toBeNull();
    expect(result.current.gameSessionActive).toBe(false);
    expect(result.current.launchingGameRef.current).toBeNull();
    expect(result.current.gameSessionActiveRef.current).toBe(false);
    expect(result.current.launchSessionRef.current).toBeNull();
  });

  it("met à jour les refs et les états au démarrage d'un lancement", () => {
    const { result } = renderHook(() => useLaunchMirrors());
    const launchingRef = result.current.launchingGameRef;
    const sessionRef = result.current.gameSessionActiveRef;

    act(() => {
      result.current.handleLaunchState(GAME, true);
      expect(launchingRef.current).toBe(GAME);
      expect(sessionRef.current).toBe(true);
    });
    expect(result.current.launchingGame).toBe(GAME);
    expect(result.current.gameSessionActive).toBe(true);
    expect(result.current.launchingGameRef).toBe(launchingRef);
    expect(result.current.gameSessionActiveRef).toBe(sessionRef);
  });

  it("garde la session active quand le splash se ferme", () => {
    const { result } = renderHook(() => useLaunchMirrors());
    act(() => result.current.handleLaunchState(GAME, true));
    act(() => result.current.handleLaunchState(null, true));

    expect(result.current.launchingGame).toBeNull();
    expect(result.current.launchingGameRef.current).toBeNull();
    expect(result.current.gameSessionActive).toBe(true);
    expect(result.current.gameSessionActiveRef.current).toBe(true);
  });

  it("efface le lancement et la session à la fin réelle du jeu", () => {
    const { result } = renderHook(() => useLaunchMirrors());
    act(() => {
      result.current.handleLaunchState(GAME, true);
      result.current.handleLaunchState(OTHER, true);
    });
    expect(result.current.launchingGame).toBe(OTHER);
    expect(result.current.launchingGameRef.current).toBe(OTHER);

    act(() => result.current.handleLaunchState(null, false));
    expect(result.current.launchingGame).toBeNull();
    expect(result.current.gameSessionActive).toBe(false);
    expect(result.current.launchingGameRef.current).toBeNull();
    expect(result.current.gameSessionActiveRef.current).toBe(false);
  });

  it("conserve la session de contrôle entre les rendus", () => {
    const { result } = renderHook(() => useLaunchMirrors());
    const launchRef = result.current.launchSessionRef;
    const handle = {
      launchSelected: vi.fn(),
      launchFromLibrary: vi.fn(),
      cancelSplash: vi.fn(),
    };
    launchRef.current = handle;

    act(() => result.current.handleLaunchState(GAME, true));
    expect(result.current.launchSessionRef).toBe(launchRef);
    expect(result.current.launchSessionRef.current).toBe(handle);
  });
});
