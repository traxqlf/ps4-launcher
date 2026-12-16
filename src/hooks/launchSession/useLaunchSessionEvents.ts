/* Abonnements Tauri de fin de lancement et de fin de session. Le hook garde
   les callbacks les plus récents sans réabonner les écouteurs, normalise la
   charge utile de `games-updated` et ignore une fin de session sans gameId. */

import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Game } from "../../types";
import type { GameSessionEnded } from "./types";

export interface LaunchSessionEventsOptions {
  /** Liste mise à jour, ou null si la charge utile n'est pas une liste. */
  onGamesUpdated: (games: Game[] | null) => void;
  /** Fin de session valide : le back a fourni un identifiant de jeu. */
  onSessionEnded: (payload: GameSessionEnded) => void;
}

/**
 * Abonnement unique avec garde de démontage : un écouteur résolu après le
 * nettoyage est immédiatement retiré, et aucun événement tardif n'est relayé.
 */
function subscribeTauriEvent<T>(
  name: string,
  onPayload: (payload: T) => void,
): () => void {
  let disposed = false;
  let unlisten: (() => void) | undefined;

  listen<T>(name, (event) => {
    if (!disposed) onPayload(event.payload);
  })
    .then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    })
    .catch((cause) => console.error(`Écoute ${name}:`, cause));

  return () => {
    disposed = true;
    unlisten?.();
  };
}

export function useLaunchSessionEvents({
  onGamesUpdated,
  onSessionEnded,
}: LaunchSessionEventsOptions): void {
  const optionsRef = useRef({ onGamesUpdated, onSessionEnded });
  optionsRef.current = { onGamesUpdated, onSessionEnded };

  // Le back émet `games-updated` à la fermeture réelle du jeu (tous processus
  // terminés) : la file de musiques peut reprendre, le launcher retrouve un
  // état actif et un nouveau lancement est autorisé.
  useEffect(
    () =>
      subscribeTauriEvent<Game[]>("games-updated", (payload) => {
        const games = Array.isArray(payload) ? (payload as Game[]) : null;
        optionsRef.current.onGamesUpdated(games);
      }),
    [],
  );

  // Fin de session : le back a restauré la fenêtre, mesuré la durée réelle et
  // déjà écrit le nouveau total sur le disque. Une charge utile sans gameId
  // est ignorée avant tout changement d'état.
  useEffect(
    () =>
      subscribeTauriEvent<GameSessionEnded>(
        "game-session-ended",
        (payload) => {
          if (typeof payload?.gameId !== "string") return;
          optionsRef.current.onSessionEnded(payload);
        },
      ),
    [],
  );
}
