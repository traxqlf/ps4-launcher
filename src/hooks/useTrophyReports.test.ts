import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useTrophyReports,
  type TrophyReportsOptions,
} from "./useTrophyReports";
import type { TrophyReport } from "../components/trophyHelpers";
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
    steam_appid: "12345",
    cover_url: null,
    bg_url: null,
    last_played: null,
    playtime_seconds: 0,
    launch_options: "",
    ...overrides,
  };
}

const GAME = makeGame({ id: "game" });
const OTHER = makeGame({ id: "other", title: "Autre jeu", steam_appid: "67890" });
const NO_STEAM = makeGame({ id: "local", title: "Jeu local", steam_appid: null });

function makeReport(appid: string): TrophyReport {
  return {
    appid,
    progress: 50,
    unlocked: 1,
    total: 2,
    counts: { bronze: 1, silver: 0, gold: 0, platinum: 0 },
    trophies: [],
    offline: false,
  };
}

function makeProps(
  overrides: Partial<TrophyReportsOptions> = {},
): TrophyReportsOptions {
  return {
    level: "ribbon",
    selected: GAME,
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

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.invoke.mockResolvedValue(null);
});

describe("useTrophyReports", () => {
  it("démarre sans rapport", () => {
    const { result } = renderHook(() => useTrophyReports(makeProps()));
    expect(result.current.selectedReport).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("charge les trophées seulement dans le tiroir d'un jeu Steam", async () => {
    const report = makeReport("12345");
    mocks.invoke.mockResolvedValueOnce(report);
    const props = makeProps({ selected: NO_STEAM });
    const { result, rerender } = renderHook(() => useTrophyReports(props));
    expect(mocks.invoke).not.toHaveBeenCalled();

    // Tiroir ouvert mais jeu sans Steam : aucun appel IPC.
    props.level = "info";
    rerender();
    expect(mocks.invoke).not.toHaveBeenCalled();

    props.selected = GAME;
    await act(async () => {
      rerender();
      await flush();
    });
    expect(mocks.invoke).toHaveBeenCalledWith("get_game_trophies", {
      steamAppid: "12345",
    });
    expect(result.current.selectedReport).toBe(report);
  });

  it("ignore un rapport nul et garde le cache sans relancer l'IPC", async () => {
    const report = makeReport(GAME.id);
    mocks.invoke.mockResolvedValueOnce(null);
    const props = makeProps({ level: "info" });
    const { result, rerender } = renderHook(() => useTrophyReports(props));

    await act(async () => {
      await flush();
    });
    expect(result.current.selectedReport).toBeNull();

    mocks.invoke.mockResolvedValueOnce(report);
    props.level = "ribbon";
    rerender();
    props.level = "info";
    await act(async () => {
      rerender();
      await flush();
    });
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(result.current.selectedReport).toBe(report);

    const otherReport = makeReport("67890");
    act(() => {
      result.current.handleTrophyReport({
        gameId: OTHER.id,
        report: otherReport,
      });
    });
    props.selected = OTHER;
    props.level = "ribbon";
    rerender();
    props.level = "info";
    rerender();
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(result.current.selectedReport).toBe(otherReport);
  });

  it("signale l'échec du chargement sans créer de rapport", async () => {
    const failure = new Error("Steam hors ligne");
    mocks.invoke.mockRejectedValueOnce(failure);
    const props = makeProps({ level: "info" });
    const { result } = renderHook(() => useTrophyReports(props));
    await act(async () => {
      await flush();
    });
    expect(props.setLocalError).toHaveBeenCalledWith(
      `Trophées indisponibles: ${String(failure)}`,
    );
    expect(result.current.selectedReport).toBeNull();
  });

  it("ignore une réponse ou une erreur arrivée après annulation", async () => {
    const pending = deferred<TrophyReport>();
    mocks.invoke.mockReturnValueOnce(pending.promise);
    const props = makeProps({ level: "info" });
    const { result, rerender, unmount } = renderHook(() =>
      useTrophyReports(props),
    );

    props.level = "ribbon";
    rerender();
    await act(async () => {
      pending.resolve(makeReport("12345"));
      await flush();
    });
    expect(result.current.selectedReport).toBeNull();

    const failing = deferred<TrophyReport>();
    mocks.invoke.mockReturnValueOnce(failing.promise);
    props.level = "info";
    rerender();
    unmount();
    await act(async () => {
      failing.reject(new Error("tardif"));
      await flush();
    });
    expect(props.setLocalError).not.toHaveBeenCalled();
  });

  it("stocke les rapports du bus et recharge le jeu invalidé à la réouverture", async () => {
    const gameReport = makeReport("12345");
    const otherReport = makeReport("67890");
    const props = makeProps({ selected: GAME });
    const { result, rerender } = renderHook(() => useTrophyReports(props));

    act(() => {
      result.current.handleTrophyReport({ gameId: GAME.id, report: gameReport });
      result.current.handleTrophyReport({
        gameId: OTHER.id,
        report: otherReport,
      });
    });
    expect(result.current.selectedReport).toBe(gameReport);

    props.selected = OTHER;
    rerender();
    expect(result.current.selectedReport).toBe(otherReport);

    act(() => {
      result.current.invalidateReport(GAME.id);
    });
    expect(result.current.selectedReport).toBe(otherReport);

    props.selected = GAME;
    rerender();
    expect(result.current.selectedReport).toBeNull();

    const reloaded = makeReport("12345");
    mocks.invoke.mockResolvedValueOnce(reloaded);
    props.level = "info";
    await act(async () => {
      rerender();
      await flush();
    });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith("get_game_trophies", {
      steamAppid: "12345",
    });
    expect(result.current.selectedReport).toBe(reloaded);
  });
});
