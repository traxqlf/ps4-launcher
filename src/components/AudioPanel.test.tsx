import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  AudioPanel,
  type AudioPanelHandle,
  type AudioPanelProps,
} from "./AudioPanel";
import { DEFAULT_AUDIO_SETTINGS } from "../utils/audioSettings";
import {
  getAudioSettings,
  playBack,
  playEnterMenu,
  playNav,
  previewEffectsVolume,
  updateAudioSettings,
} from "../utils/ps4Audio";

vi.mock("../utils/ps4Audio", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../utils/ps4Audio")>();
  return {
    ...actual,
    playBack: vi.fn(),
    playEnterMenu: vi.fn(),
    playNav: vi.fn(),
    previewEffectsVolume: vi.fn(),
  };
});

let frames: Map<number, FrameRequestCallback>;
let nextFrameId = 1;

function runFrame(time: number) {
  const batch = Array.from(frames.values());
  frames.clear();
  act(() => {
    for (const callback of batch) callback(time);
  });
}

function makePad(
  pressed: number[] = [],
  axes: [number, number] = [0, 0],
): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, index) => ({
    pressed: pressed.includes(index),
    touched: pressed.includes(index),
    value: pressed.includes(index) ? 1 : 0,
  }));
  return { connected: true, buttons, axes } as unknown as Gamepad;
}

function renderPanel(overrides: Partial<AudioPanelProps> = {}) {
  const props: AudioPanelProps = {
    muted: false,
    onToggleMute: vi.fn(),
    getGamepads: null,
    onOpenChange: vi.fn(),
    ...overrides,
  };
  const view = render(<AudioPanel {...props} />);
  return { props, ...view };
}

function renderWithHandle(overrides: Partial<AudioPanelProps> = {}) {
  const controlRef = { current: null as AudioPanelHandle | null };
  const view = renderPanel({ controlRef, ...overrides });
  return { controlRef, ...view };
}

function openPanel(controlRef: { current: AudioPanelHandle | null }) {
  act(() => {
    controlRef.current!.open();
  });
}

function pressKey(key: string, init: KeyboardEventInit = {}) {
  fireEvent.keyDown(window, { key, ...init });
}

function stubPointerTarget(element: HTMLElement, width: number, height: number) {
  Object.defineProperty(element, "getBoundingClientRect", {
    configurable: true,
    value: () =>
      ({
        left: 0,
        top: 0,
        width,
        height,
        right: width,
        bottom: height,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect,
  });
  Object.defineProperty(element, "setPointerCapture", {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(element, "hasPointerCapture", {
    configurable: true,
    value: vi.fn(() => true),
  });
}

beforeEach(() => {
  window.localStorage.clear();
  updateAudioSettings({ ...DEFAULT_AUDIO_SETTINGS });
  vi.mocked(playBack).mockClear();
  vi.mocked(playEnterMenu).mockClear();
  vi.mocked(playNav).mockClear();
  vi.mocked(previewEffectsVolume).mockClear();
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

describe("AudioPanel", () => {
  it("ouvre le panneau, affiche les réglages et notifie le parent", () => {
    const { props, controlRef, rerender } = renderWithHandle();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(controlRef.current).not.toBeNull();

    openPanel(controlRef);
    expect(playEnterMenu).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenCalledWith(true);
    expect(
      screen.getByRole("dialog", { name: "Paramètres audio" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Égaliseur · aperçu en direct"),
    ).toBeInTheDocument();
    expect(screen.getByText("85 %")).toBeInTheDocument();
    expect(screen.getByText("65 %")).toBeInTheDocument();
    expect(
      screen.getByText("Muet").closest('[role="switch"]'),
    ).toHaveAttribute("aria-checked", "false");
    expect(
      screen.getByText("Normalisation auto").closest('[role="switch"]'),
    ).toHaveAttribute("aria-checked", "true");
    for (const label of ["Équilibré", "Basses +", "Ambiance PS4", "Clair"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }

    runFrame(0);
    rerender(<AudioPanel {...props} muted controlRef={controlRef} />);
    expect(
      screen.getByText("Muet").closest('[role="switch"]'),
    ).toHaveAttribute("aria-checked", "true");
  });

  it("pilote au clavier les lignes, volumes, normalisation, préréglages et bandes", () => {
    const { props, controlRef } = renderWithHandle();
    openPanel(controlRef);
    vi.mocked(playNav).mockClear();

    pressKey("ArrowDown");
    expect(playNav).toHaveBeenCalledTimes(1);
    pressKey("ArrowRight");
    expect(screen.getByText("90 %")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(2);

    pressKey("ArrowDown");
    pressKey("ArrowRight");
    expect(screen.getByText("70 %")).toBeInTheDocument();
    expect(previewEffectsVolume).toHaveBeenCalledTimes(1);
    expect(playNav).toHaveBeenCalledTimes(4);

    pressKey("ArrowDown");
    pressKey("Enter");
    expect(
      screen.getByText("Normalisation auto").closest('[role="switch"]'),
    ).toHaveAttribute("aria-checked", "false");
    expect(playNav).toHaveBeenCalledTimes(6);

    pressKey("ArrowDown");
    pressKey("ArrowRight");
    expect(screen.getByText("+6 dB")).toBeInTheDocument();
    expect(screen.getByText("-1 dB")).toBeInTheDocument();
    expect(screen.getByText("+2 dB")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(8);

    pressKey("ArrowDown");
    pressKey("ArrowRight");
    expect(screen.getByText("+7 dB")).toBeInTheDocument();
    pressKey("ArrowDown");
    pressKey("q");
    expect(screen.getByText("-2 dB")).toBeInTheDocument();
    pressKey("ArrowDown");
    pressKey("ArrowRight");
    expect(screen.getByText("+3 dB")).toBeInTheDocument();

    pressKey("s");
    pressKey("ArrowRight");
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);
    expect(getAudioSettings().themeVolume).toBeCloseTo(0.9);
    expect(getAudioSettings().effectsVolume).toBeCloseTo(0.7);
  });

  it("gère la répétition clavier et les bascules sans répétition", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const { props, controlRef } = renderWithHandle();
    openPanel(controlRef);
    vi.mocked(playNav).mockClear();

    pressKey("ArrowLeft", { repeat: true });
    expect(props.onToggleMute).not.toHaveBeenCalled();
    expect(playNav).not.toHaveBeenCalled();

    pressKey("ArrowLeft");
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);

    pressKey("ArrowDown");
    expect(playNav).toHaveBeenCalledTimes(1);
    pressKey("ArrowDown", { repeat: true });
    expect(playNav).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1200);
    pressKey("ArrowDown", { repeat: true });
    expect(playNav).toHaveBeenCalledTimes(2);

    pressKey("Enter", { repeat: true });
    expect(screen.getByText("65 %")).toBeInTheDocument();
    pressKey("Enter");
    expect(screen.getByText("70 %")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(3);

    pressKey("Escape");
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
    pressKey("ArrowDown");
    expect(playNav).toHaveBeenCalledTimes(3);
  });

  it("suit les clics de la souris et le focus des lignes", () => {
    const { props, controlRef } = renderWithHandle();
    openPanel(controlRef);

    fireEvent.click(screen.getByText("Muet").closest('[role="switch"]')!);
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByText("Normalisation auto").closest('[role="switch"]')!,
    );
    expect(
      screen.getByText("Normalisation auto").closest('[role="switch"]'),
    ).toHaveAttribute("aria-checked", "false");
    expect(playNav).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Effets système"));
    pressKey("ArrowRight");
    expect(screen.getByText("70 %")).toBeInTheDocument();
    expect(previewEffectsVolume).toHaveBeenCalledTimes(1);
    expect(playNav).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Clair" }));
    expect(screen.getByText("-2 dB")).toBeInTheDocument();
    expect(screen.getByText("+3 dB")).toBeInTheDocument();
    expect(screen.getByText("+5 dB")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(3);
  });

  it("accepte les variantes clavier et ignore les modificateurs système", () => {
    const { props, controlRef } = renderWithHandle();
    openPanel(controlRef);
    vi.mocked(playNav).mockClear();

    pressKey("ArrowDown", { ctrlKey: true });
    pressKey("ArrowDown", { altKey: true });
    pressKey("ArrowDown", { metaKey: true });
    expect(playNav).not.toHaveBeenCalled();

    pressKey("z");
    expect(playNav).toHaveBeenCalledTimes(1);
    pressKey("d");
    expect(getAudioSettings().eqHigh).toBe(1);
    expect(screen.getByText("+1 dB")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(2);

    pressKey("z");
    pressKey("a");
    expect(getAudioSettings().eqMid).toBe(1);
    expect(screen.getAllByText("+1 dB")).toHaveLength(2);
    expect(playNav).toHaveBeenCalledTimes(4);

    pressKey("ArrowUp");
    pressKey("b");
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
    expect(playNav).toHaveBeenCalledTimes(5);

    openPanel(controlRef);
    pressKey("Backspace");
    expect(playBack).toHaveBeenCalledTimes(2);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
    expect(playNav).toHaveBeenCalledTimes(5);
  });

  it("règle les curseurs de volume et les faders à la souris", () => {
    const { controlRef } = renderWithHandle();
    openPanel(controlRef);

    const themeSlider = screen.getByRole("slider", {
      name: "Volume de la musique de thème",
    });
    stubPointerTarget(themeSlider, 200, 28);
    fireEvent.pointerDown(themeSlider, { clientX: 150, pointerId: 1 });
    expect(screen.getByText("75 %")).toBeInTheDocument();
    expect(getAudioSettings().themeVolume).toBeCloseTo(0.75);
    fireEvent.pointerMove(themeSlider, { clientX: 40, pointerId: 2 });
    expect(screen.getByText("20 %")).toBeInTheDocument();
    expect(getAudioSettings().themeVolume).toBeCloseTo(0.2);

    const effectsSlider = screen.getByRole("slider", {
      name: "Volume des effets système",
    });
    stubPointerTarget(effectsSlider, 200, 28);
    fireEvent.pointerDown(effectsSlider, { clientX: 140, pointerId: 1 });
    expect(screen.getByText("70 %")).toBeInTheDocument();
    expect(getAudioSettings().effectsVolume).toBeCloseTo(0.7);
    expect(previewEffectsVolume).toHaveBeenCalledTimes(1);

    const lowFader = screen.getByRole("slider", { name: "Basses 120 Hz" });
    stubPointerTarget(lowFader, 42, 200);
    fireEvent.pointerDown(lowFader, { clientY: 0, pointerId: 1 });
    expect(screen.getByText("+12 dB")).toBeInTheDocument();
    expect(getAudioSettings().eqLow).toBe(12);
    fireEvent.pointerMove(lowFader, { clientY: 100, pointerId: 3 });
    expect(getAudioSettings().eqLow).toBe(0);
    fireEvent.pointerMove(lowFader, { clientY: 200, pointerId: 4 });
    expect(screen.getByText("-12 dB")).toBeInTheDocument();
    expect(getAudioSettings().eqLow).toBe(-12);
  });

  it("ferme avec Échap, ignore le clavier fermé et réinitialise le focus à la réouverture", () => {
    const { props, controlRef } = renderWithHandle();
    openPanel(controlRef);
    pressKey("ArrowDown");
    pressKey("ArrowRight");
    expect(screen.getByText("90 %")).toBeInTheDocument();
    vi.mocked(playNav).mockClear();

    pressKey("Escape");
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
    pressKey("ArrowRight");
    pressKey("ArrowDown");
    expect(playNav).not.toHaveBeenCalled();

    openPanel(controlRef);
    expect(playEnterMenu).toHaveBeenCalledTimes(2);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByText("90 %")).toBeInTheDocument();
    pressKey("Enter");
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);

    act(() => controlRef.current!.close());
    expect(playBack).toHaveBeenCalledTimes(2);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("pilote la manette via getGamepads : lignes, curseurs, validation et fermeture", () => {
    let pad = makePad();
    const { props, controlRef } = renderWithHandle({
      getGamepads: () => [pad],
    });
    openPanel(controlRef);
    runFrame(0);
    vi.mocked(playNav).mockClear();

    // Ligne 0 (bascule) : un front montant seulement, pas de répétition.
    pad = makePad([15]);
    runFrame(200);
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);
    runFrame(300);
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);
    expect(playNav).not.toHaveBeenCalled();
    pad = makePad();
    runFrame(320);

    pad = makePad([13]);
    runFrame(500);
    expect(playNav).toHaveBeenCalledTimes(1);
    pad = makePad();
    runFrame(520);

    pad = makePad([12]);
    runFrame(720);
    expect(playNav).toHaveBeenCalledTimes(2);
    pad = makePad();
    runFrame(740);

    pad = makePad([], [0, 1]);
    runFrame(940);
    expect(playNav).toHaveBeenCalledTimes(3);
    pad = makePad();
    runFrame(960);

    pad = makePad([0]);
    runFrame(980);
    expect(screen.getByText("90 %")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(4);
    pad = makePad();
    runFrame(1000);

    pad = makePad([], [-1, 0]);
    runFrame(1060);
    expect(screen.getByText("85 %")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(5);

    runFrame(1110);
    expect(screen.getByText("85 %")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(5);

    runFrame(1190);
    expect(screen.getByText("80 %")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(6);

    pad = makePad([1]);
    runFrame(1310);
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);

    pad = makePad([0]);
    runFrame(1400);
    expect(props.onOpenChange).toHaveBeenCalledTimes(2);
    expect(playNav).toHaveBeenCalledTimes(6);
  });
});
