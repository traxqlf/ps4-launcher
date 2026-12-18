import { isPermanentTile } from "../utils/permanentTiles";
import { LaunchSession } from "./LaunchSession";
import { TrophyToastQueue } from "./TrophyToastQueue";
import { SystemUpdate } from "./SystemUpdate";
import { InfoDrawer } from "./InfoDrawer";
import { FunctionBar } from "./FunctionBar";
import { Ps4Ribbon } from "./Ps4Ribbon";
import { Ps4Footer } from "./Ps4Footer";
import { Ps4HomeModals } from "./Ps4HomeModals";
import { Ps4FlowBackground } from "./Ps4FlowBackground";
import { Ps4GameBackground } from "./Ps4GameBackground";
import { Ps4ErrorNotification } from "./Ps4ErrorNotification";
import { Ps4Hero } from "./Ps4Hero";
import { useThemeMusic } from "../hooks/useThemeMusic";
import { useLauncherStatus } from "../hooks/useLauncherStatus";
import { useArtworkPreload } from "../hooks/useArtworkPreload";
import { useLocalError } from "../hooks/useLocalError";
import { useHomeActions } from "../hooks/useHomeActions";
import { useHomeGames } from "../hooks/useHomeGames";
import { useHomeModals } from "../hooks/useHomeModals";
import { useHomeNavigation } from "../hooks/useHomeNavigation";
import { useLaunchMirrors } from "../hooks/useLaunchMirrors";
import { useTrophyReports } from "../hooks/useTrophyReports";
import type { Game } from "../types";
import "../index.css";

interface Ps4HomeProps {
  games: Game[];
  /** Collection complète (la vue Bibliothèque dépasse les 12 tuiles du ruban). */
  allGames: Game[];
  /** Modale « Ajouter un jeu » : elle est rendue par App, au-dessus du ruban. */
  addOpen: boolean;
  /** Faux pendant les 500 ms de fondu du boot : aucune entrée n'est encore lue. */
  ready: boolean;
  /** Index brut détenu par App ; useHomeGames le borne et expose selected. */
  selectedIndex: number;
  pendingDeleteId: string | null;
  busy: boolean;
  error: string | null;
  /** Change l'index sélectionné dans App (clavier, manette et molette). */
  onSelect: (index: number) => void;
  onAdd: () => void;
  /** Épingle / désépingle un jeu en tête du ruban. */
  onTogglePin: (gameId: string) => void;
  /** Lance le jeu désigné par son identifiant (ruban ou Bibliothèque). */
  onLaunchGame: (gameId: string) => void | Promise<void>;
  onRequestDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}

export function Ps4Home({
  games,
  allGames,
  addOpen,
  ready,
  selectedIndex,
  pendingDeleteId,
  busy,
  error,
  onSelect,
  onAdd,
  onTogglePin,
  onLaunchGame,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: Ps4HomeProps) {
  const { localError, setLocalError } = useLocalError();
  const {
    liveGames,
    displayGames,
    activeIndex,
    selected,
    applyGamesList,
    handleGamesUpdated,
    resolveGame,
    applySessionPlaytime,
  } = useHomeGames({ games, selectedIndex });
  const {
    launchingGame,
    gameSessionActive,
    launchingGameRef,
    gameSessionActiveRef,
    launchSessionRef,
    handleLaunchState,
  } = useLaunchMirrors();

  const { profile, setProfile, batteryLevel, appHidden, enginePaused } =
    useLauncherStatus({
      launching: launchingGame !== null,
      gameSessionActive,
    });

  useArtworkPreload(displayGames);

  const modals = useHomeModals({
    selected,
    addOpen,
    ready,
    gameplayActive: launchingGame !== null || gameSessionActive,
  });
  const {
    audioOpen,
    canOpenTrophies,
    libraryOpen,
    modalGuard,
    modalOpen,
    quickHubRef,
    openTrophies,
    openProfile,
    openLaunchOptions,
    openAudioPanel,
    openLibraryView,
    closeLibraryView,
  } = modals;

  // La sélection brute appartient à App ; useHomeGames la borne et expose
  // activeIndex / selected. La navigation traite les tuiles permanentes et ne
  // relaie que les vrais jeux à LaunchSession, avec leur identifiant.
  const navigation = useHomeNavigation({
    ready,
    selected,
    displayGames,
    activeIndex,
    pendingDeleteId,
    launchingGame,
    libraryOpen,
    modalOpen,
    modalGuard,
    launchSessionRef,
    quickHubRef,
    onSelect,
    onCancelDelete,
    openProfile,
    openLibraryView,
  });
  const {
    level,
    setLevel,
    systemFocused,
    inputBlocked,
    headerRef,
    drawerRef,
    handleTileClick,
    backToRibbon,
    launchSelected,
    launchFromLibrary,
  } = navigation;

  const { selectedReport, handleTrophyReport, invalidateReport } =
    useTrophyReports({ level, selected, setLocalError });

  const selectedBackground = selected?.bg_url ?? null;
  const isOccludedByGameBg = Boolean(selectedBackground);

  // Tuile permanente : aucune action de modification ni de suppression.
  const selectedIsPermanent = isPermanentTile(selected);
  const {
    bgmMuted,
    refreshingArtwork,
    quitApplication,
    addGame,
    toggleBgm,
    togglePin,
    refreshArtwork,
  } = useHomeActions({
    selected,
    busy,
    onAdd,
    onTogglePin,
    onGamesRefreshed: applyGamesList,
    onReportInvalidated: invalidateReport,
    setLocalError,
  });

  const { stopThemeAudio, handleThemeState } = useThemeMusic({
    allGames,
    enginePaused,
    selectedGame: selected,
    level,
    audioOpen,
    bgmMuted,
    launchingGame,
    launchingGameRef,
    gameSessionActive,
    libraryOpen,
    isPermanent: isPermanentTile,
    onGamesUpdated: applyGamesList,
  });

  return (
    <div className="ps4-app relative h-screen w-screen select-none overflow-hidden text-white antialiased">
      {/* Fond Flow : monté une seule fois, jamais re-créé pendant la navigation. */}
      <Ps4FlowBackground paused={isOccludedByGameBg || appHidden} />

      <Ps4GameBackground
        backgroundUrl={selectedBackground}
        systemFocused={systemFocused}
      />

      <SystemUpdate
        launchingGameRef={launchingGameRef}
        gameSessionActiveRef={gameSessionActiveRef}
      />

      <div className="ps4-screen z-10">
        {/* Zone 1 — barre de fonctions */}
        <FunctionBar
          active={systemFocused}
          inputBlocked={inputBlocked}
          canOpenTrophies={canOpenTrophies}
          busy={busy}
          bgmMuted={bgmMuted}
          profile={profile}
          batteryLevel={batteryLevel}
          clockPaused={enginePaused}
          onTrophies={openTrophies}
          onAddGame={addGame}
          onProfile={openProfile}
          onAudio={openAudioPanel}
          onPower={() => {
            void quitApplication();
          }}
          onLeave={() => setLevel("ribbon")}
          controlRef={headerRef}
        />

        <main className="ps4-main">
          {/* Zone 2 — ruban principal */}
          <Ps4Ribbon
            games={displayGames}
            activeIndex={activeIndex}
            mode={level}
            inputBlocked={inputBlocked}
            onSelect={onSelect}
            onTileClick={handleTileClick}
          >
            <Ps4Hero
              game={selected}
              systemFocused={systemFocused}
              busy={busy}
              onLaunch={launchSelected}
            />
          </Ps4Ribbon>

          {/* Zone 3 — tiroir d'informations */}
          <InfoDrawer
            open={level === "info"}
            inputBlocked={inputBlocked}
            game={selected}
            report={selectedReport}
            canOpenTrophies={canOpenTrophies}
            busy={busy}
            refreshingArtwork={refreshingArtwork}
            permanent={isPermanentTile(selected)}
            confirming={
              selected !== null &&
              !isPermanentTile(selected) &&
              pendingDeleteId === selected.id
            }
            deletePending={pendingDeleteId !== null}
            controlRef={drawerRef}
            onClose={backToRibbon}
            onLaunch={launchSelected}
            onOpenTrophies={openTrophies}
            onOpenOptions={() => openLaunchOptions()}
            onRefreshArtwork={() => void refreshArtwork()}
            onTogglePin={togglePin}
            onRequestDelete={onRequestDelete}
            onConfirmDelete={onConfirmDelete}
            onCancelDelete={onCancelDelete}
          />
        </main>

        <Ps4Footer
          level={level}
          selectedIsPermanent={selectedIsPermanent}
        />

        <Ps4ErrorNotification error={error} localError={localError} />
      </div>

      <Ps4HomeModals
        modals={modals}
        ready={ready}
        launchingGame={launchingGame}
        gameSessionActive={gameSessionActive}
        selected={selected}
        ribbonGames={displayGames}
        allGames={allGames}
        liveGames={liveGames}
        profile={profile}
        bgmMuted={bgmMuted}
        enginePaused={enginePaused}
        onToggleBgm={toggleBgm}
        onLaunchSelected={launchSelected}
        onQuit={() => {
          void quitApplication();
        }}
        onLaunchFromLibrary={launchFromLibrary}
        onGamesUpdated={applyGamesList}
        onThemeState={handleThemeState}
        onProfileChange={setProfile}
      />

      <TrophyToastQueue
        ready={ready}
        onTrophyReport={handleTrophyReport}
      />

      <LaunchSession
        selectedGame={selected}
        busy={busy}
        onStateChange={handleLaunchState}
        onLaunchGame={onLaunchGame}
        onCloseLibrary={closeLibraryView}
        stopThemeAudio={stopThemeAudio}
        onGamesUpdated={handleGamesUpdated}
        resolveGame={resolveGame}
        onPlaytimeUpdated={applySessionPlaytime}
        controlRef={launchSessionRef}
      />
    </div>
  );
}
