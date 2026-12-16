import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { TrophyModal } from "./TrophyModal";
import type { Trophy, TrophyReport } from "./trophyHelpers";
import type { Game } from "../types";
import {
  playBack,
  playConfirm,
  playEnterMenu,
  playNav,
} from "../utils/ps4Audio";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("../utils/ps4Audio", () => ({
  playBack: vi.fn(),
  playConfirm: vi.fn(),
  playEnterMenu: vi.fn(),
  playNav: vi.fn(),
}));

function makeGame(overrides: Partial<Game> = {}): Game {
  return {
    id: "astro-bot",
    title: "Astro Bot",
    exe_path: "C:\\Games\\Astro\\astro.exe",
    steam_appid: "100",
    cover_url: null,
    bg_url: null,
    last_played: null,
    playtime_seconds: 0,
    launch_options: "",
    ...overrides,
  };
}

const ASTRO: Game = makeGame();
const OTHER: Game = makeGame({
  id: "other-game",
  title: "Autre Jeu",
  steam_appid: "200",
});
const THIRD: Game = makeGame({
  id: "third-game",
  title: "Troisième Jeu",
  steam_appid: "300",
});
const BROKEN: Game = makeGame({
  id: "broken",
  title: "Jeu Cassé",
  steam_appid: "broken",
});
const NO_STEAM: Game = makeGame({
  id: "no-steam",
  title: "Sans Steam",
  steam_appid: null,
});

function makeTrophy(id: string, overrides: Partial<Trophy> = {}): Trophy {
  return {
    id,
    name: `Trophée ${id}`,
    description: `Description ${id}`,
    percent: 20,
    rank: "bronze",
    unlocked: false,
    ...overrides,
  };
}

function makeReport(
  appid: string,
  trophies: Trophy[],
  overrides: Partial<TrophyReport> = {},
): TrophyReport {
  const unlocked = trophies.filter((trophy) => trophy.unlocked).length;
  return {
    appid,
    progress: trophies.length > 0 ? (unlocked / trophies.length) * 100 : 0,
    unlocked,
    total: trophies.length,
    counts: { bronze: trophies.length, silver: 0, gold: 0, platinum: 0 },
    trophies,
    offline: false,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

interface BackendOptions {
  games?: Game[] | (() => Promise<Game[]>);
  summary?: (appid: string) => TrophyReport;
  detail?: (appid: string) => TrophyReport | Promise<TrophyReport>;
  sync?: (gameId: string) => TrophyReport | Promise<TrophyReport>;
}

function mockBackend(options: BackendOptions = {}) {
  const games = options.games ?? [ASTRO];
  const summary =
    options.summary ?? ((appid: string) => makeReport(appid, []));
  const detail = options.detail ?? ((appid: string) => makeReport(appid, []));
  const sync = options.sync ?? ((gameId: string) => makeReport(gameId, []));
  invokeMock.mockImplementation(
    (
      command: string,
      args: { steamAppid?: string; gameId?: string; markNew?: boolean } = {},
    ) => {
      if (command === "get_games") {
        return typeof games === "function" ? games() : Promise.resolve(games);
      }
      if (command === "get_game_trophies") {
        const appid = String(args.steamAppid ?? "");
        return Promise.resolve(args.markNew ? detail(appid) : summary(appid));
      }
      if (command === "sync_game_trophies") {
        return Promise.resolve(sync(String(args.gameId ?? "")));
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    },
  );
}

function rowButton(text: string): HTMLButtonElement {
  const button = screen
    .getAllByText(text)
    .map((node) => node.closest("button"))
    .find((candidate): candidate is HTMLButtonElement => candidate !== null);
  if (!button) throw new Error(`Bouton introuvable : ${text}`);
  return button;
}

function spyCloseTimeout() {
  const realSetTimeout = window.setTimeout.bind(window) as (
    handler: TimerHandler,
    timeout?: number,
    ...args: unknown[]
  ) => number;
  let callback: (() => void) | null = null;
  const spy = vi.spyOn(window, "setTimeout").mockImplementation(((
    handler: TimerHandler,
    timeout?: number,
    ...args: unknown[]
  ) => {
    if (timeout === 320 && typeof handler === "function") {
      callback = handler as () => void;
      return 0;
    }
    return realSetTimeout(handler, timeout, ...args);
  }) as typeof window.setTimeout);
  return { spy, getCallback: () => callback };
}

function mockGamepads() {
  const pad = {
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
  };
  const readPads = vi.fn(() => [pad as unknown as Gamepad]);
  Object.defineProperty(navigator, "getGamepads", {
    configurable: true,
    writable: true,
    value: readPads,
  });
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrameId = 1;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = nextFrameId;
    nextFrameId += 1;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
  function runFrame(time: number) {
    const batch = Array.from(frames.values());
    frames.clear();
    act(() => {
      for (const callback of batch) callback(time);
    });
  }
  return { pad, readPads, runFrame };
}

const originalGamepads = Object.getOwnPropertyDescriptor(
  navigator,
  "getGamepads",
);

function restoreGamepads() {
  if (originalGamepads) {
    Object.defineProperty(navigator, "getGamepads", originalGamepads);
  } else {
    Reflect.deleteProperty(navigator, "getGamepads");
  }
}

beforeEach(() => {
  invokeMock.mockReset();
  vi.mocked(playBack).mockClear();
  vi.mocked(playConfirm).mockClear();
  vi.mocked(playEnterMenu).mockClear();
  vi.mocked(playNav).mockClear();
});

afterEach(() => {
  cleanup();
  restoreGamepads();
});

describe("TrophyModal", () => {
  it("charge les jeux, leurs progressions puis le rapport détaillé", async () => {
    const detail = deferred<TrophyReport>();
    const astroSummary = makeReport("100", [], {
      progress: 25,
      unlocked: 1,
      total: 4,
    });
    const otherSummary = makeReport("200", [], {
      progress: 50,
      unlocked: 1,
      total: 2,
    });
    mockBackend({
      games: [ASTRO, OTHER],
      summary: (appid) => (appid === "100" ? astroSummary : otherSummary),
      detail: () => detail.promise,
    });
    render(<TrophyModal game={ASTRO} onClose={vi.fn()} />);
    expect(
      screen.getByRole("dialog", { name: "Trophées" }),
    ).toBeInTheDocument();

    await waitFor(() =>
      expect(screen.getByText("Autre Jeu")).toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.getByText("1 / 4")).toBeInTheDocument());
    expect(invokeMock).toHaveBeenCalledWith("get_games");
    expect(invokeMock).toHaveBeenCalledWith("get_game_trophies", {
      steamAppid: "100",
      markNew: false,
    });
    expect(invokeMock).toHaveBeenCalledWith("get_game_trophies", {
      steamAppid: "200",
      markNew: false,
    });

    fireEvent.click(rowButton("Astro Bot"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("get_game_trophies", {
        steamAppid: "100",
        markNew: true,
      }),
    );
    expect(
      screen.getAllByText("Chargement des trophées…").length,
    ).toBeGreaterThan(0);

    const fullReport = makeReport(
      "100",
      [
        makeTrophy("first", {
          name: "First Steps",
          description: "Terminer le tutoriel.",
          unlocked: true,
        }),
        makeTrophy("second", {
          name: "Second Pas",
          description: "Finir le jeu.",
        }),
      ],
      { unlocked: 1, total: 2, progress: 50, offline: true },
    );
    await act(async () => {
      detail.resolve(fullReport);
      await detail.promise;
    });

    await waitFor(() =>
      expect(screen.getByText("First Steps")).toBeInTheDocument(),
    );
    expect(screen.getByText("Second Pas")).toBeInTheDocument();
    expect(
      screen.getByText("1 / 2 trophées · cache hors ligne"),
    ).toBeInTheDocument();
  });

  it("affiche les erreurs de chargement et refuse un jeu sans Steam AppID", async () => {
    mockBackend({
      games: [NO_STEAM, BROKEN],
      detail: (appid) =>
        appid === "broken"
          ? Promise.reject("steam en panne")
          : makeReport(appid, []),
    });
    render(<TrophyModal game={NO_STEAM} onClose={vi.fn()} />);

    await waitFor(() =>
      expect(rowButton("Sans Steam")).toHaveTextContent("Pas de trophées"),
    );
    fireEvent.click(rowButton("Sans Steam"));
    await waitFor(() =>
      expect(
        screen.getByText(
          "Steam AppID manquant. Lancez « Actualiser les jaquettes ».",
        ),
      ).toBeInTheDocument(),
    );
    expect(invokeMock).not.toHaveBeenCalledWith("get_game_trophies", {
      steamAppid: null,
      markNew: true,
    });

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.getByText("Jeu Cassé")).toBeInTheDocument(),
    );
    fireEvent.click(rowButton("Jeu Cassé"));
    await waitFor(() =>
      expect(screen.getByText("steam en panne")).toBeInTheDocument(),
    );
  });

  it("retombe sur le jeu ouvert si la bibliothèque est en erreur ou vide", async () => {
    let gamesCall = 0;
    mockBackend({
      games: () => {
        gamesCall += 1;
        return gamesCall === 1
          ? Promise.reject("bibliothèque indisponible")
          : Promise.resolve([]);
      },
      summary: (appid) =>
        makeReport(appid, [], { progress: 25, unlocked: 1, total: 4 }),
    });
    const onClose = vi.fn();
    const { rerender } = render(
      <TrophyModal game={ASTRO} onClose={onClose} />,
    );
    await waitFor(() =>
      expect(rowButton("Astro Bot")).toHaveTextContent("25,0 %"),
    );
    expect(screen.queryByText("Autre Jeu")).not.toBeInTheDocument();

    rerender(<TrophyModal game={OTHER} onClose={onClose} />);
    await waitFor(() =>
      expect(screen.getByText("Autre Jeu")).toBeInTheDocument(),
    );
    expect(screen.queryByText("Astro Bot")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(rowButton("Autre Jeu")).toHaveTextContent("25,0 %"),
    );
  });

  it("masque les trophées cachés, les révèle avec Carré et filtre la fenêtre rendue", async () => {
    const summary = makeReport("100", [], {
      progress: 25,
      unlocked: 1,
      total: 4,
    });
    const fullTrophies = [
      makeTrophy("secret", {
        name: "Secret Alpha",
        description: "Desc Alpha",
        hidden: true,
        unlocked: false,
      }),
      ...Array.from({ length: 19 }, (_, index) =>
        makeTrophy(`t${index + 1}`, {
          name: `Trophée ${index + 1}`,
          description: `Description ${index + 1}`,
          unlocked: index === 0,
        }),
      ),
    ];
    const fullReport = makeReport("100", fullTrophies, {
      unlocked: 1,
      total: 20,
      progress: 5,
    });
    mockBackend({
      summary: () => summary,
      detail: () => fullReport,
    });
    render(<TrophyModal game={ASTRO} onClose={vi.fn()} />);

    await waitFor(() =>
      expect(rowButton("Astro Bot")).toHaveTextContent("25,0 %"),
    );
    fireEvent.click(rowButton("Astro Bot"));
    await waitFor(() =>
      expect(screen.getByText("Trophée 1")).toBeInTheDocument(),
    );

    expect(screen.getByText("Trophée masqué")).toBeInTheDocument();
    expect(screen.queryByText("Secret Alpha")).not.toBeInTheDocument();
    expect(screen.getByText("Trophée 10")).toBeInTheDocument();
    expect(screen.queryByText("Trophée 11")).not.toBeInTheDocument();
    expect(screen.getByText("Afficher les informations")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "x" });
    expect(screen.getByText("Secret Alpha")).toBeInTheDocument();
    expect(screen.getByText("Desc Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Trophée masqué")).not.toBeInTheDocument();
    expect(screen.getByText("Masquer les informations")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "x", repeat: true });
    expect(screen.getByText("Secret Alpha")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "r" });
    expect(screen.getByText("Trophée masqué")).toBeInTheDocument();
    expect(screen.queryByText("Secret Alpha")).not.toBeInTheDocument();
    expect(screen.getByText("Afficher les informations")).toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: "Tab" });
    expect(screen.getByText("Secret Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Trophée masqué")).not.toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(3);

    fireEvent.keyDown(window, { key: "Tab" });
    expect(screen.getByText("Trophée masqué")).toBeInTheDocument();
    expect(screen.queryByText("Secret Alpha")).not.toBeInTheDocument();
    expect(playNav).toHaveBeenCalledTimes(4);

    for (let step = 0; step < 6; step += 1) {
      fireEvent.keyDown(window, { key: "ArrowDown" });
    }
    expect(rowButton("Trophée 6")).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("Trophée 1")).toBeInTheDocument();
    expect(screen.getByText("Trophée 16")).toBeInTheDocument();
    expect(screen.queryByText("Trophée 17")).not.toBeInTheDocument();
    expect(screen.queryByText("Trophée masqué")).not.toBeInTheDocument();
  });

  it("navigue au clavier entre les jeux, les trophées, les détails et le retour", async () => {
    const detailReport = makeReport(
      "200",
      [
        makeTrophy("first", {
          name: "First Steps",
          description: "Terminer le tutoriel.",
          unlocked: true,
        }),
        makeTrophy("second", {
          name: "Second Pas",
          description: "Finir le jeu.",
        }),
      ],
      { unlocked: 1, total: 2, progress: 50 },
    );
    mockBackend({
      games: [ASTRO, OTHER, THIRD],
      detail: () => detailReport,
    });
    const onClose = vi.fn();
    render(<TrophyModal game={ASTRO} onClose={onClose} />);
    await waitFor(() =>
      expect(screen.getByText("Autre Jeu")).toBeInTheDocument(),
    );
    expect(rowButton("Astro Bot")).toHaveAttribute("aria-current", "true");

    fireEvent.keyDown(window, { key: "ArrowDown", ctrlKey: true });
    expect(rowButton("Astro Bot")).toHaveAttribute("aria-current", "true");

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(rowButton("Autre Jeu")).toHaveAttribute("aria-current", "true");
    fireEvent.keyDown(window, { key: "s" });
    expect(rowButton("Troisième Jeu")).toHaveAttribute("aria-current", "true");
    fireEvent.keyDown(window, { key: "z" });
    expect(rowButton("Autre Jeu")).toHaveAttribute("aria-current", "true");
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(rowButton("Astro Bot")).toHaveAttribute("aria-current", "true");
    expect(playNav).toHaveBeenCalledTimes(4);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("get_game_trophies", {
        steamAppid: "200",
        markNew: true,
      }),
    );
    await waitFor(() =>
      expect(screen.getByText("First Steps")).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("heading", { name: "Autre Jeu" }),
    ).toBeInTheDocument();
    expect(playEnterMenu).toHaveBeenCalledTimes(1);
    expect(rowButton("First Steps")).toHaveAttribute("aria-current", "true");

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(rowButton("Second Pas")).toHaveAttribute("aria-current", "true");
    expect(playNav).toHaveBeenCalledTimes(6);

    fireEvent.keyDown(window, { key: "a" });
    expect(playConfirm).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("dialog", { name: "Détails du trophée Second Pas" }),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(rowButton("Second Pas")).toHaveAttribute("aria-current", "true");
    expect(playNav).toHaveBeenCalledTimes(6);

    fireEvent.keyDown(window, { key: "Backspace" });
    expect(
      screen.queryByRole("dialog", { name: "Détails du trophée Second Pas" }),
    ).not.toBeInTheDocument();
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("heading", { name: "Autre Jeu" }),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "b" });
    expect(
      screen.getByRole("heading", { name: "Trophées" }),
    ).toBeInTheDocument();
    expect(playBack).toHaveBeenCalledTimes(2);

    const closeTimeout = spyCloseTimeout();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(playBack).toHaveBeenCalledTimes(3);
    expect(closeTimeout.spy).toHaveBeenCalledWith(expect.any(Function), 320);
    expect(closeTimeout.getCallback()).not.toBeNull();
    act(() => closeTimeout.getCallback()?.());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("synchronise la bibliothèque avec Options et signale les échecs partiels", async () => {
    let failOther = true;
    const updatedAstro = makeReport("100", [], {
      unlocked: 2,
      total: 2,
      progress: 100,
    });
    const updatedOther = makeReport("200", [], {
      unlocked: 1,
      total: 1,
      progress: 100,
    });
    mockBackend({
      games: [ASTRO, OTHER],
      summary: (appid) =>
        makeReport(appid, [], { progress: 0, unlocked: 0, total: 2 }),
      sync: (gameId) => {
        if (gameId === ASTRO.id) return updatedAstro;
        if (failOther) return Promise.reject("hors ligne");
        return updatedOther;
      },
    });
    render(<TrophyModal game={ASTRO} onClose={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByText("Autre Jeu")).toBeInTheDocument(),
    );

    fireEvent.keyDown(window, { key: "y" });
    await waitFor(() =>
      expect(
        screen.getByText("1 synchronisé · 1 sans succès"),
      ).toBeInTheDocument(),
    );
    expect(invokeMock).toHaveBeenCalledWith("sync_game_trophies", {
      gameId: ASTRO.id,
    });
    expect(invokeMock).toHaveBeenCalledWith("sync_game_trophies", {
      gameId: OTHER.id,
    });
    expect(rowButton("Astro Bot")).toHaveTextContent("100,0 %");
    expect(playConfirm).toHaveBeenCalledTimes(1);

    failOther = false;
    fireEvent.keyDown(window, { key: "o" });
    await waitFor(() =>
      expect(screen.getByText("2 jeux synchronisés")).toBeInTheDocument(),
    );
    expect(playConfirm).toHaveBeenCalledTimes(2);
  });

  it("navigue à la manette (croix et stick), révèle, synchronise et restaure l'API", async () => {
    const detailReport = makeReport(
      "300",
      [
        makeTrophy("first", {
          name: "First Steps",
          description: "Terminer le tutoriel.",
          unlocked: true,
        }),
        makeTrophy("secret", {
          name: "Secret Trophy",
          description: "Caché.",
          hidden: true,
          unlocked: false,
        }),
      ],
      { unlocked: 1, total: 2, progress: 50 },
    );
    mockBackend({
      games: [ASTRO, OTHER, THIRD],
      detail: () => detailReport,
      sync: () => detailReport,
    });
    const { pad, readPads, runFrame } = mockGamepads();

    const { unmount } = render(
      <TrophyModal game={ASTRO} onClose={vi.fn()} />,
    );
    expect(
      (navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] })
        .getGamepads?.(),
    ).toEqual([]);

    await waitFor(() =>
      expect(screen.getByText("Troisième Jeu")).toBeInTheDocument(),
    );
    runFrame(900);
    pad.buttons[13].pressed = true;
    runFrame(1000);
    expect(rowButton("Autre Jeu")).toHaveAttribute("aria-current", "true");
    runFrame(1100);
    expect(rowButton("Autre Jeu")).toHaveAttribute("aria-current", "true");
    runFrame(1180);
    expect(rowButton("Troisième Jeu")).toHaveAttribute("aria-current", "true");
    pad.buttons[13].pressed = false;
    runFrame(1200);

    pad.buttons[0].pressed = true;
    runFrame(1400);
    pad.buttons[0].pressed = false;
    runFrame(1500);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("get_game_trophies", {
        steamAppid: "300",
        markNew: true,
      }),
    );
    await waitFor(() =>
      expect(screen.getByText("First Steps")).toBeInTheDocument(),
    );

    pad.axes[1] = 0.8;
    runFrame(1600);
    expect(screen.getByText("Trophée masqué")).toBeInTheDocument();
    expect(screen.queryByText("Secret Trophy")).not.toBeInTheDocument();
    pad.axes[1] = 0;
    runFrame(1700);

    pad.buttons[2].pressed = true;
    runFrame(1800);
    pad.buttons[2].pressed = false;
    runFrame(1900);
    expect(screen.getByText("Secret Trophy")).toBeInTheDocument();

    pad.buttons[3].pressed = true;
    runFrame(2000);
    pad.buttons[3].pressed = false;
    runFrame(2100);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("sync_game_trophies", {
        gameId: THIRD.id,
      }),
    );
    await waitFor(() =>
      expect(screen.getByText("1 / 2 trophées à jour")).toBeInTheDocument(),
    );

    pad.buttons[1].pressed = true;
    runFrame(2200);
    pad.buttons[1].pressed = false;
    runFrame(2300);
    expect(
      screen.getByRole("heading", { name: "Trophées" }),
    ).toBeInTheDocument();
    expect(playBack).toHaveBeenCalled();

    unmount();
    expect(navigator.getGamepads).toBe(readPads);
  });
});
