import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useHomeInputMapping,
  type HomeInputMappingOptions,
} from "./useHomeInputMapping";
import type { GamepadHandlers } from "./useGamepad";
import type { Game } from "../types";

const mocks = vi.hoisted(() => ({
  useGamepad: vi.fn(),
}));

vi.mock("./useGamepad", () => ({ useGamepad: mocks.useGamepad }));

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

const STORE = makeGame({ id: "playstation_store", title: "PlayStation Store" });
const GAME = makeGame({ id: "game", title: "Jeu" });
const OTHER = makeGame({ id: "other", title: "Autre jeu" });
const LIBRARY = makeGame({ id: "library", title: "Bibliothèque" });

function handlers(): GamepadHandlers {
  const calls = mocks.useGamepad.mock.calls;
  return calls[calls.length - 1][0] as GamepadHandlers;
}

function makeBar() {
  return { move: vi.fn(), leave: vi.fn(), activate: vi.fn() };
}

function makeDrawer() {
  return { resetFocus: vi.fn(), step: vi.fn(), activate: vi.fn() };
}

function makeProps(
  overrides: Partial<HomeInputMappingOptions> = {},
): HomeInputMappingOptions {
  return {
    level: "ribbon",
    inputBlocked: false,
    launchingGame: null,
    pendingDeleteId: null,
    selected: GAME,
    displayGames: [STORE, GAME, OTHER, LIBRARY],
    activeIndex: 1,
    headerRef: { current: makeBar() },
    drawerRef: { current: makeDrawer() },
    quickHubRef: { current: { handlePsButton: vi.fn() } },
    openSystem: vi.fn(),
    backToRibbon: vi.fn(),
    openProfile: vi.fn(),
    cancelDelete: vi.fn(),
    openInfo: vi.fn(),
    launchSelected: vi.fn(),
    cancelSplash: vi.fn(),
    jumpRibbon: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useHomeInputMapping", () => {
  it("désactive Gauche et Droite sur le ruban et ouvre le tiroir avec Bas", () => {
    const props = makeProps();
    const { rerender } = renderHook(() => useHomeInputMapping(props));

    expect(handlers().onLeft).toBeUndefined();
    expect(handlers().onRight).toBeUndefined();
    act(() => handlers().onDown?.());
    expect(props.openInfo).toHaveBeenCalledTimes(1);
    act(() => handlers().onConfirm?.());
    expect(props.launchSelected).toHaveBeenCalledTimes(1);

    props.selected = null;
    rerender();
    act(() => handlers().onDown?.());
    expect(props.openInfo).toHaveBeenCalledTimes(1);
  });

  it("route les commandes dans la barre de fonctions", () => {
    const bar = makeBar();
    const props = makeProps({
      level: "system",
      headerRef: { current: bar },
    });
    renderHook(() => useHomeInputMapping(props));

    act(() => {
      handlers().onLeft?.();
      handlers().onRight?.();
      handlers().onDown?.();
      handlers().onConfirm?.();
      handlers().onOptions?.();
    });
    expect(bar.move).toHaveBeenNthCalledWith(1, -1);
    expect(bar.move).toHaveBeenNthCalledWith(2, 1);
    expect(bar.leave).toHaveBeenCalledTimes(1);
    expect(bar.activate).toHaveBeenCalledTimes(1);
    expect(props.openProfile).toHaveBeenCalledTimes(1);
    expect(props.openInfo).not.toHaveBeenCalled();
    expect(handlers().onUp).toBeUndefined();
  });

  it("route les commandes dans le tiroir d'informations", () => {
    const drawer = makeDrawer();
    const props = makeProps({
      level: "info",
      drawerRef: { current: drawer },
    });
    renderHook(() => useHomeInputMapping(props));

    act(() => {
      handlers().onLeft?.();
      handlers().onRight?.();
      handlers().onUp?.();
      handlers().onDown?.();
      handlers().onConfirm?.();
    });
    expect(drawer.step).toHaveBeenNthCalledWith(1, "left");
    expect(drawer.step).toHaveBeenNthCalledWith(2, "right");
    expect(drawer.step).toHaveBeenNthCalledWith(3, "up");
    expect(drawer.step).toHaveBeenNthCalledWith(4, "down");
    expect(drawer.activate).toHaveBeenCalledTimes(1);
    expect(props.launchSelected).not.toHaveBeenCalled();
    expect(props.openSystem).not.toHaveBeenCalled();
    expect(handlers().onL1).toBeUndefined();
    expect(handlers().onR1).toBeUndefined();
    expect(handlers().onL2).toBeUndefined();
    expect(handlers().onR2).toBeUndefined();
  });

  it("remonte vers le système et route Options sur le ruban et dans le tiroir", () => {
    const props = makeProps();
    const { rerender } = renderHook(() => useHomeInputMapping(props));

    act(() => handlers().onUp?.());
    expect(props.openSystem).toHaveBeenCalledTimes(1);

    act(() => handlers().onOptions?.());
    expect(props.openInfo).toHaveBeenCalledTimes(1);

    props.level = "info";
    rerender();
    act(() => handlers().onOptions?.());
    expect(props.backToRibbon).toHaveBeenCalledTimes(1);
    expect(props.openInfo).toHaveBeenCalledTimes(1);
  });

  it("route Rond : splash, suppression puis barre système", () => {
    const bar = makeBar();
    const props = makeProps({
      launchingGame: GAME,
      inputBlocked: true,
      headerRef: { current: bar },
    });
    const { rerender } = renderHook(() => useHomeInputMapping(props));

    act(() => handlers().onBack?.());
    expect(props.cancelSplash).toHaveBeenCalledTimes(1);
    expect(handlers().onLeft).toBeUndefined();

    vi.clearAllMocks();
    props.launchingGame = null;
    props.inputBlocked = false;
    props.pendingDeleteId = "game";
    props.level = "info";
    rerender();
    act(() => handlers().onBack?.());
    expect(props.cancelDelete).toHaveBeenCalledTimes(1);
    expect(props.backToRibbon).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.pendingDeleteId = null;
    props.level = "system";
    rerender();
    act(() => handlers().onBack?.());
    expect(bar.leave).toHaveBeenCalledTimes(1);
    expect(props.backToRibbon).not.toHaveBeenCalled();
  });

  it("ramène Rond au ruban hors suppression et ignore le ruban", () => {
    const props = makeProps({ level: "info" });
    const { rerender } = renderHook(() => useHomeInputMapping(props));

    act(() => handlers().onBack?.());
    expect(props.backToRibbon).toHaveBeenCalledTimes(1);
    expect(props.cancelDelete).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.level = "ribbon";
    rerender();
    act(() => handlers().onBack?.());
    expect(props.backToRibbon).not.toHaveBeenCalled();
    expect(props.cancelDelete).not.toHaveBeenCalled();
  });

  it("mappe les gâchettes sur le ruban et masque les commandes bloquées sauf PS", () => {
    const handlePsButton = vi.fn();
    const props = makeProps({
      activeIndex: 1,
      quickHubRef: { current: { handlePsButton } },
    });
    const { rerender } = renderHook(() => useHomeInputMapping(props));

    act(() => {
      handlers().onL1?.();
      handlers().onR1?.();
      handlers().onL2?.();
      handlers().onR2?.();
    });
    expect(props.jumpRibbon).toHaveBeenNthCalledWith(1, -3);
    expect(props.jumpRibbon).toHaveBeenNthCalledWith(2, 5);
    expect(props.jumpRibbon).toHaveBeenNthCalledWith(3, 0);
    expect(props.jumpRibbon).toHaveBeenNthCalledWith(4, 3);

    props.level = "system";
    rerender();
    expect(handlers().onL1).toBeUndefined();
    expect(handlers().onR1).toBeUndefined();
    expect(handlers().onL2).toBeUndefined();
    expect(handlers().onR2).toBeUndefined();

    props.level = "ribbon";
    props.inputBlocked = true;
    rerender();
    expect(handlers().onLeft).toBeUndefined();
    expect(handlers().onRight).toBeUndefined();
    expect(handlers().onUp).toBeUndefined();
    expect(handlers().onDown).toBeUndefined();
    expect(handlers().onConfirm).toBeUndefined();
    expect(handlers().onOptions).toBeUndefined();
    expect(handlers().onBack).toBeUndefined();
    expect(handlers().onL1).toBeUndefined();
    expect(handlers().onR1).toBeUndefined();
    expect(handlers().onL2).toBeUndefined();
    expect(handlers().onR2).toBeUndefined();
    expect(handlers().onPs).toEqual(expect.any(Function));
    act(() => handlers().onPs?.());
    expect(handlePsButton).toHaveBeenCalledTimes(1);
  });
});
