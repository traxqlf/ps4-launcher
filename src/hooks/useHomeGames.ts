/* Liste des jeux de l'accueil : visuels et temps de jeu rafraîchis par Rust,
   épinglage prioritaire côté App, index borné aux jeux réels et crédit de la
   session terminée. Le hook ne touche pas à la navigation clavier / manette. */

import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Game } from "../types";

export interface HomeGamesOptions {
  games: Game[];
  selectedIndex: number;
}

export interface HomeGames {
  liveGames: Record<string, Game>;
  displayGames: Game[];
  activeIndex: number;
  selected: Game | null;
  applyGamesList: (list: Game[]) => void;
  handleGamesUpdated: (list: Game[] | null) => void;
  resolveGame: (gameId: string) => Game | null;
  applySessionPlaytime: (game: Game) => void;
}

export function useHomeGames({
  games,
  selectedIndex,
}: HomeGamesOptions): HomeGames {
  const [liveGames, setLiveGames] = useState<Record<string, Game>>({});

  // `liveGames` porte les temps de jeu et visuels rafraîchis ; l'épinglage fait
  // foi côté App et doit toujours suivre la liste du ruban.
  const displayGames = games.map((game) => {
    const live = liveGames[game.id];
    return live ? { ...live, pinned: game.pinned } : game;
  });
  const displayGamesRef = useRef<Game[]>(displayGames);
  displayGamesRef.current = displayGames;
  const liveGamesRef = useRef(liveGames);
  liveGamesRef.current = liveGames;

  // Index borné aux jeux réels : les cases vides ne sont jamais sélectionnables.
  // `selected` est le jeu réellement affiché, seule source pour le lancement.
  const activeIndex =
    displayGames.length === 0
      ? 0
      : Math.max(0, Math.min(selectedIndex, displayGames.length - 1));
  const selected = displayGames[activeIndex] ?? null;

  /** Applique une liste renvoyée par Rust au ruban et aux panneaux ouverts. */
  function applyGamesList(list: Game[]) {
    setLiveGames(Object.fromEntries(list.map((game) => [game.id, game])));
  }

  /** Fermeture réelle du jeu : liste à jour, ou rafraîchissement si absente. */
  function handleGamesUpdated(list: Game[] | null) {
    if (list) {
      applyGamesList(list);
      return;
    }
    invoke<Game[]>("get_games")
      .then(applyGamesList)
      .catch((cause) =>
        console.error("Rafraîchissement des temps de jeu:", cause),
      );
  }

  /** Retrouve un jeu pour créditer la durée de la session terminée. */
  function resolveGame(gameId: string): Game | null {
    return (
      liveGamesRef.current[gameId] ??
      displayGamesRef.current.find((game) => game.id === gameId) ??
      null
    );
  }

  /** Reflète le total écrit par Rust sans le recréditer côté front. */
  function applySessionPlaytime(game: Game) {
    setLiveGames((previous) => ({ ...previous, [game.id]: game }));
  }

  return {
    liveGames,
    displayGames,
    activeIndex,
    selected,
    applyGamesList,
    handleGamesUpdated,
    resolveGame,
    applySessionPlaytime,
  };
}
