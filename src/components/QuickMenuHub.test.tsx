import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { AudioPanel, type AudioPanelHandle } from "./AudioPanel";
import {
  QuickMenuHub,
  type QuickMenuHubHandle,
  type QuickMenuHubProps,
} from "./QuickMenuHub";
import { setInputMode } from "../hooks/useGamepad";
import {
  playBack,
  playEnterMenu,
  playNav,
} from "../utils/ps4Audio";
import {
  getNotificationSnapshot,
  recordNotification,
  removeNotification,
} from "../utils/notificationStore";
import type { Game } from "../types";

vi.mock("../utils/ps4Audio", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../utils/ps4Audio")>();
  return {
    ...actual,
    playBack: vi.fn(),
    playEnterMenu: vi.fn(),
    playNav: vi.fn(),
  };
});

const ASTRO: Game = {
  id: "astro-bot",
  title: "Astro Bot",
  exe_path: "C:\\Games\\Astro\\astro.exe",
  steam_appid: null,
  cover_url: null,
  bg_url: null,
  last_played: null,
  playtime_seconds: 0,
  launch_options: "",
};

const STORE: Game = {
  ...ASTRO,
  id: "playstation_store",
  title: "PlayStation Store",
};

const NOOP = () => {};

/** Petit parent réel : AudioPanel et QuickMenuHub reliés par leurs états. */
function HubWithAudioPanel() {
  const [audioOpen, setAudioOpen] = useState(false);
  const [quickOverlayOpen, setQuickOverlayOpen] = useState(false);
  const audioRef = useRef<AudioPanelHandle | null>(null);
  return (
    <>
      <AudioPanel
        muted={false}
        onToggleMute={NOOP}
        getGamepads={null}
        onOpenChange={setAudioOpen}
        controlRef={audioRef}
      />
      <QuickMenuHub
        ready
        launchingGame={false}
        gameSessionActive={false}
        libraryOpen={false}
        addOpen={false}
        optionsOpen={false}
        trophiesOpen={false}
        profileOpen={false}
        audioOpen={audioOpen}
        selectedGame={ASTRO}
        username="Alex"
        audioMuted={false}
        getGamepads={null}
        onOpenAudio={() => audioRef.current?.open()}
        onCloseAudio={() => audioRef.current?.close()}
        onLaunchSelected={NOOP}
        onQuit={NOOP}
        onOpenChange={setQuickOverlayOpen}
      />
      <output data-testid="overlay">
        {quickOverlayOpen ? "open" : "closed"}
      </output>
    </>
  );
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

function renderHub(overrides: Partial<QuickMenuHubProps> = {}) {
  const controlRef = { current: null as QuickMenuHubHandle | null };
  const props: QuickMenuHubProps = {
    ready: true,
    launchingGame: false,
    gameSessionActive: false,
    libraryOpen: false,
    addOpen: false,
    optionsOpen: false,
    trophiesOpen: false,
    profileOpen: false,
    audioOpen: false,
    selectedGame: ASTRO,
    username: "Alex",
    audioMuted: false,
    getGamepads: null,
    onOpenAudio: vi.fn(),
    onCloseAudio: vi.fn(),
    onLaunchSelected: vi.fn(),
    onQuit: vi.fn(),
    onOpenChange: vi.fn(),
    controlRef,
    ...overrides,
  };
  const view = render(<QuickMenuHub {...props} />);
  return { props, controlRef, ...view };
}

function pressKey(key: string, init: KeyboardEventInit = {}) {
  fireEvent.keyDown(window, { key, ...init });
}

beforeEach(() => {
  for (const entry of getNotificationSnapshot().entries) {
    removeNotification(entry.id);
  }
  window.localStorage.clear();
  vi.mocked(playBack).mockClear();
  vi.mocked(playEnterMenu).mockClear();
  vi.mocked(playNav).mockClear();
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

afterEach(() => {
  setInputMode("mouse");
});

describe("QuickMenuHub", () => {
  it("ouvre et ferme le menu rapide avec P / Home et le bouton PS", () => {
    const { props, controlRef, rerender } = renderHub();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(controlRef.current).not.toBeNull();

    pressKey("p", { repeat: true });
    expect(playEnterMenu).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    pressKey("p");
    expect(playEnterMenu).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(true);
    expect(
      screen.getByRole("dialog", { name: "Menu rapide" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Alex · En ligne")).toBeInTheDocument();
    expect(screen.getByText("Astro Bot")).toBeInTheDocument();
    expect(screen.getByText("Lancer le jeu")).toBeInTheDocument();

    act(() => {
      controlRef.current!.handlePsButton();
    });
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);

    pressKey("Home");
    expect(playEnterMenu).toHaveBeenCalledTimes(2);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(true);

    // Tuile permanente : pas de ligne « Lancer le jeu ».
    rerender(
      <QuickMenuHub {...props} selectedGame={STORE} controlRef={controlRef} />,
    );
    expect(screen.queryByText("Lancer le jeu")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("ignore le bouton PS quand un écran ou une action le bloque", () => {
    const { props, controlRef, rerender } = renderHub();
    const locked: Partial<QuickMenuHubProps>[] = [
      { ready: false },
      { launchingGame: true },
      { gameSessionActive: true },
      { libraryOpen: true },
      { addOpen: true },
    ];
    for (const state of locked) {
      rerender(<QuickMenuHub {...props} {...state} controlRef={controlRef} />);
      act(() => {
        controlRef.current!.handlePsButton();
      });
      pressKey("p");
    }
    expect(playEnterMenu).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    for (const state of [
      { optionsOpen: true },
      { trophiesOpen: true },
      { profileOpen: true },
    ]) {
      rerender(<QuickMenuHub {...props} {...state} controlRef={controlRef} />);
      act(() => {
        controlRef.current!.handlePsButton();
      });
      pressKey("p");
    }
    expect(playEnterMenu).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Modificateur système, répétition et champ de saisie sont ignorés.
    rerender(<QuickMenuHub {...props} controlRef={controlRef} />);
    pressKey("p", { ctrlKey: true });
    pressKey("p", { repeat: true });
    const input = document.createElement("input");
    document.body.appendChild(input);
    try {
      fireEvent.keyDown(input, { key: "p" });
    } finally {
      input.remove();
    }
    expect(playEnterMenu).not.toHaveBeenCalled();

    pressKey("p");
    expect(playEnterMenu).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it("enchaîne application, audio, notifications et alimentation", () => {
    const { props } = renderHub();
    pressKey("p");
    vi.mocked(playNav).mockClear();

    // Ligne 0 : le jeu sélectionné lance l'application.
    pressKey("Enter");
    expect(props.onLaunchSelected).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
    expect(playBack).not.toHaveBeenCalled();
    pressKey("ArrowDown");
    expect(playNav).not.toHaveBeenCalled();

    // Réouverture : l'index repart de zéro, flèche bas vers Audio.
    pressKey("p");
    pressKey("ArrowDown");
    expect(playNav).toHaveBeenCalledTimes(1);
    pressKey("Enter");
    expect(props.onOpenAudio).toHaveBeenCalledTimes(1);

    // Ligne suivante : Notifications.
    pressKey("ArrowDown");
    expect(playNav).toHaveBeenCalledTimes(2);
    pressKey("Enter");
    expect(playEnterMenu).toHaveBeenCalledTimes(3);
    expect(
      screen.getByRole("dialog", { name: "Notifications" }),
    ).toBeInTheDocument();
    expect(props.onOpenChange).toHaveBeenLastCalledWith(true);

    // Échap ferme la liste et rend la main au parent.
    pressKey("Escape");
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);

    // Plus aucun panneau n'écoute les flèches après la fermeture.
    vi.mocked(playNav).mockClear();
    pressKey("ArrowDown");
    expect(playNav).not.toHaveBeenCalled();

    // Réouverture puis Alimentation (4e ligne avec un jeu).
    pressKey("p");
    expect(playEnterMenu).toHaveBeenCalledTimes(4);
    pressKey("ArrowDown");
    pressKey("ArrowDown");
    pressKey("ArrowDown");
    expect(playNav).toHaveBeenCalledTimes(3);
    pressKey("Enter");
    expect(props.onQuit).toHaveBeenCalledTimes(1);
    expect(props.onLaunchSelected).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("affiche le compteur non lu et referme les notifications avec PS", () => {
    recordNotification({ title: "Alpha", subtitle: "Première", icon: "info" });
    recordNotification({ title: "Beta", subtitle: "Seconde", icon: "trophy" });
    const { props } = renderHub();
    pressKey("p");
    expect(screen.getByText("2 nouvelles")).toBeInTheDocument();

    pressKey("ArrowDown");
    pressKey("ArrowDown");
    pressKey("Enter");
    expect(
      screen.getByRole("dialog", { name: "Notifications" }),
    ).toBeInTheDocument();
    expect(screen.getByText("2 notifications")).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(props.onOpenChange).toHaveBeenLastCalledWith(true);
    // L'ouverture de la liste marque tout comme lu : le menu rapide sous-jacent
    // affiche le compteur remis à zéro.
    expect(
      screen.getByText("Aucune nouvelle notification"),
    ).toBeInTheDocument();

    // PS referme les notifications et le menu rapide en une fois.
    vi.mocked(playBack).mockClear();
    pressKey("p");
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
    vi.mocked(playNav).mockClear();
    pressKey("ArrowDown");
    pressKey("Escape");
    expect(playNav).not.toHaveBeenCalled();
  });

  it("suspend le menu sous l'audio et le referme avec le bouton PS", () => {
    const { props, controlRef, rerender } = renderHub();
    pressKey("p");
    expect(playEnterMenu).toHaveBeenCalledTimes(1);
    pressKey("ArrowDown");
    expect(playNav).toHaveBeenCalledTimes(1);

    // Panneau audio ouvert par-dessus : le menu rapide ne lit plus les touches.
    rerender(
      <QuickMenuHub {...props} audioOpen controlRef={controlRef} />,
    );
    vi.mocked(playNav).mockClear();
    vi.mocked(playEnterMenu).mockClear();
    pressKey("ArrowDown");
    pressKey("Enter");
    expect(playNav).not.toHaveBeenCalled();
    expect(props.onOpenAudio).not.toHaveBeenCalled();

    pressKey("p");
    expect(props.onCloseAudio).toHaveBeenCalledTimes(1);
    expect(playEnterMenu).not.toHaveBeenCalled();
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);

    // Le menu rapide a aussi été refermé : une fois l'audio fermé côté parent,
    // un nouvel appui sur PS rouvre le menu au lieu de le fermer.
    rerender(
      <QuickMenuHub {...props} audioOpen={false} controlRef={controlRef} />,
    );
    pressKey("p");
    expect(playEnterMenu).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it("relie réellement AudioPanel : audio sous le menu, retour clavier puis PS", () => {
    render(<HubWithAudioPanel />);
    expect(screen.getByTestId("overlay")).toHaveTextContent("closed");

    pressKey("p");
    expect(
      screen.getByRole("dialog", { name: "Menu rapide" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("overlay")).toHaveTextContent("open");
    pressKey("ArrowDown");
    pressKey("Enter");
    expect(
      screen.getByRole("dialog", { name: "Paramètres audio" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("overlay")).toHaveTextContent("open");

    // Échap ferme l'audio : le menu rapide, resté monté dessous, reprend la main
    // sur sa ligne Audio puis passe à Notifications.
    pressKey("Escape");
    vi.mocked(playNav).mockClear();
    pressKey("ArrowDown");
    expect(playNav).toHaveBeenCalledTimes(1);
    pressKey("Enter");
    expect(
      screen.getByRole("dialog", { name: "Notifications" }),
    ).toBeInTheDocument();
    pressKey("Escape");
    expect(screen.getByTestId("overlay")).toHaveTextContent("closed");

    // Rouverte du menu, ligne Audio, puis PS ferme l'audio ET le menu.
    pressKey("p");
    expect(screen.getByTestId("overlay")).toHaveTextContent("open");
    pressKey("ArrowDown");
    pressKey("Enter");
    expect(
      screen.getByRole("dialog", { name: "Paramètres audio" }),
    ).toBeInTheDocument();
    pressKey("p");
    expect(screen.getByTestId("overlay")).toHaveTextContent("closed");

    // L'audio est bien refermé côté parent : Échap n'a plus rien à fermer.
    vi.mocked(playBack).mockClear();
    pressKey("Escape");
    expect(playBack).not.toHaveBeenCalled();
  });

  it("suit la même séquence à la manette : audio, notifications, retour", () => {
    recordNotification({ title: "Trophée", icon: "trophy" });
    let pad = makePad();
    const { props, controlRef } = renderHub({ getGamepads: () => [pad] });
    act(() => {
      controlRef.current!.handlePsButton();
    });
    // Premier tick sans bouton : les fronts montants partent de zéro.
    runFrame(0);
    vi.mocked(playNav).mockClear();

    // Stick bas : ligne suivante (Audio), puis Croix ouvre le panneau audio.
    pad = makePad([], [0, 1]);
    runFrame(200);
    expect(playNav).toHaveBeenCalledTimes(1);
    pad = makePad([0]);
    runFrame(220);
    expect(props.onOpenAudio).toHaveBeenCalledTimes(1);

    // Relâchement, stick bas vers Notifications, Croix pour ouvrir la liste.
    pad = makePad();
    runFrame(240);
    pad = makePad([], [0, 1]);
    runFrame(440);
    expect(playNav).toHaveBeenCalledTimes(2);
    pad = makePad([0]);
    runFrame(460);
    expect(
      screen.getByRole("dialog", { name: "Notifications" }),
    ).toBeInTheDocument();
    expect(props.onOpenChange).toHaveBeenLastCalledWith(true);

    // La liste prend la main : un tick à vide puis Rond ferme la liste.
    pad = makePad();
    runFrame(480);
    vi.mocked(playBack).mockClear();
    pad = makePad([1]);
    runFrame(700);
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
  });
});
