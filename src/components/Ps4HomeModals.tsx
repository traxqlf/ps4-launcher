/* Composition des fenêtres posées sur l'accueil : panneau audio, menu rapide,
   Bibliothèque, options de lancement, Trophées et Profil. L'état des modales
   vit dans useHomeModals et les miroirs Audio / QuickMenu dans
   usePanelMirrors ; ce composant ne fait que brancher les props et les
   actions, sans aucune navigation propre. */

import { AudioPanel } from "./AudioPanel";
import { QuickMenuHub } from "./QuickMenuHub";
import { Ps4LibraryView } from "./Ps4LibraryView";
import { LaunchOptionsModal } from "./LaunchOptionsModal";
import { TrophyModal } from "./TrophyModal";
import { ProfileModal } from "./ProfileModal";
import { Ps4UpdateNote } from "./Ps4UpdateNote";
import type { HomeModals } from "../hooks/useHomeModals";
import type { ThemeQueueState } from "../hooks/useThemeMusic";
import type { Game, UserProfile } from "../types";

type HomeModalsView = Pick<
  HomeModals,
  | "addOpen"
  | "trophiesOpen"
  | "trophiesTarget"
  | "profileOpen"
  | "audioOpen"
  | "libraryOpen"
  | "optionsGame"
  | "updateNoteOpen"
  | "updateNote"
  | "closeUpdateNote"
  | "realGamepads"
  | "audioPanelRef"
  | "quickHubRef"
  | "setAudioOpen"
  | "openAudioPanel"
  | "closeAudioPanel"
  | "setQuickOverlayOpen"
  | "openLaunchOptions"
  | "closeLibraryView"
  | "closeLaunchOptions"
  | "closeTrophies"
  | "closeProfile"
>;

export interface Ps4HomeModalsProps {
  modals: HomeModalsView;
  ready: boolean;
  launchingGame: Game | null;
  gameSessionActive: boolean;
  selected: Game | null;
  /** Liste du ruban (jeux avec visuels rafraîchis), pour le Profil. */
  ribbonGames: Game[];
  allGames: Game[];
  liveGames: Record<string, Game>;
  profile: UserProfile | null;
  bgmMuted: boolean;
  enginePaused: boolean;
  onToggleBgm: () => void;
  onLaunchSelected: () => void;
  onQuit: () => void;
  onLaunchFromLibrary: (game: Game) => void;
  onGamesUpdated: (games: Game[]) => void;
  onThemeState: (gameId: string, state: ThemeQueueState) => void;
  onProfileChange: (profile: UserProfile) => void;
}

const DEFAULT_PROFILE: UserProfile = {
  username: "Thibault",
  bio: "En ligne",
  avatar_data_url: null,
  steamgriddb_api_key: "",
  steam_id: "",
  steam_api_key: "",
};

export function Ps4HomeModals({
  modals,
  ready,
  launchingGame,
  gameSessionActive,
  selected,
  ribbonGames,
  allGames,
  liveGames,
  profile,
  bgmMuted,
  enginePaused,
  onToggleBgm,
  onLaunchSelected,
  onQuit,
  onLaunchFromLibrary,
  onGamesUpdated,
  onThemeState,
  onProfileChange,
}: Ps4HomeModalsProps) {
  const trophiesGame = modals.trophiesTarget ?? selected;

  return (
    <>
      <AudioPanel
        muted={bgmMuted}
        onToggleMute={onToggleBgm}
        getGamepads={modals.realGamepads}
        onOpenChange={modals.setAudioOpen}
        controlRef={modals.audioPanelRef}
      />

      <QuickMenuHub
        ready={ready}
        launchingGame={launchingGame !== null}
        gameSessionActive={gameSessionActive}
        libraryOpen={modals.libraryOpen}
        addOpen={modals.addOpen}
        optionsOpen={modals.optionsGame !== null}
        trophiesOpen={modals.trophiesOpen}
        profileOpen={modals.profileOpen}
        audioOpen={modals.audioOpen}
        selectedGame={selected}
        username={profile?.username || "Joueur"}
        audioMuted={bgmMuted}
        getGamepads={modals.realGamepads}
        onOpenAudio={modals.openAudioPanel}
        onCloseAudio={modals.closeAudioPanel}
        onLaunchSelected={onLaunchSelected}
        onQuit={onQuit}
        onOpenChange={modals.setQuickOverlayOpen}
        controlRef={modals.quickHubRef}
      />

      {modals.libraryOpen ? (
        <Ps4LibraryView
          games={allGames.map((game) => liveGames[game.id] ?? game)}
          getGamepads={modals.realGamepads}
          paused={modals.optionsGame !== null || launchingGame !== null}
          onClose={modals.closeLibraryView}
          onLaunch={onLaunchFromLibrary}
          onOptions={(game) => modals.openLaunchOptions(game)}
        />
      ) : null}

      {modals.optionsGame ? (
        <LaunchOptionsModal
          game={modals.optionsGame}
          onGamesUpdated={onGamesUpdated}
          onClose={modals.closeLaunchOptions}
          onThemeState={onThemeState}
          themePaused={enginePaused}
        />
      ) : null}

      {modals.trophiesOpen && trophiesGame ? (
        <TrophyModal game={trophiesGame} onClose={modals.closeTrophies} />
      ) : null}

      {modals.profileOpen ? (
        <ProfileModal
          profile={profile ?? DEFAULT_PROFILE}
          games={ribbonGames}
          onProfileChange={onProfileChange}
          onClose={modals.closeProfile}
        />
      ) : null}

      {modals.updateNoteOpen && modals.updateNote ? (
        <Ps4UpdateNote
          note={modals.updateNote}
          getGamepads={modals.realGamepads}
          onClose={modals.closeUpdateNote}
        />
      ) : null}
    </>
  );
}
