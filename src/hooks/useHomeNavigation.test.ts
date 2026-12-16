import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useHomeNavigation,
  type HomeNavigationOptions,
} from "./useHomeNavigation";
import type { GamepadHandlers } from "./useGamepad";
import type { Game } from "../types";

const mocks = vi.hoisted(() => ({
  useGamepad: vi.fn(),
  setGlobalGamepadLock: vi.fn(),
  playBack: vi.fn(),
  playNav: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("./useGamepad", () => ({
  useGamepad: mocks.useGamepad,
  setGlobalGamepadLock: mocks.setGlobalGamepadLock,
}));
vi.mock("../utils/ps4Audio", () => ({
  playBack: mocks.playBack,
  playDialogYes: vi.fn(),
  playEnterMenu: vi.fn(),
  playNav: mocks.playNav,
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
const LIBRARY = makeGame({ id: "library", title: "Bibliothèque" });

function makeProps(
  overrides: Partial<HomeNavigationOptions> = {},
): HomeNavigationOptions {
  return {
    ready: true,
    selected: GAME,
    displayGames: [STORE, GAME, OTHER, LIBRARY],
    activeIndex: 1,
    pendingDeleteId: null,
    launchingGame: null,
    libraryOpen: false,
    modalOpen: false,
    modalGuard: false,
    launchSessionRef: { current: null },
    quickHubRef: { current: null },
    onSelect: vi.fn(),
    onCancelDelete: vi.fn(),
    openProfile: vi.fn(),
    openLibraryView: vi.fn(),
    ...overrides,
  };
}

function handlers(): GamepadHandlers {
  const calls = mocks.useGamepad.mock.calls;
  return calls[calls.length - 1][0] as GamepadHandlers;
}

function makeDrawer(resetFocus = vi.fn()) {
  return { resetFocus, step: vi.fn(), activate: vi.fn() };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useHomeNavigation", () => {
  it("calcule inputBlocked, le verrou global et le niveau système", () => {
    const props = makeProps();
    const { result, rerender } = renderHook(() => useHomeNavigation(props));
    expect(result.current.inputBlocked).toBe(false);
    expect(result.current.systemFocused).toBe(false);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(false);

    props.ready = false;
    rerender();
    expect(result.current.inputBlocked).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(true);

    props.ready = true;
    props.modalOpen = true;
    rerender();
    expect(result.current.inputBlocked).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(true);

    props.modalOpen = false;
    props.modalGuard = true;
    rerender();
    expect(result.current.inputBlocked).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(false);

    props.modalGuard = false;
    props.launchingGame = GAME;
    rerender();
    expect(result.current.inputBlocked).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(true);

    props.launchingGame = null;
    props.libraryOpen = true;
    rerender();
    expect(result.current.inputBlocked).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(false);

    props.libraryOpen = false;
    rerender();
    act(() => result.current.setLevel("system"));
    expect(result.current.systemFocused).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(true);
  });

  it("réinitialise le niveau et le focus du tiroir au changement de jeu", () => {
    const props = makeProps();
    const { result, rerender } = renderHook(() => useHomeNavigation(props));
    const resetFocus = vi.fn();
    result.current.drawerRef.current = makeDrawer(resetFocus);
    act(() => result.current.setLevel("info"));

    props.selected = { ...GAME, title: "Même jeu" };
    rerender();
    expect(resetFocus).not.toHaveBeenCalled();
    expect(result.current.level).toBe("info");

    props.selected = OTHER;
    rerender();
    expect(resetFocus).toHaveBeenCalledTimes(1);
    expect(result.current.level).toBe("ribbon");
  });

  it("ouvre le tiroir au clic sur le jeu actif et gère le retour", () => {
    const props = makeProps({ activeIndex: 1 });
    const { result } = renderHook(() => useHomeNavigation(props));
    const resetFocus = vi.fn();
    result.current.drawerRef.current = makeDrawer(resetFocus);

    act(() => result.current.handleTileClick(1));
    expect(resetFocus).toHaveBeenCalledTimes(1);
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(result.current.level).toBe("info");
    expect(props.onSelect).not.toHaveBeenCalled();

    act(() => result.current.backToRibbon());
    expect(mocks.playBack).toHaveBeenCalledTimes(1);
    expect(result.current.level).toBe("ribbon");
  });

  it("relaie le lancement d'un vrai jeu, la Bibliothèque et le splash vers LaunchSession", () => {
    const launchSelected = vi.fn();
    const launchFromLibrary = vi.fn();
    const cancelSplash = vi.fn();
    const props = makeProps({
      launchingGame: GAME,
      launchSessionRef: {
        current: { launchSelected, launchFromLibrary, cancelSplash },
      },
    });
    const { result } = renderHook(() => useHomeNavigation(props));

    act(() => {
      result.current.launchSelected();
      result.current.launchFromLibrary(OTHER);
      handlers().onBack?.();
    });
    expect(launchSelected).toHaveBeenCalledTimes(1);
    expect(launchFromLibrary).toHaveBeenCalledWith(OTHER);
    expect(cancelSplash).toHaveBeenCalledTimes(1);
  });

  it("relie le mapping aux transitions de niveau, au tiroir et au menu rapide", () => {
    const props = makeProps({ selected: GAME });
    const { result } = renderHook(() => useHomeNavigation(props));
    const resetFocus = vi.fn();
    const handlePsButton = vi.fn();
    result.current.drawerRef.current = makeDrawer(resetFocus);
    props.quickHubRef.current = { handlePsButton };

    act(() => handlers().onDown?.());
    expect(resetFocus).toHaveBeenCalledTimes(1);
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(result.current.level).toBe("info");

    act(() => handlers().onOptions?.());
    expect(mocks.playBack).toHaveBeenCalledTimes(1);
    expect(result.current.level).toBe("ribbon");

    act(() => handlers().onUp?.());
    expect(mocks.playNav).toHaveBeenCalledTimes(2);
    expect(result.current.level).toBe("system");

    act(() => handlers().onPs?.());
    expect(handlePsButton).toHaveBeenCalledTimes(1);
  });

  it("annule la suppression avec Rond sans quitter le tiroir", () => {
    const props = makeProps({ pendingDeleteId: "game", selected: GAME });
    const { result } = renderHook(() => useHomeNavigation(props));

    act(() => result.current.setLevel("info"));
    act(() => handlers().onBack?.());
    expect(mocks.playBack).toHaveBeenCalledTimes(1);
    expect(props.onCancelDelete).toHaveBeenCalledTimes(1);
    expect(result.current.level).toBe("info");
  });

  it("relâche le verrou global au démontage", () => {
    const props = makeProps({ modalOpen: true });
    const { unmount } = renderHook(() => useHomeNavigation(props));
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(true);
    mocks.setGlobalGamepadLock.mockClear();
    unmount();
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(false);
  });
});
