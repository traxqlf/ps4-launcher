/* Enchaînement du lancement d'un jeu et de la session : verrous synchrones,
   audio et miroir d'état. Les événements Tauri vivent dans
   useLaunchSessionEvents et le splash dans useLaunchSplash ; LaunchSession ne
   garde que le rendu de l'écran de démarrage. */

import { useEffect, useRef, useState } from "react";
import { setGameAudioBlocked } from "./useAudioGate";
import { setGamepadSuspended } from "./useGamepad";
import type { Game } from "../types";
import { formatPlaytime } from "../utils/formatPlaytime";
import { isPermanentTile } from "../utils/permanentTiles";
import { pauseBgm, playGameStart, resumeBgm } from "../utils/ps4Audio";
import { notify } from "../components/Ps4Notification";
import type { LaunchSessionProps } from "../components/LaunchSession";
import type { LaunchSessionState } from "./launchSession/types";
import { useLaunchSessionEvents } from "./launchSession/useLaunchSessionEvents";
import { useLaunchSplash } from "./launchSession/useLaunchSplash";

interface LaunchSessionController {
  launchingGame: Game | null;
}

export function useLaunchSession({
  selectedGame,
  busy,
  onStateChange,
  onLaunchGame,
  onCloseLibrary,
  stopThemeAudio,
  onGamesUpdated,
  resolveGame,
  onPlaytimeUpdated,
  controlRef,
}: LaunchSessionProps): LaunchSessionController {
  // L'état de cycle de vie appartient au hook ; le parent n'en garde qu'un
  // miroir pour son verrou global, le thème et les mises à jour.
  const [state, setState] = useState<LaunchSessionState>({
    launchingGame: null,
    gameSessionActive: false,
  });
  const stateRef = useRef(state);
  stateRef.current = state;

  // Verrou synchrone : l'état React n'est pas visible dans le handler suivant
  // (clavier, clic natif, manette). Ce ref empêche trois entrées simultanées
  // de préparer trois lancements du même exécutable.
  const isLaunchingRef = useRef(false);
  // Vrai dès que la commande Rust a réellement été déclenchée : un splash
  // annulé ou expiré ne doit pas libérer le verrou d'une session en cours.
  const launchInvokedRef = useRef(false);
  // Fermeture du splash courant : partagée par le timeout, la manette et Échap.
  const closeSplashRef = useRef<(() => void) | null>(null);
  // Action de lancement la plus récente : la tâche différée ne capture pas la
  // version du rendu qui a démarré l'écran (ruban ou Bibliothèque).
  const launchActionRef = useRef<() => void | Promise<void>>(() => {});

  // Dernières versions des callbacks : les écouteurs et le splash sont posés
  // pour un lancement donné et ne doivent pas capturer un ancien rendu.
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const onLaunchGameRef = useRef(onLaunchGame);
  onLaunchGameRef.current = onLaunchGame;
  const onGamesUpdatedRef = useRef(onGamesUpdated);
  onGamesUpdatedRef.current = onGamesUpdated;
  const resolveGameRef = useRef(resolveGame);
  resolveGameRef.current = resolveGame;
  const onPlaytimeUpdatedRef = useRef(onPlaytimeUpdated);
  onPlaytimeUpdatedRef.current = onPlaytimeUpdated;

  function commitState(next: LaunchSessionState) {
    stateRef.current = next;
    setState(next);
    onStateChangeRef.current(next.launchingGame, next.gameSessionActive);
  }

  /** Verrou synchrone prioritaire : clavier, clic natif et manette. */
  function canStartLaunch(game: Game) {
    return !(
      isLaunchingRef.current ||
      isPermanentTile(game) ||
      state.launchingGame ||
      busy
    );
  }

  /** Démarre l'écran de démarrage puis, après l'animation, le jeu demandé. */
  function startLaunch(game: Game, action: () => void | Promise<void>) {
    if (!canStartLaunch(game)) return;
    isLaunchingRef.current = true;
    launchInvokedRef.current = false;
    launchActionRef.current = action;
    // Le splash coupe immédiatement le thème du tiroir : le miroir du parent
    // est mis à jour tout de suite pour que stopThemeAudio ne relance pas la BGM.
    commitState({ ...stateRef.current, launchingGame: game });
    // Le son de démarrage du splash reste le dernier autorisé : le verrou
    // audio central se ferme ensuite, avant même le prochain rendu React.
    playGameStart();
    setGameAudioBlocked(true);
    pauseBgm();
    stopThemeAudio();
  }

  function launchSelected() {
    const game = selectedGame;
    if (!game) return;
    // startLaunch refuse les tuiles permanentes : l'accueil les intercepte
    // avant ce relais, et cette garde couvre tout appel direct au composant.
    startLaunch(game, () => onLaunchGameRef.current(game.id));
  }

  /** Lancement depuis la grille : la vue se referme sur l'écran de démarrage. */
  function launchFromLibrary(game: Game) {
    if (!canStartLaunch(game)) return;
    onCloseLibrary();
    startLaunch(game, () => onLaunchGameRef.current(game.id));
  }

  /** Ferme le splash en cours (jeu lancé ou annulation manuelle). */
  function cancelSplash() {
    const close = closeSplashRef.current;
    if (!close) return;
    const gameRunning = launchInvokedRef.current;
    close();
    // Le jeu déjà lancé continue : la musique du menu reste en pause jusqu'à
    // la fin réelle de sa session. Avant tout lancement, elle revient.
    if (!gameRunning) resumeBgm();
  }

  if (controlRef) {
    controlRef.current = { launchSelected, launchFromLibrary, cancelSplash };
  }

  // L'état de jeu est publié vers le verrou audio central (monté dans App) :
  // dès le clic sur « Démarrer » et jusqu'à la fin réelle de la session.
  useEffect(() => {
    setGameAudioBlocked(state.launchingGame !== null || state.gameSessionActive);
  }, [state.launchingGame, state.gameSessionActive]);

  // Seul un démontage (fermeture du launcher) relâche le verrou.
  useEffect(() => () => setGameAudioBlocked(false), []);

  // Le back émet `games-updated` à la fermeture réelle du jeu (tous processus
  // terminés) : la file de musiques peut reprendre, le launcher retrouve un
  // état actif et un nouveau lancement est autorisé.
  useLaunchSessionEvents({
    onGamesUpdated: (games) => {
      resumeBgm();
      setGamepadSuspended(false);
      commitState({
        launchingGame: stateRef.current.launchingGame,
        gameSessionActive: false,
      });
      isLaunchingRef.current = false;
      launchInvokedRef.current = false;
      onGamesUpdatedRef.current(games);
    },
    // Fin de session : le back a restauré la fenêtre, mesuré la durée réelle et
    // déjà écrit le nouveau total sur le disque. On réactive l'audio et on
    // reflète ce total, sans le recréditer.
    onSessionEnded: (payload) => {
      resumeBgm();
      setGamepadSuspended(false);
      commitState({ launchingGame: null, gameSessionActive: false });
      isLaunchingRef.current = false;
      launchInvokedRef.current = false;

      if (payload.crashed) {
        notify({
          icon: "game",
          title: "Le jeu n'a pas pu démarrer correctement",
          subtitle: `Code d'erreur : ${payload.exitCode ?? "inconnu"}`,
        });
      }

      const seconds = Math.max(0, Math.round(payload.durationSeconds ?? 0));
      if (seconds === 0) return;

      const known = resolveGameRef.current(payload.gameId);
      if (!known) return;

      notify({
        icon: "playtime",
        title: "Session terminée",
        subtitle: `${known.title} · ${formatPlaytime(seconds)}`,
      });

      // Le back a déjà écrit le total sur le disque : on affiche ce total sans
      // le recréditer, sinon la durée serait comptée deux fois.
      const total = Math.max(
        known.playtime_seconds ?? 0,
        Math.round(payload.totalPlaytimeSeconds ?? 0),
      );
      onPlaytimeUpdatedRef.current({
        ...known,
        playtime_seconds: total,
        last_played: payload.lastPlayed ?? known.last_played,
      });
    },
  });

  function handleLaunchFailure(cause: unknown) {
    // Échec du processus : App a affiché l'erreur, on rend l'accueil et on
    // libère la session pour permettre une nouvelle tentative.
    console.error("Lancement du jeu:", cause);
    launchInvokedRef.current = false;
    isLaunchingRef.current = false;
    setGamepadSuspended(false);
    commitState({ launchingGame: null, gameSessionActive: false });
    resumeBgm();
  }

  function handleSplashClosed(gameRunning: boolean) {
    if (gameRunning) {
      // La session reste suivie jusqu'à la sortie réelle du processus. Le
      // moteur audio et la manette ne se mettent en veille que si la
      // fenêtre du launcher n'est pas au premier plan (useAudioGate).
      setGamepadSuspended(true);
    }
    commitState({
      launchingGame: null,
      gameSessionActive: gameRunning
        ? true
        : stateRef.current.gameSessionActive,
    });
  }

  useLaunchSplash({
    launchingGame: state.launchingGame,
    isLaunchingRef,
    launchInvokedRef,
    closeSplashRef,
    launchActionRef,
    onSplashClosed: handleSplashClosed,
    onLaunchFailure: handleLaunchFailure,
  });

  return { launchingGame: state.launchingGame };
}
