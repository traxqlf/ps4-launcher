import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useHomeActions, type HomeActionsOptions } from "./useHomeActions";
import type { Game } from "../types";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  close: vi.fn(),
  isBgmMuted: vi.fn(() => false),
  toggleMuteBgm: vi.fn(() => true),
  playConfirm: vi.fn(),
  playDialogYes: vi.fn(),
  playEnterMenu: vi.fn(),
  playError: vi.fn(),
  playNav: vi.fn(),
  playNotification: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ close: mocks.close }),
}));
vi.mock("../utils/ps4Audio", () => ({
  isBgmMuted: mocks.isBgmMuted,
  toggleMuteBgm: mocks.toggleMuteBgm,
  playConfirm: mocks.playConfirm,
  playDialogYes: mocks.playDialogYes,
  playEnterMenu: mocks.playEnterMenu,
  playError: mocks.playError,
  playNav: mocks.playNav,
  playNotification: mocks.playNotification,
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

const GAME = makeGame({ id: "game", title: "Jeu" });
const OTHER = makeGame({ id: "other", title: "Autre jeu" });
const STORE = makeGame({ id: "playstation_store", title: "PlayStation Store" });

function makeProps(
  overrides: Partial<HomeActionsOptions> = {},
): HomeActionsOptions {
  return {
    selected: GAME,
    busy: false,
    onAdd: vi.fn(),
    onTogglePin: vi.fn(),
    onGamesRefreshed: vi.fn(),
    onReportInvalidated: vi.fn(),
    setLocalError: vi.fn(),
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isBgmMuted.mockReturnValue(false);
  mocks.toggleMuteBgm.mockReturnValue(true);
  mocks.invoke.mockResolvedValue(undefined);
  mocks.close.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useHomeActions", () => {
  describe("alimentation", () => {
    it("ferme l'application une seule fois après le jingle de 120 ms", async () => {
      vi.useFakeTimers();
      const props = makeProps();
      const { result } = renderHook(() => useHomeActions(props));

      const first = result.current.quitApplication();
      const second = result.current.quitApplication();
      expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
      expect(mocks.invoke).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(119);
      expect(mocks.invoke).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await Promise.all([first, second]);
      expect(mocks.invoke).toHaveBeenCalledTimes(1);
      expect(mocks.invoke).toHaveBeenCalledWith("quit_app");
    });

    it("replie sur la fermeture de la fenêtre si quit_app échoue", async () => {
      vi.useFakeTimers();
      const failure = new Error("quit_app indisponible");
      mocks.invoke.mockRejectedValueOnce(failure);
      const props = makeProps();
      const { result } = renderHook(() => useHomeActions(props));

      const pending = result.current.quitApplication();
      await vi.advanceTimersByTimeAsync(120);
      await pending;
      expect(console.error).toHaveBeenCalledWith(
        "Fermeture via quit_app impossible :",
        failure,
      );
      expect(mocks.close).toHaveBeenCalledTimes(1);
    });

    it("libère le verrou si la fermeture de fenêtre échoue aussi", async () => {
      vi.useFakeTimers();
      mocks.invoke.mockRejectedValueOnce(new Error("quit_app"));
      const closeFailure = new Error("fenêtre bloquée");
      mocks.close.mockRejectedValueOnce(closeFailure);
      const props = makeProps();
      const { result } = renderHook(() => useHomeActions(props));

      const pending = result.current.quitApplication();
      await vi.advanceTimersByTimeAsync(120);
      await pending;
      expect(console.error).toHaveBeenCalledWith(
        "Fermeture de la fenêtre impossible :",
        closeFailure,
      );

      const retry = result.current.quitApplication();
      await vi.advanceTimersByTimeAsync(120);
      await retry;
      expect(mocks.invoke).toHaveBeenCalledTimes(2);
      expect(mocks.playDialogYes).toHaveBeenCalledTimes(2);
    });
  });

  describe("ajout, épinglage, musique et jaquettes", () => {
    it("ajoute un jeu et épingle le jeu sélectionné", () => {
      const props = makeProps();
      const { result, rerender } = renderHook(() => useHomeActions(props));

      act(() => result.current.addGame());
      expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
      expect(props.onAdd).toHaveBeenCalledTimes(1);

      act(() => result.current.togglePin());
      expect(mocks.playConfirm).toHaveBeenCalledTimes(1);
      expect(props.onTogglePin).toHaveBeenCalledWith(GAME.id);

      vi.clearAllMocks();
      props.busy = true;
      rerender();
      act(() => result.current.togglePin());
      props.busy = false;
      props.selected = STORE;
      rerender();
      act(() => result.current.togglePin());
      expect(props.onTogglePin).not.toHaveBeenCalled();
    });

    it("démarre muet et réactive la musique avant le son de navigation", () => {
      mocks.isBgmMuted.mockReturnValueOnce(true);
      mocks.toggleMuteBgm.mockReturnValueOnce(false);
      const props = makeProps();
      const { result } = renderHook(() => useHomeActions(props));

      expect(result.current.bgmMuted).toBe(true);
      act(() => result.current.toggleBgm());
      expect(result.current.bgmMuted).toBe(false);
      expect(mocks.toggleMuteBgm).toHaveBeenCalledTimes(1);
      expect(mocks.playNav).toHaveBeenCalledTimes(1);
      expect(mocks.toggleMuteBgm.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.playNav.mock.invocationCallOrder[0],
      );
    });

    it("coupe puis réactive la musique avec le bon ordre sonore", () => {
      const props = makeProps();
      const { result } = renderHook(() => useHomeActions(props));

      expect(result.current.bgmMuted).toBe(false);
      act(() => result.current.toggleBgm());
      expect(result.current.bgmMuted).toBe(true);
      expect(mocks.playNav).toHaveBeenCalledTimes(1);
      expect(mocks.toggleMuteBgm).toHaveBeenCalledTimes(1);
      expect(mocks.playNav.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.toggleMuteBgm.mock.invocationCallOrder[0],
      );

      vi.clearAllMocks();
      mocks.toggleMuteBgm.mockReturnValueOnce(false);
      act(() => result.current.toggleBgm());
      expect(result.current.bgmMuted).toBe(false);
      expect(mocks.toggleMuteBgm).toHaveBeenCalledTimes(1);
      expect(mocks.playNav).toHaveBeenCalledTimes(1);
      expect(mocks.toggleMuteBgm.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.playNav.mock.invocationCallOrder[0],
      );
    });

    it("rafraîchit les jaquettes, ignore les doubles appels et invalide les trophées", async () => {
      const list = [GAME, OTHER];
      const pending = deferred<Game[]>();
      mocks.invoke.mockReturnValueOnce(pending.promise);
      const props = makeProps({ selected: GAME });
      const { result } = renderHook(() => useHomeActions(props));

      let request!: Promise<void>;
      act(() => {
        request = result.current.refreshArtwork();
        void result.current.refreshArtwork();
      });
      expect(result.current.refreshingArtwork).toBe(true);
      expect(mocks.invoke).toHaveBeenCalledTimes(1);
      expect(mocks.invoke).toHaveBeenCalledWith("fetch_game_artwork", {
        gameId: GAME.id,
      });

      await act(async () => {
        pending.resolve(list);
        await request;
      });
      expect(result.current.refreshingArtwork).toBe(false);
      expect(props.onGamesRefreshed).toHaveBeenCalledWith(list);
      expect(mocks.playNotification).toHaveBeenCalledTimes(1);
      expect(props.onReportInvalidated).toHaveBeenCalledWith(GAME.id);
      expect(mocks.playError).not.toHaveBeenCalled();
    });

    it("signale l'échec du rafraîchissement et garde les rapports", async () => {
      const failure = new Error("hors ligne");
      mocks.invoke.mockRejectedValueOnce(failure);
      const props = makeProps({ selected: GAME });
      const { result } = renderHook(() => useHomeActions(props));

      await act(async () => {
        await result.current.refreshArtwork();
      });
      expect(result.current.refreshingArtwork).toBe(false);
      expect(mocks.playError).toHaveBeenCalledTimes(1);
      expect(props.setLocalError).toHaveBeenCalledWith(String(failure));
      expect(props.onReportInvalidated).not.toHaveBeenCalled();
      expect(props.onGamesRefreshed).not.toHaveBeenCalled();
    });

    it("refuse le rafraîchissement sans jeu réel", async () => {
      const props = makeProps({ selected: STORE });
      const { result } = renderHook(() => useHomeActions(props));
      await act(async () => {
        await result.current.refreshArtwork();
      });
      expect(mocks.invoke).not.toHaveBeenCalled();
      expect(result.current.refreshingArtwork).toBe(false);
    });
  });
});
