import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { LaunchSession, type LaunchSessionHandle } from "./LaunchSession";
import { setGameAudioBlocked } from "../hooks/useAudioGate";
import { setGamepadSuspended } from "../hooks/useGamepad";
import { notify } from "./Ps4Notification";
import { pauseBgm, playGameStart, resumeBgm } from "../utils/ps4Audio";
import type { Game } from "../types";

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, (event: { payload: unknown }) => void>();
  const focusCallbacks: Array<(event: { payload: boolean }) => void> = [];
  const unlistenMocks: Array<ReturnType<typeof vi.fn>> = [];
  return {
    invokeMock: vi.fn(() => Promise.resolve([])),
    listenMock: vi.fn(
      (name: string, handler: (event: { payload: unknown }) => void) => {
        listeners.set(name, handler);
        const stop = vi.fn();
        unlistenMocks.push(stop);
        return Promise.resolve(stop);
      },
    ),
    listeners,
    unlistenMocks,
    setAlwaysOnTopMock: vi.fn(() => Promise.resolve()),
    onFocusChangedMock: vi.fn(
      (handler: (event: { payload: boolean }) => void) => {
        focusCallbacks.push(handler);
        return Promise.resolve(vi.fn());
      },
    ),
    focusCallbacks,
  };
});

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invokeMock,
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listenMock }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    setAlwaysOnTop: mocks.setAlwaysOnTopMock,
    onFocusChanged: mocks.onFocusChangedMock,
  }),
}));
vi.mock("../hooks/useGamepad", () => ({
  setGamepadSuspended: vi.fn(),
}));
vi.mock("../hooks/useAudioGate", () => ({
  setGameAudioBlocked: vi.fn(),
}));
vi.mock("../utils/ps4Audio", () => ({
  pauseBgm: vi.fn(),
  playGameStart: vi.fn(),
  resumeBgm: vi.fn(),
}));
vi.mock("./Ps4Notification", () => ({ notify: vi.fn() }));

const ASTRO: Game = {
  id: "astro-bot",
  title: "Astro Bot",
  exe_path: "C:\\Games\\Astro\\astro.exe",
  steam_appid: null,
  cover_url: null,
  bg_url: null,
  splash_url: "/splash.jpg",
  splash_checked: true,
  last_played: null,
  playtime_seconds: 0,
  launch_options: "",
};

const STORE: Game = {
  ...ASTRO,
  id: "playstation_store",
  title: "PlayStation Store",
};

const LIBRARY: Game = {
  ...ASTRO,
  id: "library",
  title: "Bibliothèque",
};

interface HarnessProps {
  selectedGame: Game | null;
  busy: boolean;
  onLaunchGame: (gameId: string) => void | Promise<void>;
  onCloseLibrary: () => void;
  stopThemeAudio: () => void;
  onGamesUpdated: (games: Game[] | null) => void;
  resolveGame: (gameId: string) => Game | null;
  onPlaytimeUpdated: (game: Game) => void;
  controlRef: { current: LaunchSessionHandle | null };
}

function Harness({ controlRef, ...props }: HarnessProps) {
  const [state, setState] = useState<{
    launchingGame: Game | null;
    gameSessionActive: boolean;
  }>({ launchingGame: null, gameSessionActive: false });
  return (
    <>
      <div data-testid="state">
        {state.launchingGame ? `launch:${state.launchingGame.id}` : "idle"}|
        {state.gameSessionActive ? "session" : "no-session"}
      </div>
      <LaunchSession
        {...props}
        onStateChange={(launchingGame, gameSessionActive) =>
          setState({ launchingGame, gameSessionActive })
        }
        controlRef={controlRef}
      />
    </>
  );
}

type SessionOverrides = Partial<Omit<HarnessProps, "controlRef">>;

function renderSession(overrides: SessionOverrides = {}) {
  const controlRef = { current: null as LaunchSessionHandle | null };
  let current: Omit<HarnessProps, "controlRef"> = {
    selectedGame: ASTRO,
    busy: false,
    onLaunchGame: vi.fn(),
    onCloseLibrary: vi.fn(),
    stopThemeAudio: vi.fn(),
    onGamesUpdated: vi.fn(),
    resolveGame: () => ASTRO,
    onPlaytimeUpdated: vi.fn(),
    ...overrides,
  };
  const view = render(<Harness {...current} controlRef={controlRef} />);
  function rerenderSession(next: SessionOverrides = {}) {
    current = { ...current, ...next };
    view.rerender(<Harness {...current} controlRef={controlRef} />);
  }
  return { ...current, controlRef, rerenderSession, unmount: view.unmount };
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.listeners.clear();
  mocks.focusCallbacks.length = 0;
  mocks.unlistenMocks.length = 0;
  mocks.listenMock.mockClear();
  mocks.setAlwaysOnTopMock.mockClear();
  mocks.onFocusChangedMock.mockClear();
  mocks.invokeMock.mockReset().mockResolvedValue([]);
  vi.mocked(setGameAudioBlocked).mockClear();
  vi.mocked(setGamepadSuspended).mockClear();
  vi.mocked(notify).mockClear();
  vi.mocked(pauseBgm).mockClear();
  vi.mocked(playGameStart).mockClear();
  vi.mocked(resumeBgm).mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("LaunchSession", () => {
  it("affiche le splash, coupe l'audio puis lance le jeu après 1800 ms", () => {
    const onLaunchGame = vi.fn(() => Promise.resolve());
    const stopThemeAudio = vi.fn();
    const { controlRef } = renderSession({ onLaunchGame, stopThemeAudio });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByTestId("state")).toHaveTextContent("idle|no-session");
    expect(setGameAudioBlocked).toHaveBeenLastCalledWith(false);

    act(() => controlRef.current!.launchSelected());
    expect(playGameStart).toHaveBeenCalledTimes(1);
    expect(pauseBgm).toHaveBeenCalledTimes(1);
    expect(stopThemeAudio).toHaveBeenCalledTimes(1);
    expect(setGameAudioBlocked).toHaveBeenLastCalledWith(true);
    expect(onLaunchGame).not.toHaveBeenCalled();
    expect(screen.getByTestId("state")).toHaveTextContent(
      "launch:astro-bot|no-session",
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Démarrage de Astro Bot",
    );
    expect(mocks.setAlwaysOnTopMock).toHaveBeenCalledWith(true);
    expect(mocks.listeners.has("games-updated")).toBe(true);
    expect(mocks.listeners.has("game-session-ended")).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1799);
    });
    expect(onLaunchGame).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onLaunchGame).toHaveBeenCalledTimes(1);
    expect(onLaunchGame).toHaveBeenCalledWith(ASTRO.id);
    expect(screen.getByTestId("state")).toHaveTextContent(
      "launch:astro-bot|no-session",
    );
    expect(setGamepadSuspended).not.toHaveBeenCalledWith(true);

    // Plafond absolu : le splash se retire et la session reste suivie.
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(screen.getByTestId("state")).toHaveTextContent(
      "idle|session",
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(setGamepadSuspended).toHaveBeenCalledWith(true);
    expect(mocks.setAlwaysOnTopMock).toHaveBeenLastCalledWith(false);
    expect(setGameAudioBlocked).toHaveBeenLastCalledWith(true);
  });

  it("bloque deux lancements immédiats avant le prochain rendu", () => {
    const { controlRef, onLaunchGame } = renderSession();
    act(() => {
      controlRef.current!.launchSelected();
      controlRef.current!.launchSelected();
    });
    expect(playGameStart).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(onLaunchGame).toHaveBeenCalledTimes(1);
    expect(onLaunchGame).toHaveBeenCalledWith(ASTRO.id);
  });

  it("utilise l'action de lancement la plus récente au timeout", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { controlRef, rerenderSession } = renderSession({
      onLaunchGame: first,
    });
    act(() => controlRef.current!.launchSelected());
    rerenderSession({ onLaunchGame: second });
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith(ASTRO.id);
  });

  it("annule le splash avant le lancement sans créer de session", () => {
    const { controlRef, onLaunchGame } = renderSession();
    act(() => controlRef.current!.launchSelected());
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => controlRef.current!.cancelSplash());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByTestId("state")).toHaveTextContent("idle|no-session");
    expect(resumeBgm).toHaveBeenCalledTimes(1);
    expect(setGamepadSuspended).not.toHaveBeenCalled();
    expect(mocks.setAlwaysOnTopMock).toHaveBeenLastCalledWith(false);
    expect(setGameAudioBlocked).toHaveBeenLastCalledWith(false);

    // Le verrou est libéré : avancer jusqu'au délai ne lance rien...
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onLaunchGame).not.toHaveBeenCalled();
    // ... et un nouveau lancement reste possible.
    act(() => controlRef.current!.launchSelected());
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("annule le splash après invocation sans arrêter la session", () => {
    const { controlRef, onLaunchGame } = renderSession();
    act(() => controlRef.current!.launchSelected());
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(onLaunchGame).toHaveBeenCalledTimes(1);
    act(() => controlRef.current!.cancelSplash());
    expect(onLaunchGame).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByTestId("state")).toHaveTextContent("idle|session");
    expect(resumeBgm).not.toHaveBeenCalled();
    expect(setGamepadSuspended).toHaveBeenCalledWith(true);
    expect(mocks.setAlwaysOnTopMock).toHaveBeenLastCalledWith(false);
  });

  it("ferme le splash au blur et lance immédiatement le jeu", () => {
    const { controlRef, onLaunchGame } = renderSession();
    act(() => controlRef.current!.launchSelected());
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(onLaunchGame).toHaveBeenCalledTimes(1);
    expect(onLaunchGame).toHaveBeenCalledWith(ASTRO.id);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByTestId("state")).toHaveTextContent("idle|session");
    expect(setGamepadSuspended).toHaveBeenCalledWith(true);
    expect(mocks.setAlwaysOnTopMock).toHaveBeenLastCalledWith(false);
  });

  it("réagit à la perte de focus Tauri", () => {
    const { controlRef, onLaunchGame } = renderSession();
    act(() => controlRef.current!.launchSelected());
    expect(mocks.focusCallbacks.length).toBeGreaterThan(0);
    act(() => {
      mocks.focusCallbacks[0]({ payload: false });
    });
    expect(onLaunchGame).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByTestId("state")).toHaveTextContent("idle|session");
  });

  it("nettoie un lancement en échec et autorise une nouvelle tentative", async () => {
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const onLaunchGame = vi.fn(() => Promise.reject(new Error("boom")));
    const { controlRef } = renderSession({ onLaunchGame });
    act(() => controlRef.current!.launchSelected());
    await act(async () => {
      vi.advanceTimersByTime(1800);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onLaunchGame).toHaveBeenCalledTimes(1);
    expect(onLaunchGame).toHaveBeenCalledWith(ASTRO.id);
    expect(consoleSpy).toHaveBeenCalled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByTestId("state")).toHaveTextContent("idle|no-session");
    expect(setGamepadSuspended).toHaveBeenCalledWith(false);
    expect(resumeBgm).toHaveBeenCalledTimes(1);
    expect(mocks.setAlwaysOnTopMock).toHaveBeenLastCalledWith(false);

    act(() => controlRef.current!.launchSelected());
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("nettoie le splash et les abonnements au démontage", async () => {
    const { controlRef, onLaunchGame, unmount } = renderSession();
    act(() => controlRef.current!.launchSelected());
    expect(mocks.setAlwaysOnTopMock).toHaveBeenCalledWith(true);
    unmount();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mocks.setAlwaysOnTopMock).toHaveBeenLastCalledWith(false);
    expect(setGameAudioBlocked).toHaveBeenLastCalledWith(false);
    expect(mocks.unlistenMocks).toHaveLength(2);
    for (const stop of mocks.unlistenMocks) expect(stop).toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(onLaunchGame).not.toHaveBeenCalled();
  });

  it("ne lance jamais une tuile permanente et respecte les verrous", () => {
    const store = renderSession({ selectedGame: STORE });
    act(() => store.controlRef.current!.launchSelected());
    expect(store.onLaunchGame).not.toHaveBeenCalled();
    expect(playGameStart).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    store.unmount();

    const library = renderSession({ selectedGame: LIBRARY });
    act(() => library.controlRef.current!.launchSelected());
    expect(library.onLaunchGame).not.toHaveBeenCalled();
    expect(playGameStart).not.toHaveBeenCalled();
    library.unmount();

    const empty = renderSession({ selectedGame: null });
    act(() => empty.controlRef.current!.launchSelected());
    expect(empty.onLaunchGame).not.toHaveBeenCalled();
    expect(playGameStart).not.toHaveBeenCalled();
    empty.unmount();

    const busy = renderSession({ busy: true });
    act(() => busy.controlRef.current!.launchSelected());
    act(() => busy.controlRef.current!.launchFromLibrary(ASTRO));
    expect(busy.onLaunchGame).not.toHaveBeenCalled();
    expect(playGameStart).not.toHaveBeenCalled();
    expect(busy.onCloseLibrary).not.toHaveBeenCalled();
    busy.unmount();

    const permanent = renderSession();
    act(() => permanent.controlRef.current!.launchFromLibrary(STORE));
    expect(permanent.onCloseLibrary).not.toHaveBeenCalled();
    expect(permanent.onLaunchGame).not.toHaveBeenCalled();
    expect(playGameStart).not.toHaveBeenCalled();
  });

  it("lance depuis la Bibliothèque après 1800 ms", () => {
    const { controlRef, onCloseLibrary, onLaunchGame } = renderSession();
    act(() => controlRef.current!.launchFromLibrary(ASTRO));
    expect(onCloseLibrary).toHaveBeenCalledTimes(1);
    expect(playGameStart).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("state")).toHaveTextContent(
      "launch:astro-bot|no-session",
    );
    act(() => {
      vi.advanceTimersByTime(1799);
    });
    expect(onLaunchGame).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onLaunchGame).toHaveBeenCalledWith("astro-bot");
  });

  it("réactive le launcher quand les processus du jeu sont terminés", () => {
    const onGamesUpdated = vi.fn();
    const { controlRef } = renderSession({ onGamesUpdated });
    act(() => controlRef.current!.launchSelected());
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.getByTestId("state")).toHaveTextContent("idle|session");

    const updated = mocks.listeners.get("games-updated")!;
    const refreshed = { ...ASTRO, playtime_seconds: 120 };
    act(() => {
      updated({ payload: [refreshed] });
    });
    expect(onGamesUpdated).toHaveBeenCalledWith([refreshed]);
    expect(screen.getByTestId("state")).toHaveTextContent("idle|no-session");
    expect(resumeBgm).toHaveBeenCalled();
    expect(setGamepadSuspended).toHaveBeenLastCalledWith(false);

    // Payload sans liste : le parent doit rafraîchir depuis Rust.
    act(() => {
      updated({ payload: "invalide" });
    });
    expect(onGamesUpdated).toHaveBeenLastCalledWith(null);
  });

  it("termine la session, notifie le temps de jeu et reflète le total", () => {
    const resolveGame = vi.fn(() => ASTRO);
    const onPlaytimeUpdated = vi.fn();
    const { controlRef } = renderSession({ resolveGame, onPlaytimeUpdated });
    act(() => controlRef.current!.launchSelected());
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.getByTestId("state")).toHaveTextContent("idle|session");

    const ended = mocks.listeners.get("game-session-ended")!;
    act(() => {
      ended({
        payload: {
          gameId: "astro-bot",
          durationSeconds: 5400,
          totalPlaytimeSeconds: 7200,
          lastPlayed: 123,
        },
      });
    });
    expect(resolveGame).toHaveBeenCalledWith("astro-bot");
    expect(onPlaytimeUpdated).toHaveBeenCalledWith({
      ...ASTRO,
      playtime_seconds: 7200,
      last_played: 123,
    });
    expect(notify).toHaveBeenCalledWith({
      icon: "playtime",
      title: "Session terminée",
      subtitle: "Astro Bot · 1,5 h jouées",
    });
    expect(screen.getByTestId("state")).toHaveTextContent("idle|no-session");
    expect(resumeBgm).toHaveBeenCalled();
    expect(setGamepadSuspended).toHaveBeenLastCalledWith(false);
    expect(setGameAudioBlocked).toHaveBeenLastCalledWith(false);
  });

  it("notifie un démarrage en échec et ignore une durée nulle", () => {
    const onPlaytimeUpdated = vi.fn();
    renderSession({ onPlaytimeUpdated });
    const ended = mocks.listeners.get("game-session-ended")!;
    act(() => {
      ended({ payload: {} });
    });
    expect(notify).not.toHaveBeenCalled();

    act(() => {
      ended({
        payload: {
          gameId: "astro-bot",
          durationSeconds: 0,
          exitCode: null,
          crashed: true,
        },
      });
    });
    expect(notify).toHaveBeenCalledWith({
      icon: "game",
      title: "Le jeu n'a pas pu démarrer correctement",
      subtitle: "Code d'erreur : inconnu",
    });
    expect(onPlaytimeUpdated).not.toHaveBeenCalled();
  });
});
