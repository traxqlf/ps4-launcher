import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useHomeNavigationActions,
  type HomeNavigationActionsOptions,
} from "./useHomeNavigationActions";
import type { Game } from "../types";

const mocks = vi.hoisted(() => ({
  openStore: vi.fn(),
  playBack: vi.fn(),
  playEnterMenu: vi.fn(),
  playNav: vi.fn(),
}));

vi.mock("./useStoreLauncher", () => ({
  useStoreLauncher: () => mocks.openStore,
}));
vi.mock("../utils/ps4Audio", () => ({
  playBack: mocks.playBack,
  playEnterMenu: mocks.playEnterMenu,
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
const CUSTOM_PERMANENT: Game & { isPermanent: boolean } = {
  ...GAME,
  id: "custom",
  title: "Tuile verrouillée",
  isPermanent: true,
};

function makeDrawer(resetFocus = vi.fn()) {
  return { resetFocus, step: vi.fn(), activate: vi.fn() };
}

function makeProps(
  overrides: Partial<HomeNavigationActionsOptions> = {},
): HomeNavigationActionsOptions {
  return {
    level: "ribbon",
    setLevel: vi.fn(),
    selected: GAME,
    displayGames: [STORE, GAME, OTHER, LIBRARY],
    activeIndex: 1,
    libraryOpen: false,
    drawerRef: { current: makeDrawer() },
    launchSessionRef: { current: null },
    onSelect: vi.fn(),
    onCancelDelete: vi.fn(),
    openLibraryView: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useHomeNavigationActions", () => {
  it("ouvre le tiroir pour un vrai jeu et l'ignore pour une tuile permanente", () => {
    const resetFocus = vi.fn();
    const props = makeProps({
      drawerRef: { current: makeDrawer(resetFocus) },
    });
    const { result, rerender } = renderHook(() =>
      useHomeNavigationActions(props),
    );

    act(() => result.current.openInfo());
    expect(resetFocus).toHaveBeenCalledTimes(1);
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(props.setLevel).toHaveBeenCalledWith("info");

    vi.clearAllMocks();
    props.selected = STORE;
    rerender();
    act(() => result.current.openInfo());
    expect(resetFocus).not.toHaveBeenCalled();
    expect(mocks.playNav).not.toHaveBeenCalled();
    expect(props.setLevel).not.toHaveBeenCalled();

    props.selected = null;
    rerender();
    act(() => result.current.openInfo());
    expect(resetFocus).not.toHaveBeenCalled();
    expect(mocks.playNav).not.toHaveBeenCalled();
    expect(props.setLevel).not.toHaveBeenCalled();
  });

  it("remonte au système, revient au ruban et annule une suppression", () => {
    const props = makeProps();
    const { result } = renderHook(() => useHomeNavigationActions(props));

    act(() => result.current.openSystem());
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(props.setLevel).toHaveBeenCalledWith("system");

    vi.clearAllMocks();
    act(() => result.current.backToRibbon());
    expect(mocks.playBack).toHaveBeenCalledTimes(1);
    expect(props.setLevel).toHaveBeenCalledWith("ribbon");

    vi.clearAllMocks();
    act(() => result.current.cancelDelete());
    expect(mocks.playBack).toHaveBeenCalledTimes(1);
    expect(props.onCancelDelete).toHaveBeenCalledTimes(1);
    expect(props.setLevel).not.toHaveBeenCalled();
  });

  it("sélectionne une tuile réelle et gère le tiroir et le retour au ruban", () => {
    const resetFocus = vi.fn();
    const props = makeProps({
      activeIndex: 1,
      drawerRef: { current: makeDrawer(resetFocus) },
    });
    const { result, rerender } = renderHook(() =>
      useHomeNavigationActions(props),
    );

    act(() => result.current.handleTileClick(2));
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith(2);
    expect(props.setLevel).toHaveBeenCalledWith("ribbon");
    expect(resetFocus).not.toHaveBeenCalled();

    vi.clearAllMocks();
    act(() => result.current.handleTileClick(1));
    expect(resetFocus).toHaveBeenCalledTimes(1);
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(props.setLevel).toHaveBeenCalledWith("info");
    expect(props.onSelect).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.level = "info";
    rerender();
    act(() => result.current.handleTileClick(1));
    expect(props.setLevel).toHaveBeenCalledWith("ribbon");
    expect(mocks.playNav).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(resetFocus).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.level = "system";
    rerender();
    act(() => result.current.handleTileClick(1));
    expect(props.setLevel).toHaveBeenCalledWith("ribbon");
    expect(mocks.playNav).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.level = "ribbon";
    rerender();
    act(() => result.current.handleTileClick(9));
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith(9);
    expect(props.setLevel).toHaveBeenCalledWith("ribbon");
    expect(resetFocus).not.toHaveBeenCalled();
  });

  it("sélectionne le Store et la Bibliothèque par clic, même si la tuile est déjà active", () => {
    const props = makeProps({ activeIndex: 1 });
    const { result, rerender } = renderHook(() =>
      useHomeNavigationActions(props),
    );

    act(() => result.current.handleTileClick(0));
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith(0);
    expect(mocks.openStore).toHaveBeenCalledTimes(1);
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(props.openLibraryView).not.toHaveBeenCalled();
    expect(props.setLevel).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.activeIndex = 0;
    rerender();
    act(() => result.current.handleTileClick(0));
    expect(mocks.openStore).toHaveBeenCalledTimes(1);
    expect(mocks.playNav).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(props.setLevel).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.activeIndex = 1;
    rerender();
    act(() => result.current.handleTileClick(3));
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith(3);
    expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
    expect(props.openLibraryView).toHaveBeenCalledTimes(1);
    expect(props.setLevel).toHaveBeenCalledWith("ribbon");
    expect(mocks.openStore).not.toHaveBeenCalled();
  });

  it("n'ouvre pas la Bibliothèque déjà ouverte et ignore son clic actif", () => {
    const props = makeProps({ activeIndex: 1, libraryOpen: true });
    const { result, rerender } = renderHook(() =>
      useHomeNavigationActions(props),
    );

    act(() => result.current.handleTileClick(3));
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith(3);
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(props.openLibraryView).not.toHaveBeenCalled();
    expect(mocks.openStore).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.selected = LIBRARY;
    props.activeIndex = 3;
    rerender();
    act(() => result.current.handleTileClick(3));
    expect(mocks.playNav).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(props.openLibraryView).not.toHaveBeenCalled();
    expect(mocks.openStore).not.toHaveBeenCalled();
  });

  it("route la validation des tuiles permanentes sans LaunchSession", () => {
    const launchSelected = vi.fn();
    const launchFromLibrary = vi.fn();
    const cancelSplash = vi.fn();
    const props = makeProps({
      selected: STORE,
      launchSessionRef: {
        current: { launchSelected, launchFromLibrary, cancelSplash },
      },
    });
    const { result, rerender } = renderHook(() =>
      useHomeNavigationActions(props),
    );

    act(() => result.current.launchSelected());
    expect(mocks.openStore).toHaveBeenCalledTimes(1);
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(props.openLibraryView).not.toHaveBeenCalled();
    expect(props.setLevel).not.toHaveBeenCalled();
    expect(launchSelected).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.selected = LIBRARY;
    rerender();
    act(() => result.current.launchSelected());
    expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
    expect(props.openLibraryView).toHaveBeenCalledTimes(1);
    expect(props.setLevel).toHaveBeenCalledWith("ribbon");
    expect(mocks.openStore).not.toHaveBeenCalled();
    expect(launchSelected).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.libraryOpen = true;
    rerender();
    act(() => result.current.launchSelected());
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(props.openLibraryView).not.toHaveBeenCalled();
    expect(props.setLevel).not.toHaveBeenCalled();
    expect(launchSelected).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.libraryOpen = false;
    props.selected = CUSTOM_PERMANENT;
    rerender();
    act(() => result.current.launchSelected());
    expect(mocks.openStore).not.toHaveBeenCalled();
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(props.openLibraryView).not.toHaveBeenCalled();
    expect(launchSelected).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.selected = null;
    rerender();
    act(() => result.current.launchSelected());
    expect(launchSelected).toHaveBeenCalledTimes(1);
    expect(mocks.openStore).not.toHaveBeenCalled();
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(props.openLibraryView).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.selected = GAME;
    rerender();
    act(() => result.current.launchSelected());
    expect(launchSelected).toHaveBeenCalledTimes(1);
    expect(mocks.openStore).not.toHaveBeenCalled();
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(props.openLibraryView).not.toHaveBeenCalled();
    expect(props.setLevel).not.toHaveBeenCalled();
  });

  it("relaie le lancement depuis la Bibliothèque et l'annulation du splash", () => {
    const launchSelected = vi.fn();
    const launchFromLibrary = vi.fn();
    const cancelSplash = vi.fn();
    const props = makeProps({
      launchSessionRef: {
        current: { launchSelected, launchFromLibrary, cancelSplash },
      },
    });
    const { result, rerender } = renderHook(() =>
      useHomeNavigationActions(props),
    );

    act(() => {
      result.current.launchSelected();
      result.current.launchFromLibrary(OTHER);
      result.current.cancelSplash();
    });
    expect(launchSelected).toHaveBeenCalledTimes(1);
    expect(launchFromLibrary).toHaveBeenCalledWith(OTHER);
    expect(cancelSplash).toHaveBeenCalledTimes(1);

    props.launchSessionRef = { current: null };
    rerender();
    act(() => {
      result.current.launchSelected();
      result.current.launchFromLibrary(OTHER);
      result.current.cancelSplash();
    });
  });

  it("borne les gâchettes sur le ruban et ignore une tuile déjà active ou une liste vide", () => {
    const props = makeProps({
      displayGames: [STORE, GAME, OTHER, LIBRARY],
      activeIndex: 1,
    });
    const { result, rerender } = renderHook(() =>
      useHomeNavigationActions(props),
    );

    act(() => result.current.jumpRibbon(-10));
    expect(props.onSelect).toHaveBeenLastCalledWith(0);
    expect(mocks.playNav).toHaveBeenCalledTimes(1);

    act(() => result.current.jumpRibbon(99));
    expect(props.onSelect).toHaveBeenLastCalledWith(3);
    expect(mocks.playNav).toHaveBeenCalledTimes(2);

    vi.clearAllMocks();
    act(() => result.current.jumpRibbon(1));
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(mocks.playNav).not.toHaveBeenCalled();

    props.activeIndex = 0;
    rerender();
    act(() => result.current.jumpRibbon(0));
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(mocks.playNav).not.toHaveBeenCalled();

    props.displayGames = [];
    rerender();
    act(() => result.current.jumpRibbon(0));
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(mocks.playNav).not.toHaveBeenCalled();
  });
});
