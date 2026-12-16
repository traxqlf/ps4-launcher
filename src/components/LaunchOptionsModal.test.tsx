import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LaunchOptionsModal } from "./LaunchOptionsModal";
import type { Game } from "../types";
import {
  playBack,
  playConfirm,
  playDialogYes,
  playError,
  playNav,
} from "../utils/ps4Audio";

const { invokeMock, notifyMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  notifyMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("./Ps4Notification", () => ({ notify: notifyMock }));
vi.mock("../utils/ps4Audio", () => ({
  playBack: vi.fn(),
  playConfirm: vi.fn(),
  playDialogYes: vi.fn(),
  playError: vi.fn(),
  playNav: vi.fn(),
}));

const baseGame: Game = {
  id: "astro",
  title: "Astro Bot",
  exe_path: "C:\\Games\\Astro\\astro.exe",
  steam_appid: "123",
  cover_url: null,
  bg_url: null,
  last_played: null,
  playtime_seconds: 0,
  launch_options: "-dx11",
};

const themedGame: Game = {
  ...baseGame,
  themeAudioPath: "C:\\Themes\\astro.mp3",
};

function renderModal(overrides: Record<string, unknown> = {}) {
  const props = {
    game: baseGame,
    onClose: vi.fn(),
    onGamesUpdated: vi.fn(),
    onThemeState: vi.fn(),
    themePaused: false,
    ...overrides,
  };
  const view = render(<LaunchOptionsModal {...props} />);
  return { ...props, unmount: view.unmount };
}

beforeEach(() => {
  invokeMock.mockReset();
  notifyMock.mockReset();
  vi.mocked(playBack).mockClear();
  vi.mocked(playConfirm).mockClear();
  vi.mocked(playDialogYes).mockClear();
  vi.mocked(playError).mockClear();
  vi.mocked(playNav).mockClear();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

describe("LaunchOptionsModal", () => {
  it("affiche le jeu, ses arguments et le statut de la bande-son", () => {
    const { unmount } = render(
      <LaunchOptionsModal
        game={baseGame}
        onClose={vi.fn()}
        onGamesUpdated={vi.fn()}
        onThemeState={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("dialog", { name: "Options de lancement et emplacement" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Astro Bot")).toBeInTheDocument();
    expect(screen.getByLabelText("Arguments passés à l'exécutable")).toHaveValue(
      "-dx11",
    );
    expect(
      screen.getByText("Aucune bande-son validée — thème PS4 par défaut"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Supprimer la musique" }),
    ).not.toBeInTheDocument();
    unmount();

    render(
      <LaunchOptionsModal
        game={themedGame}
        onClose={vi.fn()}
        onGamesUpdated={vi.fn()}
        onThemeState={vi.fn()}
      />,
    );
    expect(
      screen.getByText("Bande-son : piste officielle validée"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Supprimer la musique" }),
    ).toBeInTheDocument();
  });

  it("enregistre les arguments avec Entrée et transmet la liste mise à jour", async () => {
    const updated = { ...baseGame, launch_options: "-windowed -novid" };
    invokeMock.mockResolvedValue([updated]);
    const props = renderModal();

    const input = screen.getByLabelText("Arguments passés à l'exécutable");
    fireEvent.change(input, { target: { value: "-windowed -novid" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("update_launch_options", {
        id: "astro",
        launchOptions: "-windowed -novid",
      }),
    );
    expect(props.onGamesUpdated).toHaveBeenCalledWith([updated]);
    expect(playConfirm).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("affiche l'erreur du back et reste ouverte si l'enregistrement échoue", async () => {
    invokeMock.mockRejectedValue("disque plein");
    const props = renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(screen.getByText("disque plein")).toBeInTheDocument());
    expect(playError).toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("copie le chemin de l'exécutable et affiche la confirmation", async () => {
    renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Copier" }));

    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "C:\\Games\\Astro\\astro.exe",
      ),
    );
    expect(playDialogYes).toHaveBeenCalled();
    expect(
      await screen.findByRole("button", { name: "Copié ✓" }),
    ).toBeInTheDocument();
  });

  it("régénère puis supprime la musique de thème", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "clear_game_theme") {
        return Promise.resolve([{ ...themedGame, themeAudioPath: null }]);
      }
      if (command === "fetch_game_theme_auto") {
        return Promise.resolve("C:\\Themes\\nouveau.mp3");
      }
      if (command === "set_game_theme_audio") {
        return Promise.resolve([
          { ...themedGame, themeAudioPath: "C:\\Themes\\nouveau.mp3" },
        ]);
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    const props = renderModal({ game: themedGame });

    fireEvent.click(screen.getByRole("button", { name: "Régénérer la musique" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("set_game_theme_audio", {
        gameId: "astro",
        themeAudioPath: "C:\\Themes\\nouveau.mp3",
      }),
    );
    expect(invokeMock).toHaveBeenCalledWith("fetch_game_theme_auto", {
      gameId: "astro",
      gameTitle: "Astro Bot",
    });
    expect(props.onThemeState).toHaveBeenNthCalledWith(
      1,
      "astro",
      "search-start",
    );
    expect(props.onThemeState).toHaveBeenNthCalledWith(
      2,
      "astro",
      "search-validated",
    );
    expect(props.onGamesUpdated).toHaveBeenCalled();
    expect(
      await screen.findByText("Bande-son : piste officielle validée"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Supprimer la musique" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Supprimer la musique" }),
      ).not.toBeInTheDocument(),
    );
    expect(props.onThemeState).toHaveBeenCalledWith("astro", "delete-start");
    expect(props.onThemeState).toHaveBeenCalledWith("astro", "blocked");
    expect(
      screen.getByText("Aucune bande-son validée — thème PS4 par défaut"),
    ).toBeInTheDocument();
    expect(playConfirm).toHaveBeenCalledTimes(2);
  });

  it("signale une recherche suspendue pendant une session de jeu", async () => {
    const props = renderModal({ themePaused: true });

    fireEvent.click(screen.getByRole("button", { name: "Régénérer la musique" }));

    expect(
      await screen.findByText("Recherche suspendue pendant une session de jeu."),
    ).toBeInTheDocument();
    expect(invokeMock).not.toHaveBeenCalled();
    expect(props.onThemeState).not.toHaveBeenCalled();
  });

  it("navigue au clavier et ferme avec Échap ou Rond sans enregistrer", () => {
    const props = renderModal();

    const input = screen.getByLabelText("Arguments passés à l'exécutable");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const copy = screen.getByRole("button", { name: "Copier" });
    expect(copy).toHaveFocus();
    expect(playNav).toHaveBeenCalled();

    fireEvent.keyDown(copy, { key: "ArrowDown" });
    expect(screen.getByRole("button", { name: "Enregistrer" })).toHaveFocus();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(playBack).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(invokeMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it("répond aux boutons Croix et Rond de la manette", async () => {
    const pad = {
      connected: true,
      axes: [0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
    };
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      writable: true,
      value: vi.fn(() => [pad]),
    });
    const props = renderModal();
    const masked = (
      navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] }
    ).getGamepads;
    expect(masked?.()).toEqual([]);

    pad.buttons[0].pressed = true;
    await waitFor(() => expect(playConfirm).toHaveBeenCalled());
    pad.buttons[0].pressed = false;

    pad.buttons[1].pressed = true;
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
    pad.buttons[1].pressed = false;
    props.unmount();

    await waitFor(
      () =>
        expect(
          (navigator as Navigator & { getGamepads?: unknown }).getGamepads,
        ).toBeUndefined(),
      { timeout: 2000 },
    );
  });
});
