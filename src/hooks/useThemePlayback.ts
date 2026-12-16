/* Lecture des musiques de thème : fondu d'entrée PS4 dans le tiroir
   d'informations ou le panneau audio, pause de la musique du menu et reprise
   à l'arrêt. Aucune file de téléchargement ni navigation ici. */

import { useEffect, useRef } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  pauseBgm,
  playThemeMusic,
  resumeBgm,
  stopThemeMusic,
} from "../utils/ps4Audio";
import type { Game } from "../types";

export interface ThemePlaybackOptions {
  /** Jeu sélectionné dans le ruban (et affiché par le tiroir). */
  selectedGame: Game | null;
  level: "ribbon" | "system" | "info";
  audioOpen: boolean;
  bgmMuted: boolean;
  /** Miroir réactif : déclenche l'effet d'arrêt dès le début du lancement. */
  launchingGame: Game | null;
  /** Ref mise à jour dès le clic sur Démarrer, avant le rendu du splash. */
  launchingGameRef: { current: Game | null };
  gameSessionActive: boolean;
  libraryOpen: boolean;
}

export interface ThemePlaybackController {
  /** Arrête le thème courant et rend la main à la musique du menu. */
  stopThemeAudio: () => void;
}

export function useThemePlayback({
  selectedGame,
  level,
  audioOpen,
  bgmMuted,
  launchingGame,
  launchingGameRef,
  gameSessionActive,
  libraryOpen,
}: ThemePlaybackOptions): ThemePlaybackController {
  const themeActiveRef = useRef(false);
  const themeSrcRef = useRef<string | null>(null);
  // Identifie la demande courante : un chargement périmé ne doit pas modifier
  // l'état si la modale ou le tiroir a été fermé entre-temps.
  const themeRequestRef = useRef(0);
  const themePausedBgmRef = useRef(false);

  /** Fondu d'entrée PS4 (800 ms), en boucle, via le moteur Web Audio. */
  function startThemeAudio(path: string) {
    const src = convertFileSrc(path);
    if (themeActiveRef.current && themeSrcRef.current === src) return;

    themeActiveRef.current = true;
    themeSrcRef.current = src;
    // Le thème du jeu remplace la musique du menu pendant le tiroir.
    if (!themePausedBgmRef.current) {
      pauseBgm();
      themePausedBgmRef.current = true;
    }

    const request = themeRequestRef.current + 1;
    themeRequestRef.current = request;
    void playThemeMusic(src, path)
      .then((started) => {
        if (started || themeRequestRef.current !== request) return;
        themeActiveRef.current = false;
        themeSrcRef.current = null;
        if (themePausedBgmRef.current) {
          themePausedBgmRef.current = false;
          if (!launchingGameRef.current) resumeBgm();
        }
        console.warn("[thème] musique indisponible:", path);
      })
      .catch((cause) => console.warn("[thème] lecture impossible:", cause));
  }

  /** Fondu de sortie rapide (300 ms), puis arrêt des sources.
   *  La musique du menu reprend tout de suite, sauf pendant un lancement. */
  function stopThemeAudio() {
    themeRequestRef.current += 1;
    const wasActive = themeActiveRef.current;
    themeActiveRef.current = false;
    themeSrcRef.current = null;

    if (wasActive && themePausedBgmRef.current) {
      themePausedBgmRef.current = false;
      // Un lancement a déjà coupé la musique : ne pas la relancer sous le splash.
      if (!launchingGameRef.current) resumeBgm();
    }
    if (!wasActive) return;
    stopThemeMusic(300);
  }

  // Lecture dans le tiroir d'informations et le panneau audio, hors lancement
  // et hors mode muet.
  const startThemeRef = useRef(startThemeAudio);
  startThemeRef.current = startThemeAudio;
  const stopThemeRef = useRef(stopThemeAudio);
  stopThemeRef.current = stopThemeAudio;
  useEffect(() => {
    const path = selectedGame?.themeAudioPath ?? null;
    // Le panneau audio ouvre aussi le thème du jeu sélectionné : l'utilisateur
    // entend immédiatement l'effet des bandes et des volumes.
    const shouldPlay =
      (level === "info" || audioOpen) &&
      Boolean(path) &&
      !bgmMuted &&
      !launchingGame &&
      !gameSessionActive &&
      !libraryOpen;
    if (shouldPlay && path) startThemeRef.current(path);
    else stopThemeRef.current();
  }, [
    level,
    selectedGame?.id,
    selectedGame?.themeAudioPath,
    bgmMuted,
    launchingGame,
    gameSessionActive,
    libraryOpen,
    audioOpen,
  ]);

  return { stopThemeAudio };
}
