import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { Update } from "@tauri-apps/plugin-updater";
import type { Game } from "../types";
import { setInputMode } from "../hooks/useGamepad";
import { SystemUpdate } from "./SystemUpdate";

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  relaunch: vi.fn(),
  invoke: vi.fn(),
  playDialogYes: vi.fn(),
  playError: vi.fn(),
  playSystemMessage: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: mocks.check }));
vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: mocks.relaunch,
}));
vi.mock("../utils/ps4Audio", () => ({
  playDialogYes: mocks.playDialogYes,
  playError: mocks.playError,
  playSystemMessage: mocks.playSystemMessage,
}));

function fakeUpdate() {
  const download = vi.fn().mockResolvedValue(undefined);
  const install = vi.fn().mockResolvedValue(undefined);
  return {
    update: { download, install } as unknown as Update,
    download,
    install,
  };
}

function makeProps(
  overrides: Partial<{ launchingGame: Game | null; sessionActive: boolean }> = {},
) {
  return {
    launchingGameRef: {
      current: overrides.launchingGame ?? null,
    },
    gameSessionActiveRef: {
      current: overrides.sessionActive ?? false,
    },
  };
}

async function renderUpdate(
  props: ReturnType<typeof makeProps> = makeProps(),
) {
  let result!: ReturnType<typeof render>;
  await act(async () => {
    result = render(<SystemUpdate {...props} />);
  });
  return result;
}

beforeEach(() => {
  setInputMode("mouse");
  vi.useFakeTimers();
  vi.stubEnv("DEV", false);
  mocks.check.mockReset().mockResolvedValue(null);
  mocks.relaunch.mockReset().mockResolvedValue(undefined);
  mocks.invoke.mockReset().mockResolvedValue(undefined);
  mocks.playDialogYes.mockReset();
  mocks.playError.mockReset();
  mocks.playSystemMessage.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("SystemUpdate", () => {
  it("n'affiche rien quand aucune mise à jour n'est disponible", async () => {
    const { container } = await renderUpdate();
    expect(mocks.check).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
    expect(mocks.playSystemMessage).not.toHaveBeenCalled();
  });

  it("ne vérifie pas les mises à jour en développement", async () => {
    vi.stubEnv("DEV", true);
    const { container } = await renderUpdate();
    expect(mocks.check).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it("n'affiche rien et journalise l'échec quand la vérification échoue", async () => {
    const failure = new Error("hors ligne");
    mocks.check.mockRejectedValueOnce(failure);
    const { container } = await renderUpdate();
    expect(mocks.check).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(
      "[mise à jour] vérification impossible:",
      failure,
    );
    expect(container).toBeEmptyDOMElement();
    expect(mocks.playSystemMessage).not.toHaveBeenCalled();
  });

  it("affiche le bandeau puis installe automatiquement après 2,5 s", async () => {
    const { update, download, install } = fakeUpdate();
    mocks.check.mockResolvedValue(update);
    await renderUpdate();

    expect(
      screen.getByText("Mise à jour du logiciel système disponible"),
    ).toBeInTheDocument();
    expect(screen.getByText("Téléchargement automatique…")).toBeInTheDocument();
    expect(mocks.playSystemMessage).toHaveBeenCalledTimes(1);
    expect(download).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(2500);
    });
    expect(download).toHaveBeenCalledTimes(1);
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Installation en cours…")).toBeInTheDocument();
    expect(screen.getByRole("button")).toBeDisabled();
    expect(install).toHaveBeenCalledTimes(1);
    expect(mocks.relaunch).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith("ds4windows_shutdown");
  });

  it("arrête DS4Windows après le téléchargement et avant l'installation", async () => {
    const order: string[] = [];
    const download = vi.fn().mockImplementation(async () => {
      order.push("download");
    });
    const install = vi.fn().mockImplementation(async () => {
      order.push("install");
    });
    mocks.invoke.mockImplementation(async (command: string) => {
      order.push(`invoke:${command}`);
    });
    mocks.relaunch.mockImplementation(async () => {
      order.push("relaunch");
    });
    mocks.check.mockResolvedValue({ download, install } as unknown as Update);
    await renderUpdate();

    await act(async () => {
      vi.advanceTimersByTime(2500);
    });
    expect(order).toEqual([
      "download",
      "invoke:ds4windows_shutdown",
      "install",
      "relaunch",
    ]);
  });

  it("installe la mise à jour même si l'arrêt de DS4Windows échoue", async () => {
    const { update, install } = fakeUpdate();
    mocks.check.mockResolvedValue(update);
    mocks.invoke.mockRejectedValueOnce(new Error("commande indisponible"));
    await renderUpdate();

    await act(async () => {
      vi.advanceTimersByTime(2500);
    });
    expect(console.error).toHaveBeenCalledWith(
      "[mise à jour] arrêt de DS4Windows impossible:",
      expect.any(Error),
    );
    expect(install).toHaveBeenCalledTimes(1);
    expect(mocks.relaunch).toHaveBeenCalledTimes(1);
  });

  it("affiche l'échec et permet de réessayer au clic", async () => {
    const { update, download, install } = fakeUpdate();
    download.mockRejectedValueOnce(new Error("réseau indisponible"));
    mocks.check.mockResolvedValue(update);
    await renderUpdate();

    await act(async () => {
      vi.advanceTimersByTime(2500);
    });
    expect(
      screen.getByText("Échec de l'installation — cliquez pour réessayer"),
    ).toBeInTheDocument();
    expect(console.error).toHaveBeenCalledWith(
      "[mise à jour] installation impossible:",
      expect.any(Error),
    );
    expect(mocks.playError).toHaveBeenCalledTimes(1);
    expect(mocks.relaunch).not.toHaveBeenCalled();
    // Téléchargement raté : DS4Windows n'est pas arrêté.
    expect(mocks.invoke).not.toHaveBeenCalled();
    const button = screen.getByRole("button");
    expect(button).toBeEnabled();

    download.mockResolvedValueOnce(undefined);
    await act(async () => {
      fireEvent.click(button, { detail: 1 });
    });
    expect(download).toHaveBeenCalledTimes(2);
    expect(install).toHaveBeenCalledTimes(1);
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(2);
    expect(mocks.relaunch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Installation en cours…")).toBeInTheDocument();
  });

  it.each([
    ["un lancement en cours", { launchingGame: { id: "astro" } as Game }],
    ["une session de jeu active", { sessionActive: true }],
  ])("n'installe pas pendant %s", async (_label, overrides) => {
    const { update, download, install } = fakeUpdate();
    mocks.check.mockResolvedValue(update);
    await renderUpdate(makeProps(overrides));

    await act(async () => {
      vi.advanceTimersByTime(2500);
    });
    expect(download).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
    expect(screen.getByText("Téléchargement automatique…")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button"), { detail: 1 });
    });
    expect(download).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
    expect(mocks.playDialogYes).not.toHaveBeenCalled();
  });

  it("annule le timer d'installation au démontage", async () => {
    const { update, download } = fakeUpdate();
    mocks.check.mockResolvedValue(update);
    const { unmount } = await renderUpdate();
    expect(screen.getByText("Téléchargement automatique…")).toBeInTheDocument();

    unmount();
    await act(async () => {
      vi.advanceTimersByTime(2500);
    });
    expect(download).not.toHaveBeenCalled();
  });

  it("ignore une vérification qui se résout après le démontage", async () => {
    let resolveCheck!: (value: Update | null) => void;
    const { update, download } = fakeUpdate();
    mocks.check.mockReturnValueOnce(
      new Promise<Update | null>((resolve) => {
        resolveCheck = resolve;
      }),
    );
    const { unmount, container } = await renderUpdate();
    unmount();

    await act(async () => {
      resolveCheck(update);
      await Promise.resolve();
    });
    expect(container).toBeEmptyDOMElement();
    expect(mocks.playSystemMessage).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });
});
