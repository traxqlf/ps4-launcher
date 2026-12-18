import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { Ps4Home } from "./Ps4Home";
import type { Ps4Ribbon } from "./Ps4Ribbon";
import type { InfoDrawer } from "./InfoDrawer";
import type { FunctionBar } from "./FunctionBar";
import type { LaunchSession } from "./LaunchSession";
import type { LaunchOptionsModal } from "./LaunchOptionsModal";
import type { QuickMenuHub } from "./QuickMenuHub";
import type { TrophyToastQueue } from "./TrophyToastQueue";
import type { AudioPanel } from "./AudioPanel";
import type { SystemUpdate } from "./SystemUpdate";
import type { Ps4UpdateNote } from "./Ps4UpdateNote";
import type { TrophyReport } from "./trophyHelpers";
import {
  APP_VERSION,
  hasSeenUpdateNote,
  UPDATE_NOTE_STORAGE_KEY,
} from "../utils/releaseNotes";
import type { GamepadHandlers } from "../hooks/useGamepad";
import type { Game } from "../types";

const mocks = vi.hoisted(() => {
  const component = () => vi.fn((_props: unknown) => null);
  const stopThemeAudio = vi.fn();
  const handleThemeState = vi.fn();
  const setProfile = vi.fn();
  const profile = {
    username: "Alex",
    bio: "En ligne",
    avatar_data_url: null,
    steamgriddb_api_key: "",
    steam_id: "",
    steam_api_key: "",
  };
  return {
    invoke: vi.fn(),
    close: vi.fn(),
    openUrl: vi.fn(),
    maskGamepads: vi.fn(),
    useGamepad: vi.fn(),
    setGlobalGamepadLock: vi.fn(),
    useArtworkPreload: vi.fn(),
    useThemeMusic: vi.fn((_options: unknown) => ({
      stopThemeAudio,
      handleThemeState,
    })),
    useLauncherStatus: vi.fn((_options: unknown) => ({
      profile,
      setProfile,
      batteryLevel: 3,
      appHidden: false,
      enginePaused: false,
    })),
    stopThemeAudio,
    handleThemeState,
    setProfile,
    SystemUpdate: component(),
    Ps4UpdateNote: component(),
    InfoDrawer: component(),
    FunctionBar: component(),
    Ps4Ribbon: component(),
    Ps4Footer: component(),
    Ps4FlowBackground: component(),
    Ps4GameBackground: component(),
    Ps4ErrorNotification: component(),
    Ps4Hero: component(),
    TrophyToastQueue: component(),
    LaunchSession: component(),
    AudioPanel: component(),
    QuickMenuHub: component(),
    Ps4LibraryView: component(),
    LaunchOptionsModal: component(),
    TrophyModal: component(),
    ProfileModal: component(),
    isBgmMuted: vi.fn(() => false),
    toggleMuteBgm: vi.fn(() => true),
    playBack: vi.fn(),
    playConfirm: vi.fn(),
    playDialogYes: vi.fn(),
    playEnterMenu: vi.fn(),
    playError: vi.fn(),
    playNav: vi.fn(),
    playNotification: vi.fn(),
  };
});

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ close: mocks.close }),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: mocks.openUrl }));
vi.mock("../utils/ps4Audio", () => ({
  isBgmMuted: mocks.isBgmMuted,
  toggleMuteBgm: mocks.toggleMuteBgm,
  playBack: mocks.playBack,
  playConfirm: mocks.playConfirm,
  playDialogYes: mocks.playDialogYes,
  playEnterMenu: mocks.playEnterMenu,
  playError: mocks.playError,
  playNav: mocks.playNav,
  playNotification: mocks.playNotification,
}));
vi.mock("../hooks/useGamepad", () => ({
  useGamepad: mocks.useGamepad,
  setGlobalGamepadLock: mocks.setGlobalGamepadLock,
}));
vi.mock("../hooks/useThemeMusic", () => ({
  useThemeMusic: mocks.useThemeMusic,
}));
vi.mock("../hooks/useLauncherStatus", () => ({
  useLauncherStatus: mocks.useLauncherStatus,
}));
vi.mock("../hooks/useArtworkPreload", () => ({
  useArtworkPreload: mocks.useArtworkPreload,
}));
vi.mock("./SystemUpdate", () => ({ SystemUpdate: mocks.SystemUpdate }));
vi.mock("./Ps4UpdateNote", () => ({ Ps4UpdateNote: mocks.Ps4UpdateNote }));
vi.mock("./InfoDrawer", () => ({ InfoDrawer: mocks.InfoDrawer }));
vi.mock("./FunctionBar", () => ({ FunctionBar: mocks.FunctionBar }));
vi.mock("./Ps4Ribbon", () => ({ Ps4Ribbon: mocks.Ps4Ribbon }));
vi.mock("./Ps4Footer", () => ({ Ps4Footer: mocks.Ps4Footer }));
vi.mock("./Ps4FlowBackground", () => ({
  Ps4FlowBackground: mocks.Ps4FlowBackground,
}));
vi.mock("./Ps4GameBackground", () => ({
  Ps4GameBackground: mocks.Ps4GameBackground,
}));
vi.mock("./Ps4ErrorNotification", () => ({
  Ps4ErrorNotification: mocks.Ps4ErrorNotification,
}));
vi.mock("./Ps4Hero", () => ({ Ps4Hero: mocks.Ps4Hero }));
vi.mock("./TrophyToastQueue", () => ({
  TrophyToastQueue: mocks.TrophyToastQueue,
}));
vi.mock("./LaunchSession", () => ({
  LaunchSession: mocks.LaunchSession,
}));
vi.mock("./AudioPanel", () => ({ AudioPanel: mocks.AudioPanel }));
vi.mock("./QuickMenuHub", () => ({
  QuickMenuHub: mocks.QuickMenuHub,
}));
vi.mock("./Ps4LibraryView", () => ({
  Ps4LibraryView: mocks.Ps4LibraryView,
}));
vi.mock("./LaunchOptionsModal", () => ({
  LaunchOptionsModal: mocks.LaunchOptionsModal,
  maskGamepads: mocks.maskGamepads,
}));
vi.mock("./TrophyModal", () => ({ TrophyModal: mocks.TrophyModal }));
vi.mock("./ProfileModal", () => ({ ProfileModal: mocks.ProfileModal }));

const ALPHA: Game = {
  id: "alpha",
  title: "Alpha",
  exe_path: "C:\\Games\\Alpha\\alpha.exe",
  steam_appid: null,
  cover_url: null,
  bg_url: null,
  last_played: null,
  playtime_seconds: 10,
  launch_options: "",
};

const BETA: Game = {
  ...ALPHA,
  id: "beta",
  title: "Beta",
  playtime_seconds: 20,
};

type HomeProps = ComponentProps<typeof Ps4Home>;

function makeProps(overrides: Partial<HomeProps> = {}): HomeProps {
  return {
    games: [ALPHA, BETA],
    allGames: [ALPHA, BETA],
    addOpen: false,
    ready: true,
    selectedIndex: 0,
    pendingDeleteId: null,
    busy: false,
    error: null,
    onSelect: vi.fn(),
    onAdd: vi.fn(),
    onTogglePin: vi.fn(),
    onLaunchGame: vi.fn(),
    onRequestDelete: vi.fn(),
    onConfirmDelete: vi.fn(),
    onCancelDelete: vi.fn(),
    ...overrides,
  };
}

function lastProps<T>(mock: {
  mock: { calls: unknown[][] };
}): T {
  const calls = mock.mock.calls;
  return calls[calls.length - 1][0] as T;
}

function ribbonProps() {
  return lastProps<ComponentProps<typeof Ps4Ribbon>>(mocks.Ps4Ribbon);
}

function drawerProps() {
  return lastProps<ComponentProps<typeof InfoDrawer>>(mocks.InfoDrawer);
}

function barProps() {
  return lastProps<ComponentProps<typeof FunctionBar>>(mocks.FunctionBar);
}

function sessionProps() {
  return lastProps<ComponentProps<typeof LaunchSession>>(mocks.LaunchSession);
}

function handlers(): GamepadHandlers {
  const calls = mocks.useGamepad.mock.calls;
  return calls[calls.length - 1][0] as GamepadHandlers;
}

beforeEach(() => {
  vi.clearAllMocks();
  // Note de mise à jour déjà vue : les tests existants gardent l'accueil libre.
  window.localStorage.setItem(UPDATE_NOTE_STORAGE_KEY, APP_VERSION);
  mocks.invoke.mockResolvedValue([]);
  mocks.close.mockResolvedValue(undefined);
  mocks.openUrl.mockResolvedValue(undefined);
  mocks.isBgmMuted.mockReturnValue(false);
  mocks.toggleMuteBgm.mockReturnValue(true);
  mocks.useThemeMusic.mockImplementation(() => ({
    stopThemeAudio: mocks.stopThemeAudio,
    handleThemeState: mocks.handleThemeState,
  }));
});

describe("Ps4Home", () => {
  it("relie le ruban, les zones et le verrou global selon le niveau", () => {
    const props = makeProps();
    render(<Ps4Home {...props} />);

    const ribbon = ribbonProps();
    expect(ribbon.games).toEqual([ALPHA, BETA]);
    expect(ribbon.activeIndex).toBe(0);
    expect(ribbon.mode).toBe("ribbon");
    expect(ribbon.inputBlocked).toBe(false);
    expect(ribbon.onSelect).toBe(props.onSelect);

    const bar = barProps();
    expect(bar.active).toBe(false);
    expect(bar.inputBlocked).toBe(false);
    expect(bar.canOpenTrophies).toBe(false);
    expect(bar.busy).toBe(false);
    expect(bar.bgmMuted).toBe(false);
    expect(bar.profile?.username).toBe("Alex");
    expect(bar.batteryLevel).toBe(3);
    expect(bar.clockPaused).toBe(false);
    expect(bar.onAudio).toBe(
      lastProps<ComponentProps<typeof QuickMenuHub>>(mocks.QuickMenuHub)
        .onOpenAudio,
    );
    expect(
      lastProps<ComponentProps<typeof AudioPanel>>(mocks.AudioPanel).controlRef,
    ).toEqual({ current: null });

    expect(drawerProps().open).toBe(false);
    expect(drawerProps().game).toEqual(ALPHA);
    expect(drawerProps().canOpenTrophies).toBe(false);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(false);
    expect(handlers().onLeft).toBeUndefined();
    expect(handlers().onConfirm).toEqual(expect.any(Function));

    act(() => handlers().onUp?.());
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(ribbonProps().mode).toBe("system");
    expect(barProps().active).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(true);

    act(() => barProps().onProfile());
    expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
    expect(mocks.ProfileModal).toHaveBeenCalledTimes(1);
    expect(ribbonProps().inputBlocked).toBe(true);
    expect(
      lastProps<ComponentProps<typeof QuickMenuHub>>(mocks.QuickMenuHub)
        .profileOpen,
    ).toBe(true);
  });

  it("ouvre les options depuis le tiroir et libère les entrées à la fermeture", () => {
    render(<Ps4Home {...makeProps()} />);
    act(() => drawerProps().onOpenOptions());
    expect(mocks.maskGamepads).toHaveBeenCalledTimes(1);

    const options = lastProps<ComponentProps<typeof LaunchOptionsModal>>(
      mocks.LaunchOptionsModal,
    );
    expect(options.game).toEqual(ALPHA);
    expect(options.onThemeState).toBe(mocks.handleThemeState);
    expect(options.themePaused).toBe(false);
    expect(ribbonProps().inputBlocked).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(true);

    act(() => options.onClose());
    expect(mocks.LaunchOptionsModal).toHaveBeenCalledTimes(1);
    expect(ribbonProps().inputBlocked).toBe(false);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(false);
  });

  it("transmet les mises à jour de jeux et les temps de jeu au ruban", async () => {
    const props = makeProps();
    render(<Ps4Home {...props} />);
    expect(sessionProps().selectedGame).toEqual(ALPHA);
    expect(sessionProps().onLaunchGame).toBe(props.onLaunchGame);
    expect(sessionProps().stopThemeAudio).toBe(mocks.stopThemeAudio);

    act(() =>
      sessionProps().onPlaytimeUpdated({
        ...BETA,
        playtime_seconds: 99,
      }),
    );
    expect(ribbonProps().games[1].playtime_seconds).toBe(99);

    act(() =>
      sessionProps().onGamesUpdated([
        { ...ALPHA, title: "Alpha 2" },
        BETA,
      ]),
    );
    expect(ribbonProps().games[0].title).toBe("Alpha 2");
    expect(sessionProps().resolveGame("alpha")?.title).toBe("Alpha 2");
    expect(sessionProps().resolveGame("absent")).toBeNull();

    mocks.invoke.mockResolvedValueOnce([{ ...BETA, title: "Beta 3" }]);
    await act(async () => {
      sessionProps().onGamesUpdated(null);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mocks.invoke).toHaveBeenCalledWith("get_games");
    expect(ribbonProps().games[1].title).toBe("Beta 3");
  });

  it("traite Store et Bibliothèque dans la navigation, sans relayer vers LaunchSession", () => {
    const store: Game = {
      ...ALPHA,
      id: "playstation_store",
      title: "PlayStation Store",
    };
    const library: Game = {
      ...ALPHA,
      id: "library",
      title: "Bibliothèque",
    };
    const props = makeProps({
      games: [store, library],
      allGames: [store, library],
      selectedIndex: 0,
    });
    const { rerender } = render(<Ps4Home {...props} />);
    const launchSelected = vi.fn();
    sessionProps().controlRef!.current = {
      launchSelected,
      launchFromLibrary: vi.fn(),
      cancelSplash: vi.fn(),
    };

    act(() => handlers().onConfirm?.());
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
    expect(mocks.openUrl).toHaveBeenCalledWith("https://steamrip.com");
    expect(launchSelected).not.toHaveBeenCalled();
    expect(drawerProps().open).toBe(false);

    rerender(<Ps4Home {...props} selectedIndex={1} />);
    act(() => handlers().onConfirm?.());
    expect(mocks.playEnterMenu).toHaveBeenCalledTimes(1);
    expect(launchSelected).not.toHaveBeenCalled();
    expect(mocks.Ps4LibraryView).toHaveBeenCalled();
  });

  it("conserve les commandes manette et les relaie aux actions", () => {
    const props = makeProps({ selectedIndex: 1, pendingDeleteId: "beta" });
    render(<Ps4Home {...props} />);

    const launchSelected = vi.fn();
    sessionProps().controlRef!.current = {
      launchSelected,
      launchFromLibrary: vi.fn(),
      cancelSplash: vi.fn(),
    };

    expect(handlers().onR1).toEqual(expect.any(Function));
    act(() => handlers().onConfirm?.());
    expect(launchSelected).toHaveBeenCalledTimes(1);

    act(() => handlers().onL2?.());
    expect(mocks.playNav).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith(0);

    act(() => handlers().onBack?.());
    expect(mocks.playBack).toHaveBeenCalledTimes(1);
    expect(props.onCancelDelete).toHaveBeenCalledTimes(1);

    act(() => handlers().onOptions?.());
    expect(drawerProps().open).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(true);
  });

  it("synchronise les miroirs de lancement avec LaunchSession et le verrou", () => {
    const props = makeProps();
    render(<Ps4Home {...props} />);
    const cancelSplash = vi.fn();
    sessionProps().controlRef!.current = {
      launchSelected: vi.fn(),
      launchFromLibrary: vi.fn(),
      cancelSplash,
    };

    act(() => sessionProps().onStateChange(BETA, true));
    const systemUpdate = lastProps<ComponentProps<typeof SystemUpdate>>(
      mocks.SystemUpdate,
    );
    expect(systemUpdate.launchingGameRef.current).toBe(BETA);
    expect(systemUpdate.gameSessionActiveRef.current).toBe(true);
    expect(ribbonProps().inputBlocked).toBe(true);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(true);
    const quick = lastProps<ComponentProps<typeof QuickMenuHub>>(
      mocks.QuickMenuHub,
    );
    expect(quick.launchingGame).toBe(true);
    expect(quick.gameSessionActive).toBe(true);
    const statusCalls = mocks.useLauncherStatus.mock.calls;
    expect(statusCalls[statusCalls.length - 1][0]).toEqual({
      launching: true,
      gameSessionActive: true,
    });
    const themeCalls = mocks.useThemeMusic.mock.calls;
    const theme = themeCalls[themeCalls.length - 1][0] as {
      launchingGame: Game | null;
      gameSessionActive: boolean;
      launchingGameRef: { current: Game | null };
    };
    expect(theme.launchingGame).toBe(BETA);
    expect(theme.gameSessionActive).toBe(true);
    expect(theme.launchingGameRef.current).toBe(BETA);

    act(() => handlers().onBack?.());
    expect(cancelSplash).toHaveBeenCalledTimes(1);
    expect(props.onCancelDelete).not.toHaveBeenCalled();

    act(() => sessionProps().onStateChange(null, true));
    expect(systemUpdate.launchingGameRef.current).toBeNull();
    expect(systemUpdate.gameSessionActiveRef.current).toBe(true);
    expect(ribbonProps().inputBlocked).toBe(false);
    expect(mocks.setGlobalGamepadLock).toHaveBeenLastCalledWith(false);
    expect(
      lastProps<ComponentProps<typeof QuickMenuHub>>(mocks.QuickMenuHub)
        .launchingGame,
    ).toBe(false);
    expect(
      lastProps<ComponentProps<typeof QuickMenuHub>>(mocks.QuickMenuHub)
        .gameSessionActive,
    ).toBe(true);
    const latestStatus = mocks.useLauncherStatus.mock.calls;
    expect(latestStatus[latestStatus.length - 1][0]).toEqual({
      launching: false,
      gameSessionActive: true,
    });
    const latestTheme = mocks.useThemeMusic.mock.calls;
    const afterSplash = latestTheme[latestTheme.length - 1][0] as {
      launchingGame: Game | null;
      gameSessionActive: boolean;
      launchingGameRef: { current: Game | null };
    };
    expect(afterSplash.launchingGame).toBeNull();
    expect(afterSplash.gameSessionActive).toBe(true);
    expect(afterSplash.launchingGameRef.current).toBeNull();

    act(() => sessionProps().onStateChange(null, false));
    expect(systemUpdate.gameSessionActiveRef.current).toBe(false);
    expect(
      lastProps<ComponentProps<typeof QuickMenuHub>>(mocks.QuickMenuHub)
        .gameSessionActive,
    ).toBe(false);
  });

  it("transmet les rapports de trophées du bus au tiroir", () => {
    render(<Ps4Home {...makeProps()} />);
    const report: TrophyReport = {
      appid: "12345",
      progress: 50,
      unlocked: 1,
      total: 2,
      counts: { bronze: 1, silver: 0, gold: 0, platinum: 0 },
      trophies: [],
      offline: false,
    };
    const toastQueue = lastProps<ComponentProps<typeof TrophyToastQueue>>(
      mocks.TrophyToastQueue,
    );
    act(() => toastQueue.onTrophyReport({ gameId: "alpha", report }));
    expect(drawerProps().report).toBe(report);
  });

  it("affiche la note de mise à jour au lancement puis la ferme", () => {
    window.localStorage.removeItem(UPDATE_NOTE_STORAGE_KEY);
    render(<Ps4Home {...makeProps()} />);

    const updateNote = lastProps<ComponentProps<typeof Ps4UpdateNote>>(
      mocks.Ps4UpdateNote,
    );
    expect(updateNote.note?.version).toBe(APP_VERSION);
    expect(updateNote.onClose).toEqual(expect.any(Function));
    expect(ribbonProps().inputBlocked).toBe(true);

    act(() => updateNote.onClose());
    expect(hasSeenUpdateNote(APP_VERSION)).toBe(true);
    expect(mocks.Ps4UpdateNote).toHaveBeenCalledTimes(1);
  });

  it("efface puis recharge le rapport après un rafraîchissement de jaquette", async () => {
    const steamGame: Game = {
      ...ALPHA,
      id: "steam",
      title: "Steam",
      steam_appid: "12345",
    };
    const initial: TrophyReport = {
      appid: "12345",
      progress: 50,
      unlocked: 1,
      total: 2,
      counts: { bronze: 1, silver: 0, gold: 0, platinum: 0 },
      trophies: [],
      offline: false,
    };
    const refreshed: TrophyReport = { ...initial, unlocked: 2 };
    render(
      <Ps4Home
        {...makeProps({ games: [steamGame], allGames: [steamGame] })}
      />,
    );

    const toastQueue = lastProps<ComponentProps<typeof TrophyToastQueue>>(
      mocks.TrophyToastQueue,
    );
    act(() =>
      toastQueue.onTrophyReport({ gameId: steamGame.id, report: initial }),
    );
    expect(drawerProps().report).toBe(initial);

    act(() => handlers().onOptions?.());
    expect(drawerProps().open).toBe(true);
    expect(mocks.invoke).not.toHaveBeenCalledWith(
      "get_game_trophies",
      expect.anything(),
    );

    mocks.invoke
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(refreshed);
    await act(async () => {
      drawerProps().onRefreshArtwork();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mocks.invoke).toHaveBeenNthCalledWith(1, "fetch_game_artwork", {
      gameId: steamGame.id,
    });
    expect(mocks.invoke).toHaveBeenNthCalledWith(2, "get_game_trophies", {
      steamAppid: "12345",
    });
    expect(drawerProps().report).toBe(refreshed);
  });
});
