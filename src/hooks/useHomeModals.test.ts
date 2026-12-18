import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useHomeModals, type HomeModalsOptions } from "./useHomeModals";
import {
  APP_VERSION,
  hasSeenUpdateNote,
  UPDATE_NOTE_STORAGE_KEY,
} from "../utils/releaseNotes";
import type { Game } from "../types";

const mocks = vi.hoisted(() => ({
  maskGamepads: vi.fn(),
  playEnterMenu: vi.fn(),
}));

vi.mock("../components/LaunchOptionsModal", () => ({
  maskGamepads: mocks.maskGamepads,
}));
vi.mock("../utils/ps4Audio", () => ({
  playEnterMenu: mocks.playEnterMenu,
}));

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
const OTHER = makeGame({ id: "other", title: "Autre jeu" });
const STORE = makeGame({
  id: "playstation_store",
  title: "PlayStation Store",
  steam_appid: null,
});

function makeProps(
  overrides: Partial<HomeModalsOptions> = {},
): HomeModalsOptions {
  return { selected: GAME, addOpen: false, ...overrides };
}

let frames: Map<number, FrameRequestCallback>;
let nextFrameId = 1;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  frames = new Map();
  nextFrameId = 1;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = nextFrameId++;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
});

describe("useHomeModals", () => {
  it("ouvre et ferme le profil avec la garde de fermeture", () => {
    const { result } = renderHook(() => useHomeModals(makeProps()));
    expect(result.current.profileOpen).toBe(false);
    expect(result.current.modalOpen).toBe(false);

    act(() => result.current.openProfile());
    expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
    expect(result.current.profileOpen).toBe(true);
    expect(result.current.modalOpen).toBe(true);

    act(() => result.current.closeProfile());
    expect(result.current.profileOpen).toBe(false);
    expect(result.current.modalGuard).toBe(true);
    expect(result.current.modalOpen).toBe(false);
  });

  it("ouvre les trophées uniquement pour un jeu qui en propose", () => {
    const props = makeProps({ selected: null });
    const { result, rerender } = renderHook(() => useHomeModals(props));
    expect(result.current.canOpenTrophies).toBe(false);

    act(() => result.current.openTrophies());
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
    expect(result.current.trophiesOpen).toBe(false);

    props.selected = STORE;
    rerender();
    act(() => result.current.openTrophies());
    expect(result.current.trophiesOpen).toBe(false);

    props.selected = GAME;
    rerender();
    expect(result.current.canOpenTrophies).toBe(true);
    act(() => result.current.openTrophies());
    expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
    expect(result.current.trophiesOpen).toBe(true);
    expect(result.current.trophiesTarget).toBeNull();

    act(() => result.current.closeTrophies());
    expect(result.current.trophiesOpen).toBe(false);
    expect(result.current.trophiesTarget).toBeNull();
    expect(result.current.modalGuard).toBe(true);
    expect(frames.size).toBe(1);
  });

  it("ouvre les options de lancement et masque les manettes", () => {
    const props = makeProps({ selected: STORE });
    const { result, rerender } = renderHook(() => useHomeModals(props));

    act(() => result.current.openLaunchOptions());
    expect(mocks.maskGamepads).not.toHaveBeenCalled();
    expect(result.current.optionsGame).toBeNull();

    act(() => result.current.openLaunchOptions(OTHER));
    expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
    expect(mocks.maskGamepads).toHaveBeenCalledTimes(1);
    expect(result.current.optionsGame).toBe(OTHER);
    expect(result.current.modalOpen).toBe(true);

    act(() => result.current.closeLaunchOptions());
    expect(result.current.optionsGame).toBeNull();
    expect(result.current.modalOpen).toBe(false);

    props.selected = GAME;
    rerender();
    act(() => result.current.openLaunchOptions());
    expect(result.current.optionsGame).toBe(GAME);

    act(() => result.current.closeLaunchOptions());
    vi.clearAllMocks();
    props.selected = null;
    rerender();
    act(() => result.current.openLaunchOptions());
    expect(result.current.optionsGame).toBeNull();
    expect(mocks.maskGamepads).not.toHaveBeenCalled();
    expect(mocks.playEnterMenu).not.toHaveBeenCalled();
  });

  it("relie les miroirs des panneaux à modalOpen et expose quickHubRef", () => {
    const handlePsButton = vi.fn();
    const { result } = renderHook(() => useHomeModals(makeProps()));

    act(() => result.current.setAudioOpen(true));
    expect(result.current.audioOpen).toBe(true);
    expect(result.current.modalOpen).toBe(true);
    act(() => result.current.setAudioOpen(false));
    expect(result.current.audioOpen).toBe(false);
    expect(result.current.modalOpen).toBe(false);

    result.current.quickHubRef.current = { handlePsButton };
    result.current.quickHubRef.current?.handlePsButton();
    expect(handlePsButton).toHaveBeenCalledTimes(1);
  });

  it("calcule modalOpen depuis toutes les sources et addOpen", () => {
    const props = makeProps();
    const { result, rerender } = renderHook(() => useHomeModals(props));
    expect(result.current.modalOpen).toBe(false);

    act(() => result.current.openLibraryView());
    expect(result.current.libraryOpen).toBe(true);
    expect(result.current.modalOpen).toBe(true);
    act(() => result.current.closeLibraryView());
    expect(result.current.libraryOpen).toBe(false);
    expect(result.current.modalOpen).toBe(false);

    act(() => result.current.setQuickOverlayOpen(true));
    expect(result.current.quickOverlayOpen).toBe(true);
    expect(result.current.modalOpen).toBe(true);
    act(() => result.current.setQuickOverlayOpen(false));
    expect(result.current.modalOpen).toBe(false);

    props.addOpen = true;
    rerender();
    expect(result.current.modalOpen).toBe(true);
  });

  it("réinitialise trophées et options au changement de jeu", () => {
    const props = makeProps();
    const { result, rerender } = renderHook(() => useHomeModals(props));
    act(() => {
      result.current.openTrophies();
      result.current.openLaunchOptions(OTHER);
    });
    expect(result.current.trophiesOpen).toBe(true);
    expect(result.current.optionsGame).toBe(OTHER);

    props.selected = { ...GAME, title: "Même jeu" };
    rerender();
    expect(result.current.trophiesOpen).toBe(true);
    expect(result.current.optionsGame).toBe(OTHER);

    props.selected = OTHER;
    rerender();
    expect(result.current.trophiesOpen).toBe(false);
    expect(result.current.optionsGame).toBeNull();
  });

  it("affiche la note de mise à jour une fois quand l'accueil est prêt", () => {
    const { result } = renderHook(() =>
      useHomeModals(makeProps({ ready: true })),
    );

    expect(result.current.updateNoteOpen).toBe(true);
    expect(result.current.updateNote?.version).toBe(APP_VERSION);
    expect(result.current.modalOpen).toBe(true);
    expect(hasSeenUpdateNote(APP_VERSION)).toBe(false);

    act(() => result.current.closeUpdateNote());
    expect(result.current.updateNoteOpen).toBe(false);
    expect(result.current.modalOpen).toBe(false);
    expect(result.current.modalGuard).toBe(true);
    expect(hasSeenUpdateNote(APP_VERSION)).toBe(true);
    expect(window.localStorage.getItem(UPDATE_NOTE_STORAGE_KEY)).toBe(
      APP_VERSION,
    );

    const second = renderHook(() =>
      useHomeModals(makeProps({ ready: true })),
    );
    expect(second.result.current.updateNoteOpen).toBe(false);
    expect(second.result.current.modalOpen).toBe(false);
  });

  it("n'ouvre pas la note avant la fin du boot ni pendant une partie", () => {
    const notReady = renderHook(() => useHomeModals(makeProps()));
    expect(notReady.result.current.updateNote?.version).toBe(APP_VERSION);
    expect(notReady.result.current.updateNoteOpen).toBe(false);
    notReady.unmount();

    const inGame = renderHook(() =>
      useHomeModals(makeProps({ ready: true, gameplayActive: true })),
    );
    expect(inGame.result.current.updateNoteOpen).toBe(false);
    expect(hasSeenUpdateNote(APP_VERSION)).toBe(false);
  });

  it("annule la garde quand une autre modale s'ouvre et nettoie au démontage", () => {
    const original = navigator.getGamepads;
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: vi.fn(() => []),
    });
    try {
      const { result, unmount } = renderHook(() => useHomeModals(makeProps()));
      expect(result.current.realGamepads?.()).toEqual([]);
      act(() => result.current.openProfile());
      act(() => result.current.closeProfile());
      expect(frames.size).toBe(1);

      act(() => result.current.openProfile());
      expect(frames.size).toBe(0);

      act(() => result.current.closeProfile());
      expect(frames.size).toBe(1);
      unmount();
      expect(frames.size).toBe(0);
    } finally {
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: original,
      });
    }
  });
});
