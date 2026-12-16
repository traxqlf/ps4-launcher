import type { Game } from "../../types";

/**
 * Émis par le back à la fermeture réelle du jeu. La durée est déjà créditée et
 * écrite sur le disque : le total fait foi, le front ne l'additionne pas.
 */
export interface GameSessionEnded {
  gameId: string;
  durationSeconds: number;
  /** Total cumulé enregistré par Rust pour ce jeu. */
  totalPlaytimeSeconds?: number;
  /** Date de la dernière session (ms epoch), pour le tri « Récents ». */
  lastPlayed?: number | null;
  /** Code de sortie du processus lancé, absent s'il a été tué par un signal. */
  exitCode?: number | null;
  /** Session très courte terminée avec un code non nul. */
  crashed?: boolean;
}

export interface LaunchSessionState {
  launchingGame: Game | null;
  gameSessionActive: boolean;
}
