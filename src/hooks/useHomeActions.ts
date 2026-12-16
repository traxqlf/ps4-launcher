/* Actions système de l'accueil : musique, alimentation, ajout, épinglage et
   rafraîchissement des jaquettes. Le hook garde les minuteries et les verrous,
   sans toucher à la navigation clavier / manette ni au composant LaunchSession. */

import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isPermanentTile } from "../utils/permanentTiles";
import {
  isBgmMuted,
  playConfirm,
  playDialogYes,
  playEnterMenu,
  playError,
  playNav,
  playNotification,
  toggleMuteBgm,
} from "../utils/ps4Audio";
import type { Game } from "../types";

export interface HomeActionsOptions {
  selected: Game | null;
  busy: boolean;
  onAdd: () => void;
  onTogglePin: (gameId: string) => void;
  onGamesRefreshed: (list: Game[]) => void;
  onReportInvalidated: (gameId: string) => void;
  setLocalError: (message: string) => void;
}

export interface HomeActions {
  bgmMuted: boolean;
  refreshingArtwork: boolean;
  quitApplication: () => Promise<void>;
  addGame: () => void;
  toggleBgm: () => void;
  togglePin: () => void;
  refreshArtwork: () => Promise<void>;
}

export function useHomeActions({
  selected,
  busy,
  onAdd,
  onTogglePin,
  onGamesRefreshed,
  onReportInvalidated,
  setLocalError,
}: HomeActionsOptions): HomeActions {
  const [bgmMuted, setBgmMuted] = useState(isBgmMuted);
  const [refreshingArtwork, setRefreshingArtwork] = useState(false);
  const refreshingArtworkRef = useRef(false);

  /* ─────────────── Alimentation : fermeture immédiate ─────────────── */

  const quittingRef = useRef(false);

  /** Ferme le launcher sans modale : son de confirmation puis quit_app. */
  async function quitApplication() {
    if (quittingRef.current) return;
    quittingRef.current = true;
    playDialogYes();
    // Laisse le jingle de confirmation démarrer avant de couper le processus.
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    try {
      await invoke("quit_app");
    } catch (cause) {
      console.error("Fermeture via quit_app impossible :", cause);
      try {
        await getCurrentWindow().close();
      } catch (error) {
        console.error("Fermeture de la fenêtre impossible :", error);
        quittingRef.current = false;
      }
    }
  }

  function addGame() {
    playEnterMenu();
    onAdd();
  }

  function toggleBgm() {
    if (bgmMuted) {
      // Réactiver d'abord : le clic de confirmation doit être audible.
      setBgmMuted(toggleMuteBgm());
      playNav();
      return;
    }
    playNav();
    setBgmMuted(toggleMuteBgm());
  }

  function togglePin() {
    if (!selected || isPermanentTile(selected) || busy) return;
    playConfirm();
    onTogglePin(selected.id);
  }

  async function refreshArtwork() {
    if (!selected || isPermanentTile(selected) || refreshingArtworkRef.current) {
      return;
    }
    refreshingArtworkRef.current = true;
    setRefreshingArtwork(true);
    try {
      const list = await invoke<Game[]>("fetch_game_artwork", {
        gameId: selected.id,
      });
      onGamesRefreshed(list);
      playNotification();
      onReportInvalidated(selected.id);
    } catch (cause) {
      playError();
      setLocalError(String(cause));
    } finally {
      refreshingArtworkRef.current = false;
      setRefreshingArtwork(false);
    }
  }

  return {
    bgmMuted,
    refreshingArtwork,
    quitApplication,
    addGame,
    toggleBgm,
    togglePin,
    refreshArtwork,
  };
}
