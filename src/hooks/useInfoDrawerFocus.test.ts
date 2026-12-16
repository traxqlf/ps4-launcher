import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useInfoDrawerFocus,
  type DrawerDirection,
  type InfoDrawerFocusOptions,
  type InfoDrawerHandle,
} from "./useInfoDrawerFocus";
import { setInputMode } from "./useGamepad";
import {
  playBack,
  playConfirm,
  playDialogYes,
  playNav,
  playNegative,
} from "../utils/ps4Audio";

vi.mock("../utils/ps4Audio", () => ({
  playBack: vi.fn(),
  playConfirm: vi.fn(),
  playDialogYes: vi.fn(),
  playNav: vi.fn(),
  playNegative: vi.fn(),
}));

function makeControlRef() {
  return { current: null as InfoDrawerHandle | null };
}

function makeProps(
  overrides: Partial<InfoDrawerFocusOptions> = {},
): InfoDrawerFocusOptions {
  return {
    open: true,
    inputBlocked: false,
    gameId: "astro",
    permanent: false,
    busy: false,
    refreshingArtwork: false,
    deletePending: false,
    controlRef: makeControlRef(),
    onClose: vi.fn(),
    onLaunch: vi.fn(),
    onOpenTrophies: vi.fn(),
    onOpenOptions: vi.fn(),
    onRefreshArtwork: vi.fn(),
    onTogglePin: vi.fn(),
    onRequestDelete: vi.fn(),
    onConfirmDelete: vi.fn(),
    onCancelDelete: vi.fn(),
    ...overrides,
  };
}

function setup(overrides: Partial<InfoDrawerFocusOptions> = {}) {
  const props = makeProps(overrides);
  const view = renderHook(() => useInfoDrawerFocus(props));
  return { props, ...view };
}

function pressKey(
  target: EventTarget,
  key: string,
  init: KeyboardEventInit = {},
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
  setInputMode("mouse");
});

afterEach(() => {
  setInputMode("mouse");
});

describe("useInfoDrawerFocus", () => {
  it("déplace le focus dans la grille, revient sur Trophées et ferme depuis le haut", () => {
    const controlRef = makeControlRef();
    const { props, result } = setup({ controlRef });
    expect(controlRef.current).not.toBeNull();
    expect(result.current.focus).toBe("trophies");

    const moves: Array<[DrawerDirection, string]> = [
      ["left", "start"],
      ["right", "trophies"],
      ["down", "launch_options"],
      ["down", "refresh_art"],
      ["down", "refresh_art"],
      ["right", "pin_game"],
      ["right", "remove_game"],
      ["left", "pin_game"],
      ["left", "refresh_art"],
      ["up", "launch_options"],
      ["up", "trophies"],
    ];
    for (const [direction, expected] of moves) {
      act(() => controlRef.current!.step(direction));
      expect(result.current.focus).toBe(expected);
    }
    expect(playNav).toHaveBeenCalledTimes(10);

    act(() => controlRef.current!.step("up"));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(playNav).toHaveBeenCalledTimes(10);

    act(() => controlRef.current!.step("left"));
    expect(result.current.focus).toBe("start");
    act(() => controlRef.current!.resetFocus());
    expect(result.current.focus).toBe("trophies");
    expect(playNav).toHaveBeenCalledTimes(11);
  });

  it("suit le pointeur uniquement en mode souris et sans son", () => {
    const { result } = setup();

    act(() => result.current.focusFromPointer("start"));
    expect(result.current.focus).toBe("start");
    act(() => result.current.focusFromPointer("start"));
    expect(result.current.focus).toBe("start");

    setInputMode("gamepad");
    act(() => result.current.focusFromPointer("remove_game"));
    expect(result.current.focus).toBe("start");
    expect(playNav).not.toHaveBeenCalled();
  });

  it("valide l'action du focus courant avec les sons et gardes attendus", () => {
    const { props, result, rerender } = setup();
    const step = (direction: DrawerDirection) =>
      act(() => result.current.step(direction));
    const activate = () => act(() => result.current.activate());
    const resetFocus = () => act(() => result.current.resetFocus());

    activate();
    expect(props.onOpenTrophies).toHaveBeenCalledTimes(1);

    step("left");
    activate();
    expect(props.onLaunch).toHaveBeenCalledTimes(1);

    resetFocus();
    step("down");
    activate();
    expect(props.onOpenOptions).toHaveBeenCalledTimes(1);

    step("down");
    activate();
    expect(playConfirm).toHaveBeenCalledTimes(1);
    expect(props.onRefreshArtwork).toHaveBeenCalledTimes(1);

    props.refreshingArtwork = true;
    rerender();
    activate();
    expect(playConfirm).toHaveBeenCalledTimes(1);
    expect(props.onRefreshArtwork).toHaveBeenCalledTimes(1);

    props.refreshingArtwork = false;
    props.busy = true;
    rerender();
    activate();
    expect(playConfirm).toHaveBeenCalledTimes(1);
    expect(props.onRefreshArtwork).toHaveBeenCalledTimes(1);

    props.busy = false;
    rerender();
    step("right");
    activate();
    expect(props.onTogglePin).toHaveBeenCalledTimes(1);

    step("right");
    activate();
    expect(props.onRequestDelete).toHaveBeenCalledTimes(1);

    props.deletePending = true;
    rerender();
    activate();
    expect(playDialogYes).toHaveBeenCalledTimes(1);
    expect(props.onConfirmDelete).toHaveBeenCalledTimes(1);
    expect(props.onRequestDelete).toHaveBeenCalledTimes(1);

    resetFocus();
    step("left");
    activate();
    expect(props.onLaunch).toHaveBeenCalledTimes(2);
  });

  it("limite une tuile permanente à son unique action d'ouverture", () => {
    const { props, result } = setup({ permanent: true });

    act(() => result.current.step("down"));
    expect(result.current.focus).toBe("trophies");
    expect(playNav).not.toHaveBeenCalled();

    act(() => result.current.activate());
    expect(props.onLaunch).toHaveBeenCalledTimes(1);
    expect(playConfirm).not.toHaveBeenCalled();
    expect(props.onOpenTrophies).not.toHaveBeenCalled();

    act(() => result.current.requestDelete());
    expect(playNegative).not.toHaveBeenCalled();
    expect(props.onRequestDelete).not.toHaveBeenCalled();

    act(() => result.current.step("up"));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("joue les sons de suppression et relaie les callbacks", () => {
    const { props, result } = setup();

    act(() => result.current.requestDelete());
    expect(playNegative).toHaveBeenCalledTimes(1);
    expect(props.onRequestDelete).toHaveBeenCalledTimes(1);

    act(() => result.current.confirmDelete());
    expect(playDialogYes).toHaveBeenCalledTimes(1);
    expect(props.onConfirmDelete).toHaveBeenCalledTimes(1);

    act(() => result.current.cancelDelete());
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onCancelDelete).toHaveBeenCalledTimes(1);
  });

  it("écoute le clavier en capture, bloque les concurrents et ignore saisie, modificateurs et répétition de validation", () => {
    const { props, result, unmount } = setup();
    const concurrent = vi.fn();
    window.addEventListener("keydown", concurrent);

    const down = new KeyboardEvent("keydown", {
      key: "ArrowDown",
      bubbles: true,
      cancelable: true,
    });
    const stopImmediate = vi.spyOn(down, "stopImmediatePropagation");
    act(() => {
      document.body.dispatchEvent(down);
    });
    expect(down.defaultPrevented).toBe(true);
    expect(stopImmediate).toHaveBeenCalledTimes(1);
    expect(concurrent).not.toHaveBeenCalled();
    expect(result.current.focus).toBe("launch_options");
    expect(playNav).toHaveBeenCalledTimes(1);

    pressKey(document.body, "F1");
    expect(concurrent).toHaveBeenCalledTimes(1);

    pressKey(document.body, "Enter", { repeat: true });
    pressKey(document.body, "Enter", { ctrlKey: true });
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    pressKey(input, "Enter");
    expect(props.onOpenOptions).not.toHaveBeenCalled();
    input.blur();
    input.remove();

    pressKey(document.body, "Enter");
    expect(props.onOpenOptions).toHaveBeenCalledTimes(1);

    const beforeCleanup = concurrent.mock.calls.length;
    unmount();
    pressKey(document.body, "ArrowDown");
    expect(concurrent).toHaveBeenCalledTimes(beforeCleanup + 1);
    window.removeEventListener("keydown", concurrent);
  });

  it("répète les directions après 160 ms, annule la suppression avec Rond et se tait fermé ou bloqué", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const controlRef = makeControlRef();
    const { props, result, rerender } = setup({
      deletePending: true,
      controlRef,
    });

    pressKey(document.body, "ArrowDown");
    expect(result.current.focus).toBe("launch_options");
    expect(playNav).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1100);
    pressKey(document.body, "ArrowDown", { repeat: true });
    expect(result.current.focus).toBe("launch_options");
    expect(playNav).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1160);
    pressKey(document.body, "ArrowDown", { repeat: true });
    expect(result.current.focus).toBe("refresh_art");
    expect(playNav).toHaveBeenCalledTimes(2);

    now.mockReturnValue(1220);
    pressKey(document.body, "ArrowDown", { repeat: true });
    expect(result.current.focus).toBe("refresh_art");
    expect(playNav).toHaveBeenCalledTimes(2);

    pressKey(document.body, "Escape");
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onCancelDelete).toHaveBeenCalledTimes(1);
    expect(props.onClose).not.toHaveBeenCalled();

    props.deletePending = false;
    rerender();
    pressKey(document.body, "Escape");
    expect(props.onClose).toHaveBeenCalledTimes(1);

    act(() => controlRef.current!.resetFocus());
    expect(result.current.focus).toBe("trophies");

    props.inputBlocked = true;
    rerender();
    pressKey(document.body, "ArrowDown");
    expect(result.current.focus).toBe("trophies");
    expect(playNav).toHaveBeenCalledTimes(2);

    props.inputBlocked = false;
    props.open = false;
    rerender();
    pressKey(document.body, "ArrowDown");
    expect(result.current.focus).toBe("trophies");
    expect(playNav).toHaveBeenCalledTimes(2);

    props.open = true;
    rerender();
    pressKey(document.body, "ArrowDown");
    expect(result.current.focus).toBe("launch_options");
    expect(playNav).toHaveBeenCalledTimes(3);
  });

  it("reconnaît les touches alternatives ZQSD, A, B et Retour arrière", () => {
    const { props, result } = setup();

    pressKey(document.body, "q");
    expect(result.current.focus).toBe("start");
    pressKey(document.body, "d");
    expect(result.current.focus).toBe("trophies");
    pressKey(document.body, "s");
    expect(result.current.focus).toBe("launch_options");
    pressKey(document.body, "z");
    expect(result.current.focus).toBe("trophies");

    pressKey(document.body, "a");
    expect(props.onOpenTrophies).toHaveBeenCalledTimes(1);

    pressKey(document.body, "b");
    expect(props.onClose).toHaveBeenCalledTimes(1);
    pressKey(document.body, "Backspace");
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it("remet le défilement en haut à l'ouverture et au changement de jeu", () => {
    const scrollTo = vi.fn();
    const { props, result, rerender } = setup({ open: false });
    result.current.scrollRef.current = {
      scrollTo,
    } as unknown as HTMLDivElement;

    props.open = true;
    rerender();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    scrollTo.mockClear();

    rerender();
    expect(scrollTo).not.toHaveBeenCalled();

    props.gameId = "autre";
    rerender();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
  });
});
