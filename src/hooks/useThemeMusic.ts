/* Composition de la musique de thème : la file de téléchargement et la
   lecture audio vivent dans deux hooks dédiés. Le contrat public reste
   inchangé pour Ps4Home, LaunchSession et la modale d'options. */

import { useThemeQueue } from "./useThemeQueue";
import type { ThemeQueueOptions, ThemeQueueState } from "./useThemeQueue";
import { useThemePlayback } from "./useThemePlayback";
import type { ThemePlaybackOptions } from "./useThemePlayback";

export type { ThemeQueueState } from "./useThemeQueue";

/** Options réunies de la file de téléchargement et de la lecture. */
export type UseThemeMusicOptions = ThemeQueueOptions & ThemePlaybackOptions;

export interface ThemeMusicController {
  /** Arrête le thème courant et rend la main à la musique du menu. */
  stopThemeAudio: () => void;
  /** Tient la file à jour quand la modale d'options change un thème. */
  handleThemeState: (gameId: string, state: ThemeQueueState) => void;
}

/**
 * Musiques de thème de l'accueil :
 * - file de téléchargement séquentielle via yt-dlp (useThemeQueue) ;
 * - lecture dans le tiroir d'informations et le panneau audio (useThemePlayback).
 */
export function useThemeMusic({
  allGames,
  enginePaused,
  selectedGame,
  level,
  audioOpen,
  bgmMuted,
  launchingGame,
  launchingGameRef,
  gameSessionActive,
  libraryOpen,
  isPermanent,
  onGamesUpdated,
}: UseThemeMusicOptions): ThemeMusicController {
  const { handleThemeState } = useThemeQueue({
    allGames,
    enginePaused,
    isPermanent,
    onGamesUpdated,
  });
  const { stopThemeAudio } = useThemePlayback({
    selectedGame,
    level,
    audioOpen,
    bgmMuted,
    launchingGame,
    launchingGameRef,
    gameSessionActive,
    libraryOpen,
  });

  return { stopThemeAudio, handleThemeState };
}
