/* Miroirs d'état de lancement et de session de l'accueil. L'enchaînement réel
   vit dans LaunchSession ; le parent garde ces miroirs synchrones pour le
   verrou global, le thème, les mises à jour et le menu rapide. */

import { useRef, useState, type RefObject } from "react";
import type { LaunchSessionHandle } from "../components/LaunchSession";
import type { Game } from "../types";

export interface LaunchMirrors {
  launchingGame: Game | null;
  gameSessionActive: boolean;
  launchingGameRef: RefObject<Game | null>;
  gameSessionActiveRef: RefObject<boolean>;
  launchSessionRef: RefObject<LaunchSessionHandle | null>;
  handleLaunchState: (
    game: Game | null,
    sessionActive: boolean,
  ) => void;
}

export function useLaunchMirrors(): LaunchMirrors {
  // Lancement, session et splash : l'enchaînement vit dans LaunchSession ; ces
  // miroirs servent au verrou global, au thème et au verrouillage des mises à
  // jour.
  const [launchingGame, setLaunchingGame] = useState<Game | null>(null);
  const [gameSessionActive, setGameSessionActive] = useState(false);
  const launchingGameRef = useRef<Game | null>(null);
  const gameSessionActiveRef = useRef(false);
  const launchSessionRef = useRef<LaunchSessionHandle | null>(null);

  function handleLaunchState(
    game: Game | null,
    sessionActive: boolean,
  ) {
    launchingGameRef.current = game;
    gameSessionActiveRef.current = sessionActive;
    setLaunchingGame(game);
    setGameSessionActive(sessionActive);
  }

  return {
    launchingGame,
    gameSessionActive,
    launchingGameRef,
    gameSessionActiveRef,
    launchSessionRef,
    handleLaunchState,
  };
}
