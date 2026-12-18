import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import {
  Ps4HomeModals,
  type Ps4HomeModalsProps,
} from "./Ps4HomeModals";
import type { Game, UserProfile } from "../types";

const mocks = vi.hoisted(() => ({
  AudioPanel: vi.fn((_props: unknown) => null),
  QuickMenuHub: vi.fn((_props: unknown) => null),
  Ps4LibraryView: vi.fn((_props: unknown) => null),
  LaunchOptionsModal: vi.fn((_props: unknown) => null),
  TrophyModal: vi.fn((_props: unknown) => null),
  ProfileModal: vi.fn((_props: unknown) => null),
  Ps4UpdateNote: vi.fn((_props: unknown) => null),
}));

vi.mock("./AudioPanel", () => ({ AudioPanel: mocks.AudioPanel }));
vi.mock("./QuickMenuHub", () => ({ QuickMenuHub: mocks.QuickMenuHub }));
vi.mock("./Ps4LibraryView", () => ({
  Ps4LibraryView: mocks.Ps4LibraryView,
}));
vi.mock("./LaunchOptionsModal", () => ({
  LaunchOptionsModal: mocks.LaunchOptionsModal,
}));
vi.mock("./TrophyModal", () => ({ TrophyModal: mocks.TrophyModal }));
vi.mock("./ProfileModal", () => ({ ProfileModal: mocks.ProfileModal }));
vi.mock("./Ps4UpdateNote", () => ({ Ps4UpdateNote: mocks.Ps4UpdateNote }));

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
const PROFILE: UserProfile = {
  username: "Alex",
  bio: "En ligne",
  avatar_data_url: null,
  steamgriddb_api_key: "sgdb",
  steam_id: "7656",
  steam_api_key: "key",
};

type ModalsView = Ps4HomeModalsProps["modals"];

function makeModals(overrides: Partial<ModalsView> = {}): ModalsView {
  return {
    addOpen: false,
    trophiesOpen: false,
    trophiesTarget: null,
    profileOpen: false,
    audioOpen: false,
    optionsGame: null,
    libraryOpen: false,
    updateNoteOpen: false,
    updateNote: null,
    closeUpdateNote: vi.fn(),
    realGamepads: vi.fn(() => []),
    audioPanelRef: { current: { open: vi.fn(), close: vi.fn() } },
    quickHubRef: { current: { handlePsButton: vi.fn() } },
    closeTrophies: vi.fn(),
    closeProfile: vi.fn(),
    openLaunchOptions: vi.fn(),
    closeLaunchOptions: vi.fn(),
    openAudioPanel: vi.fn(),
    closeAudioPanel: vi.fn(),
    setAudioOpen: vi.fn(),
    setQuickOverlayOpen: vi.fn(),
    closeLibraryView: vi.fn(),
    ...overrides,
  };
}

function makeProps(
  overrides: Partial<Ps4HomeModalsProps> = {},
): Ps4HomeModalsProps {
  return {
    modals: makeModals(),
    ready: true,
    launchingGame: null,
    gameSessionActive: false,
    selected: GAME,
    ribbonGames: [GAME, OTHER],
    allGames: [GAME, OTHER],
    liveGames: {},
    profile: PROFILE,
    bgmMuted: false,
    enginePaused: false,
    onToggleBgm: vi.fn(),
    onLaunchSelected: vi.fn(),
    onQuit: vi.fn(),
    onLaunchFromLibrary: vi.fn(),
    onGamesUpdated: vi.fn(),
    onThemeState: vi.fn(),
    onProfileChange: vi.fn(),
    ...overrides,
  };
}

function propsOf(mock: unknown): Record<string, unknown> {
  const calls = (mock as { mock: { calls: unknown[][] } }).mock.calls;
  return calls[calls.length - 1][0] as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Ps4HomeModals", () => {
  it("branche le panneau audio et le menu rapide", () => {
    const modals = makeModals({ addOpen: true });
    const props = makeProps({ modals });
    render(<Ps4HomeModals {...props} />);

    expect(propsOf(mocks.AudioPanel)).toEqual({
      muted: false,
      onToggleMute: props.onToggleBgm,
      getGamepads: props.modals.realGamepads,
      onOpenChange: props.modals.setAudioOpen,
      controlRef: props.modals.audioPanelRef,
    });
    expect(propsOf(mocks.QuickMenuHub)).toEqual({
      ready: true,
      launchingGame: false,
      gameSessionActive: false,
      libraryOpen: false,
      addOpen: true,
      optionsOpen: false,
      trophiesOpen: false,
      profileOpen: false,
      audioOpen: false,
      selectedGame: GAME,
      username: "Alex",
      audioMuted: false,
      getGamepads: props.modals.realGamepads,
      onOpenAudio: props.modals.openAudioPanel,
      onCloseAudio: props.modals.closeAudioPanel,
      onLaunchSelected: props.onLaunchSelected,
      onQuit: props.onQuit,
      onOpenChange: props.modals.setQuickOverlayOpen,
      controlRef: props.modals.quickHubRef,
    });
  });

  it("utilise le nom « Joueur » sans profil", () => {
    const props = makeProps({ profile: null });
    render(<Ps4HomeModals {...props} />);
    expect(propsOf(mocks.QuickMenuHub).username).toBe("Joueur");
  });

  it("n'affiche aucune modale conditionnelle quand tout est fermé", () => {
    const props = makeProps();
    const { rerender } = render(<Ps4HomeModals {...props} />);
    expect(mocks.Ps4LibraryView).not.toHaveBeenCalled();
    expect(mocks.LaunchOptionsModal).not.toHaveBeenCalled();
    expect(mocks.TrophyModal).not.toHaveBeenCalled();
    expect(mocks.ProfileModal).not.toHaveBeenCalled();
    expect(mocks.Ps4UpdateNote).not.toHaveBeenCalled();

    const modals = makeModals({ trophiesOpen: true });
    rerender(
      <Ps4HomeModals
        {...props}
        modals={modals}
        selected={null}
      />,
    );
    expect(mocks.TrophyModal).not.toHaveBeenCalled();
  });

  it("affiche la Bibliothèque avec les visuels à jour et l'état de pause", () => {
    const liveOther = makeGame({ id: "other", title: "Autre jeu", playtime_seconds: 42 });
    const modals = makeModals({ libraryOpen: true });
    const props = makeProps({
      modals,
      allGames: [GAME, OTHER],
      liveGames: { other: liveOther },
    });
    const { rerender } = render(<Ps4HomeModals {...props} />);

    const library = propsOf(mocks.Ps4LibraryView);
    expect(library).toEqual({
      games: [GAME, liveOther],
      getGamepads: modals.realGamepads,
      paused: false,
      onClose: modals.closeLibraryView,
      onLaunch: props.onLaunchFromLibrary,
      onOptions: expect.any(Function),
    });
    (library.onOptions as (game: Game) => void)(OTHER);
    expect(modals.openLaunchOptions).toHaveBeenCalledWith(OTHER);

    rerender(
      <Ps4HomeModals
        {...props}
        launchingGame={GAME}
      />,
    );
    expect(propsOf(mocks.Ps4LibraryView).paused).toBe(true);

    rerender(
      <Ps4HomeModals
        {...props}
        modals={makeModals({ libraryOpen: true, optionsGame: GAME })}
      />,
    );
    expect(propsOf(mocks.Ps4LibraryView).paused).toBe(true);
  });

  it("affiche les options de lancement pour le jeu ciblé", () => {
    const modals = makeModals({ optionsGame: OTHER });
    const props = makeProps({ modals, enginePaused: true });
    render(<Ps4HomeModals {...props} />);

    expect(propsOf(mocks.LaunchOptionsModal)).toEqual({
      game: OTHER,
      onGamesUpdated: props.onGamesUpdated,
      onClose: modals.closeLaunchOptions,
      onThemeState: props.onThemeState,
      themePaused: true,
    });
  });

  it("affiche Trophées avec le jeu ciblé ou le jeu sélectionné", () => {
    const modals = makeModals({ trophiesOpen: true });
    const props = makeProps({ modals, selected: GAME });
    const { rerender } = render(<Ps4HomeModals {...props} />);
    expect(propsOf(mocks.TrophyModal)).toEqual({
      game: GAME,
      onClose: modals.closeTrophies,
    });

    const targeted = makeModals({
      trophiesOpen: true,
      trophiesTarget: OTHER,
    });
    rerender(
      <Ps4HomeModals
        {...props}
        modals={targeted}
        selected={GAME}
      />,
    );
    expect(propsOf(mocks.TrophyModal)).toEqual({
      game: OTHER,
      onClose: targeted.closeTrophies,
    });
  });

  it("affiche la note de mise à jour quand elle est ouverte", () => {
    const note = { version: "1.0.3", highlights: ["Nouveauté"] };
    const modals = makeModals({ updateNoteOpen: true, updateNote: note });
    render(<Ps4HomeModals {...makeProps({ modals })} />);

    expect(propsOf(mocks.Ps4UpdateNote)).toEqual({
      note,
      getGamepads: modals.realGamepads,
      onClose: modals.closeUpdateNote,
    });
  });

  it("affiche le Profil avec le profil réel ou son repli", () => {
    const modals = makeModals({ profileOpen: true });
    const props = makeProps({ modals, profile: null });
    const { rerender } = render(<Ps4HomeModals {...props} />);

    expect(propsOf(mocks.ProfileModal)).toEqual({
      profile: {
        username: "Thibault",
        bio: "En ligne",
        avatar_data_url: null,
        steamgriddb_api_key: "",
        steam_id: "",
        steam_api_key: "",
      },
      games: [GAME, OTHER],
      onProfileChange: props.onProfileChange,
      onClose: modals.closeProfile,
    });

    rerender(<Ps4HomeModals {...props} profile={PROFILE} />);
    expect(propsOf(mocks.ProfileModal)).toEqual({
      profile: PROFILE,
      games: [GAME, OTHER],
      onProfileChange: props.onProfileChange,
      onClose: modals.closeProfile,
    });
  });
});
