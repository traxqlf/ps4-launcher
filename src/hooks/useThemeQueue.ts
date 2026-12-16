/* File de téléchargement des musiques de thème : téléchargement séquentiel
   via yt-dlp, pause complète pendant une session de jeu ou une fenêtre
   masquée, et suivi des thèmes gérés par la modale. Aucune lecture audio ni
   navigation ici. */

import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Game } from "../types";
import { notify } from "../utils/notificationStore";
import { isThemeCancellation, isThemeToolOutdated } from "../utils/themeErrors";

export type ThemeQueueState =
  | "search-start"
  | "search-validated"
  | "delete-start"
  | "blocked";

export interface ThemeQueueOptions {
  /** Collection complète des jeux (la file ignore les tuiles permanentes). */
  allGames: Game[];
  /** Vrai pendant un lancement, une session de jeu ou une fenêtre masquée. */
  enginePaused: boolean;
  /** Tuiles permanentes : jamais de musique de thème. */
  isPermanent: (game: Game) => boolean;
  /** Applique une liste de jeux renvoyée par Rust (thème mis à jour). */
  onGamesUpdated: (games: Game[]) => void;
}

export interface ThemeQueueController {
  /** Tient la file à jour quand la modale d'options change un thème. */
  handleThemeState: (gameId: string, state: ThemeQueueState) => void;
}

interface ThemeQueueItem {
  id: string;
  title: string;
}

export function useThemeQueue({
  allGames,
  enginePaused,
  isPermanent,
  onGamesUpdated,
}: ThemeQueueOptions): ThemeQueueController {
  const themeQueueRef = useRef<ThemeQueueItem[]>([]);
  const themeQueuedRef = useRef(new Set<string>());
  const themeFailedRef = useRef(new Set<string>());
  // Une seule alerte « yt-dlp obsolète » par session : inutile de répéter le
  // même bandeau pour chaque jeu de la file.
  const themeToolAlertedRef = useRef(false);
  const themeRunningRef = useRef(false);
  const themePausedRef = useRef(false);
  const onGamesUpdatedRef = useRef(onGamesUpdated);
  onGamesUpdatedRef.current = onGamesUpdated;

  /** Tient la file de musiques à jour quand la modale change un thème. */
  function handleThemeState(gameId: string, state: ThemeQueueState) {
    if (state === "search-start" || state === "delete-start") {
      themeQueueRef.current = themeQueueRef.current.filter(
        (item) => item.id !== gameId,
      );
      themeQueuedRef.current.delete(gameId);
      if (state === "search-start") themeFailedRef.current.delete(gameId);
    } else if (state === "search-validated") {
      themeQueuedRef.current.add(gameId);
    } else {
      themeQueueRef.current = themeQueueRef.current.filter(
        (item) => item.id !== gameId,
      );
      themeQueuedRef.current.delete(gameId);
      themeFailedRef.current.add(gameId);
    }
  }

  async function pumpThemeQueue() {
    if (themeRunningRef.current || themePausedRef.current) return;
    themeRunningRef.current = true;
    let interrupted = false;
    try {
      while (themeQueueRef.current.length > 0) {
        // Jeu en cours, splash ou fenêtre masquée : aucune requête réseau et
        // aucun processus yt-dlp laissé actif.
        if (themePausedRef.current) {
          interrupted = true;
          break;
        }
        const next = themeQueueRef.current.shift();
        if (!next) break;
        try {
          const path = await invoke<string>("fetch_game_theme_auto", {
            gameId: next.id,
            gameTitle: next.title,
          });
          const list = await invoke<Game[]>("set_game_theme_audio", {
            gameId: next.id,
            themeAudioPath: path,
          });
          onGamesUpdatedRef.current(list);
        } catch (cause) {
          if (isThemeCancellation(cause)) {
            // Le jeu vient de démarrer : on remet la piste en tête de file et
            // elle repartira à la fin de la session.
            themeQueueRef.current.unshift(next);
            interrupted = true;
            break;
          }
          // Aucun résultat fiable ou session sans réseau : on n'insiste pas
          // avant le prochain démarrage.
          themeFailedRef.current.add(next.id);
          console.warn(`[thème] ${next.title}:`, cause);
          // Version de yt-dlp devenue trop vieille : on prévient une fois et
          // on vide la file, sinon chaque jeu échouerait sans rien dire.
          if (isThemeToolOutdated(cause)) {
            themeQueueRef.current.length = 0;
            if (!themeToolAlertedRef.current) {
              themeToolAlertedRef.current = true;
              notify({
                icon: "info",
                title: "Musiques de thème indisponibles",
                subtitle: "Mettez PulsePS4 à jour (yt-dlp périmé)",
              });
            }
            interrupted = true;
            break;
          }
        }
      }
    } finally {
      themeRunningRef.current = false;
      if (
        !interrupted &&
        !themePausedRef.current &&
        themeQueueRef.current.length > 0
      ) {
        window.setTimeout(() => void pumpThemeQueue(), 0);
      }
    }
  }

  // Une session de jeu (ou une fenêtre masquée) coupe immédiatement yt-dlp et
  // gèle la file ; la reprise relance le téléchargement resté en attente.
  const themeFetchBlocked = enginePaused;
  useEffect(() => {
    themePausedRef.current = themeFetchBlocked;
    if (themeFetchBlocked) {
      void invoke("cancel_theme_fetch").catch((cause) =>
        console.warn("[thème] pause impossible:", cause),
      );
      return;
    }
    void invoke("resume_theme_fetch")
      .catch((cause) => console.warn("[thème] reprise impossible:", cause))
      .finally(() => void pumpThemeQueue());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeFetchBlocked]);

  // File séquentielle : un téléchargement à la fois, sans bloquer l'interface.
  useEffect(() => {
    for (const game of allGames) {
      if (isPermanent(game)) continue;
      if (game.themeAudioPath) continue;
      if (
        themeQueuedRef.current.has(game.id) ||
        themeFailedRef.current.has(game.id)
      ) {
        continue;
      }
      themeQueuedRef.current.add(game.id);
      themeQueueRef.current.push({ id: game.id, title: game.title });
    }
    void pumpThemeQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allGames]);

  return { handleThemeState };
}
