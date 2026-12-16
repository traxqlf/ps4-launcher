import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook } from "@testing-library/react";
import {
  useHomeNavigation,
  type HomeNavigationOptions,
} from "./useHomeNavigation";
import type { Game } from "../types";

const mocks = vi.hoisted(() => ({
  openUrl: vi.fn(),
  playBack: vi.fn(),
  playDialogYes: vi.fn(),
  playEnterMenu: vi.fn(),
  playNav: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: mocks.openUrl }));
vi.mock("../utils/ps4Audio", () => ({
  playBack: mocks.playBack,
  playDialogYes: mocks.playDialogYes,
  playEnterMenu: mocks.playEnterMenu,
  playNav: mocks.playNav,
}));

const GAME: Game = {
  id: "game",
  title: "Jeu",
  exe_path: "C:\\Games\\game.exe",
  steam_appid: null,
  cover_url: null,
  bg_url: null,
  last_played: null,
  playtime_seconds: 0,
  launch_options: "",
};

const STORE: Game = {
  ...GAME,
  id: "playstation_store",
  title: "PlayStation Store",
};

const LIBRARY: Game = {
  ...GAME,
  id: "library",
  title: "Bibliothèque",
};

const BUTTON_CONFIRM = 0;
const BUTTON_L1 = 4;
const BUTTON_R1 = 5;
const BUTTON_L2 = 6;
const BUTTON_R2 = 7;

const CONFIRM_KEYS = ["Enter", "a"];
const BACK_KEYS = ["Escape", "b"];
const OPTION_KEYS = ["y", "o"];
const DIRECTION_KEYS = [
  "ArrowUp",
  "z",
  "ArrowDown",
  "s",
  "ArrowLeft",
  "q",
  "ArrowRight",
  "d",
];

function makeProps(
  overrides: Partial<HomeNavigationOptions> = {},
): HomeNavigationOptions {
  return {
    ready: true,
    selected: GAME,
    displayGames: [GAME],
    activeIndex: 0,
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

let frames: Map<number, FrameRequestCallback>;
let nextFrameId = 1;

function runFrame(time: number) {
  const batch = Array.from(frames.values());
  frames.clear();
  act(() => {
    for (const callback of batch) callback(time);
  });
}

function makePad(pressedButton: number | null): Gamepad {
  const buttons = Array.from({ length: 17 }, (_, index) => ({
    pressed: index === pressedButton,
    touched: index === pressedButton,
    value: index === pressedButton ? 1 : 0,
  }));
  return {
    connected: true,
    buttons,
    axes: [0, 0],
    mapping: "standard",
  } as unknown as Gamepad;
}

function pressKey(key: string) {
  act(() => {
    fireEvent.keyDown(window, { key });
  });
  fireEvent.keyUp(window, { key });
}

function makeLaunchControl() {
  const launchSelected = vi.fn();
  return {
    launchSelected,
    ref: {
      current: {
        launchSelected,
        launchFromLibrary: vi.fn(),
        cancelSplash: vi.fn(),
      },
    },
  };
}

function stubGamepads(getGamepads: () => Gamepad[]): () => void {
  const original = navigator.getGamepads;
  Object.defineProperty(navigator, "getGamepads", {
    configurable: true,
    value: getGamepads,
  });
  return () => {
    if (original) {
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: original,
      });
      return;
    }
    delete (navigator as unknown as { getGamepads?: unknown }).getGamepads;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.openUrl.mockResolvedValue(undefined);
  frames = new Map();
  nextFrameId = 1;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = nextFrameId;
    nextFrameId += 1;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
});

describe("useHomeNavigation avec le vrai useGamepad", () => {
  it("route les flèches et ZQSD sur le ruban, la barre et le tiroir", () => {
    let time = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => time);
    const props = makeProps();
    const { result } = renderHook(() => useHomeNavigation(props));
    const bar = { move: vi.fn(), leave: vi.fn(), activate: vi.fn() };
    const drawer = { resetFocus: vi.fn(), step: vi.fn(), activate: vi.fn() };
    result.current.headerRef.current = bar;
    result.current.drawerRef.current = drawer;
    const press = (key: string) => {
      time += 200;
      pressKey(key);
    };

    press("ArrowUp");
    expect(result.current.level).toBe("system");
    act(() => result.current.setLevel("ribbon"));
    press("z");
    expect(result.current.level).toBe("system");

    press("ArrowLeft");
    press("q");
    press("ArrowRight");
    press("d");
    expect(bar.move.mock.calls).toEqual([[-1], [-1], [1], [1]]);
    expect(props.onSelect).not.toHaveBeenCalled();

    act(() => result.current.setLevel("ribbon"));
    press("ArrowDown");
    expect(result.current.level).toBe("info");
    act(() => result.current.setLevel("ribbon"));
    press("s");
    expect(result.current.level).toBe("info");
    expect(drawer.resetFocus).toHaveBeenCalledTimes(2);

    press("ArrowUp");
    press("z");
    press("ArrowDown");
    press("s");
    press("ArrowLeft");
    press("q");
    press("ArrowRight");
    press("d");
    expect(drawer.step.mock.calls).toEqual([
      ["up"],
      ["up"],
      ["down"],
      ["down"],
      ["left"],
      ["left"],
      ["right"],
      ["right"],
    ]);
    expect(result.current.level).toBe("info");
  });

    it.each(CONFIRM_KEYS)("valide un vrai jeu avec %s", (key) => {
    const { launchSelected, ref } = makeLaunchControl();
    const props = makeProps({ launchSessionRef: ref });
    renderHook(() => useHomeNavigation(props));

    pressKey(key);
    expect(launchSelected).toHaveBeenCalledTimes(1);
    expect(mocks.playNav).not.toHaveBeenCalled();
  });

  it.each(BACK_KEYS)("ramène le ruban depuis le tiroir avec %s", (key) => {
    const props = makeProps();
    const { result } = renderHook(() => useHomeNavigation(props));
    const drawer = { resetFocus: vi.fn(), step: vi.fn(), activate: vi.fn() };
    result.current.drawerRef.current = drawer;

    pressKey("y");
    expect(result.current.level).toBe("info");
    expect(drawer.resetFocus).toHaveBeenCalledTimes(1);
    pressKey(key);
    expect(mocks.playBack).toHaveBeenCalledTimes(1);
    expect(result.current.level).toBe("ribbon");
  });

  it.each(OPTION_KEYS)(
    "ouvre le tiroir avec %s sur le ruban et le profil en mode système",
    (key) => {
      const drawer = { resetFocus: vi.fn(), step: vi.fn(), activate: vi.fn() };
      const props = makeProps();
      const { result } = renderHook(() => useHomeNavigation(props));
      result.current.drawerRef.current = drawer;

      pressKey(key);
      expect(drawer.resetFocus).toHaveBeenCalledTimes(1);
      expect(mocks.playNav).toHaveBeenCalledTimes(1);
      expect(result.current.level).toBe("info");

      vi.clearAllMocks();
      act(() => result.current.setLevel("system"));
      pressKey(key);
      expect(props.openProfile).toHaveBeenCalledTimes(1);
      expect(result.current.level).toBe("system");
    },
  );

    it.each(CONFIRM_KEYS)(
    "valide le Store et la Bibliothèque avec %s (Croix) sans LaunchSession",
    (key) => {
      vi.spyOn(performance, "now").mockReturnValue(1000);
      const { launchSelected, ref } = makeLaunchControl();
      const props = makeProps({ selected: STORE, launchSessionRef: ref });
      const { rerender } = renderHook(() => useHomeNavigation(props));

      pressKey(key);
      expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
      expect(mocks.openUrl).toHaveBeenCalledWith("https://steamrip.com");
      expect(mocks.playEnterMenu).not.toHaveBeenCalled();
      expect(launchSelected).not.toHaveBeenCalled();

      vi.clearAllMocks();
      props.selected = LIBRARY;
      rerender();
      pressKey(key);
      expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
      expect(props.openLibraryView).toHaveBeenCalledTimes(1);
      expect(mocks.playDialogYes).not.toHaveBeenCalled();
      expect(mocks.openUrl).not.toHaveBeenCalled();
      expect(launchSelected).not.toHaveBeenCalled();
    },
  );

    it("valide le Store puis la Bibliothèque avec la Croix de la manette", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const { launchSelected, ref } = makeLaunchControl();
    const props = makeProps({ selected: STORE, launchSessionRef: ref });
    let pressedButton: number | null = null;
    const restore = stubGamepads(() => [makePad(pressedButton)]);

    try {
      const { rerender } = renderHook(() => useHomeNavigation(props));
      const pressCross = () => {
        pressedButton = BUTTON_CONFIRM;
        runFrame(1000);
        pressedButton = null;
        runFrame(1016);
      };

      pressCross();
      expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
      expect(mocks.openUrl).toHaveBeenCalledWith("https://steamrip.com");
      expect(launchSelected).not.toHaveBeenCalled();

      vi.clearAllMocks();
      props.selected = LIBRARY;
      rerender();
      pressCross();
      expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
      expect(props.openLibraryView).toHaveBeenCalledTimes(1);
      expect(launchSelected).not.toHaveBeenCalled();
      expect(mocks.openUrl).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it.each(BACK_KEYS)(
    "annule la suppression en cours avec %s sans quitter le tiroir",
    (key) => {
      const props = makeProps({ pendingDeleteId: "game" });
      const { result } = renderHook(() => useHomeNavigation(props));

      pressKey("y");
      expect(result.current.level).toBe("info");
      vi.clearAllMocks();
      pressKey(key);
      expect(mocks.playBack).toHaveBeenCalledTimes(1);
      expect(props.onCancelDelete).toHaveBeenCalledTimes(1);
      expect(result.current.level).toBe("info");
    },
  );

  it("route L1, R1, L2 et R2 avec le vrai polling manette et le bloque sous modale", () => {
    let pressedButton: number | null = null;
    const restore = stubGamepads(() => [makePad(pressedButton)]);

    try {
      vi.spyOn(performance, "now").mockReturnValue(1000);
      const games = Array.from({ length: 12 }, (_, index) => ({
        ...GAME,
        id: `game-${index}`,
      }));
      const props = makeProps({ displayGames: games, activeIndex: 6 });
      const { rerender } = renderHook(() => useHomeNavigation(props));
      const pressButton = (button: number) => {
        pressedButton = button;
        runFrame(1000);
        pressedButton = null;
        runFrame(1016);
      };

      pressButton(BUTTON_L1);
      expect(props.onSelect).toHaveBeenLastCalledWith(2);
      pressButton(BUTTON_R1);
      expect(props.onSelect).toHaveBeenLastCalledWith(10);
      pressButton(BUTTON_L2);
      expect(props.onSelect).toHaveBeenLastCalledWith(0);
      pressButton(BUTTON_R2);
      expect(props.onSelect).toHaveBeenLastCalledWith(11);
      expect(props.onSelect).toHaveBeenCalledTimes(4);
      expect(mocks.playNav).toHaveBeenCalledTimes(4);

      pressButton(BUTTON_R2);
      expect(props.onSelect).toHaveBeenCalledTimes(5);
      expect(props.onSelect).toHaveBeenLastCalledWith(11);
      expect(mocks.playNav).toHaveBeenCalledTimes(5);

      props.modalOpen = true;
      rerender();
      pressButton(BUTTON_R2);
      expect(props.onSelect).toHaveBeenCalledTimes(5);
      expect(mocks.playNav).toHaveBeenCalledTimes(5);
    } finally {
      restore();
    }
  });

  it("bloque toutes les commandes clavier sous modale puis les réactive à la fermeture", () => {
    const drawer = { resetFocus: vi.fn(), step: vi.fn(), activate: vi.fn() };
    const { launchSelected, ref } = makeLaunchControl();
    const props = makeProps({ modalOpen: true, launchSessionRef: ref });
    const { result, rerender } = renderHook(() => useHomeNavigation(props));
    result.current.drawerRef.current = drawer;

    pressKey("Enter");
    pressKey("a");
    pressKey("y");
    pressKey("o");
    expect(result.current.level).toBe("ribbon");
    expect(launchSelected).not.toHaveBeenCalled();
    expect(props.openProfile).not.toHaveBeenCalled();
    expect(drawer.resetFocus).not.toHaveBeenCalled();
    expect(mocks.playNav).not.toHaveBeenCalled();

    act(() => result.current.setLevel("info"));
    act(() => {
      for (const key of [
        ...DIRECTION_KEYS,
        ...CONFIRM_KEYS,
        ...BACK_KEYS,
        ...OPTION_KEYS,
      ]) {
        fireEvent.keyDown(window, { key });
        fireEvent.keyUp(window, { key });
      }
    });

    expect(result.current.level).toBe("info");
    expect(drawer.resetFocus).not.toHaveBeenCalled();
    expect(drawer.step).not.toHaveBeenCalled();
    expect(drawer.activate).not.toHaveBeenCalled();
    expect(launchSelected).not.toHaveBeenCalled();
    expect(mocks.playNav).not.toHaveBeenCalled();
    expect(mocks.playBack).not.toHaveBeenCalled();
    expect(mocks.playDialogYes).not.toHaveBeenCalled();
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(mocks.openUrl).not.toHaveBeenCalled();
    expect(props.openProfile).not.toHaveBeenCalled();
    expect(props.openLibraryView).not.toHaveBeenCalled();
    expect(props.onCancelDelete).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();

    vi.clearAllMocks();
    props.modalOpen = false;
    rerender();
    act(() => result.current.setLevel("system"));
    pressKey("y");
    expect(props.openProfile).toHaveBeenCalledTimes(1);
  });
});
