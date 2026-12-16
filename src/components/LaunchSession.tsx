/* Enchaînement du lancement d'un jeu, de la session et du splash. Le composant
   ne garde que le rendu de l'écran de démarrage ; les verrous synchrones,
   l'audio, les événements Tauri et le cycle du splash vivent dans
   useLaunchSession et ses modules dédiés. Les tuiles permanentes sont traitées
   par useHomeNavigation ; LaunchSession ne reçoit que l'action de lancement
   Rust d'un jeu réel, désigné par son identifiant, et le suivi des temps de
   jeu. */

import { useLaunchSession } from "../hooks/useLaunchSession";
import type { Game } from "../types";
import { Ps4SplashScreen } from "./Ps4SplashScreen";

export interface LaunchSessionHandle {
  /** Lance le jeu réel sélectionné (les tuiles permanentes sont traitées par l'accueil). */
  launchSelected: () => void;
  /** Lance un jeu de la grille après avoir refermé la Bibliothèque. */
  launchFromLibrary: (game: Game) => void;
  /** Ferme le splash en cours (jeu lancé ou annulation manuelle). */
  cancelSplash: () => void;
}

export interface LaunchSessionProps {
  selectedGame: Game | null;
  busy: boolean;
  /** Miroir unique vers le parent : lancement en cours et session active. */
  onStateChange: (
    launchingGame: Game | null,
    gameSessionActive: boolean,
  ) => void;
  /** Lance le jeu désigné par son identifiant (ruban ou Bibliothèque). */
  onLaunchGame: (gameId: string) => void | Promise<void>;
  onCloseLibrary: () => void;
  stopThemeAudio: () => void;
  onGamesUpdated: (games: Game[] | null) => void;
  resolveGame: (gameId: string) => Game | null;
  onPlaytimeUpdated: (game: Game) => void;
  controlRef?: { current: LaunchSessionHandle | null };
}

export function LaunchSession(props: LaunchSessionProps) {
  const { launchingGame } = useLaunchSession(props);
  return launchingGame ? <Ps4SplashScreen game={launchingGame} /> : null;
}
