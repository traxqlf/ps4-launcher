/* État et enchaînement des modales de l'accueil : profil, trophées, options de
   lancement et Bibliothèque. Les miroirs des panneaux Audio et QuickMenu vivent
   dans usePanelMirrors ; la lecture des vraies manettes et la garde de
   fermeture vivent dans useModalGamepadGuard. Aucune navigation clavier /
   manette de Ps4Home ici. */

import { useEffect, useState } from "react";
import { maskGamepads } from "../components/LaunchOptionsModal";
import { useModalGamepadGuard } from "./useModalGamepadGuard";
import { usePanelMirrors, type PanelMirrors } from "./usePanelMirrors";
import { isPermanentTile } from "../utils/permanentTiles";
import { playEnterMenu } from "../utils/ps4Audio";
import {
  APP_VERSION,
  getReleaseNote,
  hasSeenUpdateNote,
  markUpdateNoteSeen,
  type ReleaseNote,
} from "../utils/releaseNotes";
import type { Game } from "../types";

export interface HomeModalsOptions {
  selected: Game | null;
  /** Modale « Ajouter un jeu » rendue par App : elle compte dans le verrou. */
  addOpen: boolean;
  /** Faux pendant le fondu du boot : la note de mise à jour attend l'accueil. */
  ready?: boolean;
  /** Vrai pendant un lancement ou une session de jeu : jamais de note. */
  gameplayActive?: boolean;
}

export interface HomeModals extends PanelMirrors {
  addOpen: boolean;
  canOpenTrophies: boolean;
  trophiesOpen: boolean;
  trophiesTarget: Game | null;
  profileOpen: boolean;
  optionsGame: Game | null;
  libraryOpen: boolean;
  /** Note de mise à jour affichée au lancement, une fois par version. */
  updateNoteOpen: boolean;
  updateNote: ReleaseNote | null;
  closeUpdateNote: () => void;
  modalGuard: boolean;
  /** Une modale, la Bibliothèque ou « Ajouter un jeu » est ouverte. */
  modalOpen: boolean;
  /** Lecture des vraies manettes, capturée avant tout masquage local. */
  realGamepads: (() => (Gamepad | null)[]) | null;
  openTrophies: () => void;
  closeTrophies: () => void;
  openProfile: () => void;
  closeProfile: () => void;
  openLaunchOptions: (target?: Game) => void;
  closeLaunchOptions: () => void;
  openLibraryView: () => void;
  closeLibraryView: () => void;
}

export function useHomeModals({
  selected,
  addOpen,
  ready = false,
  gameplayActive = false,
}: HomeModalsOptions): HomeModals {
  const releaseNote = getReleaseNote(APP_VERSION);
  const [updateNoteOpen, setUpdateNoteOpen] = useState(false);
  const [trophiesOpen, setTrophiesOpen] = useState(false);
  // Jeu dont la liste de trophées est ouverte.
  const [trophiesTarget, setTrophiesTarget] = useState<Game | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const panels = usePanelMirrors();
  // Jeu concerné par les options : celui du ruban, ou une tuile de la grille.
  const [optionsGame, setOptionsGame] = useState<Game | null>(null);
  // Vue Bibliothèque plein écran, ouverte depuis sa tuile permanente.
  const [libraryOpen, setLibraryOpen] = useState(false);

  const canOpenTrophies = selected !== null && selected.steam_appid !== null;
  // Toute fenêtre posée sur l'accueil (Trophées, Profil, Options de lancement,
  // Audio, Menu rapide, Notifications, Bibliothèque, Ajouter un jeu, note de
  // mise à jour) fige le ruban et les hooks globaux.
  const modalOpen =
    updateNoteOpen ||
    trophiesOpen ||
    profileOpen ||
    optionsGame !== null ||
    panels.audioOpen ||
    panels.quickOverlayOpen ||
    libraryOpen ||
    addOpen;

  const { modalGuard, realGamepads, armModalGuard } = useModalGamepadGuard({
    modalOpen,
  });

  // Note de mise à jour : une seule fois par version, quand l'accueil est prêt
  // et hors lancement de jeu. Elle n'est marquée vue qu'à sa fermeture.
  useEffect(() => {
    if (!ready || gameplayActive || !releaseNote) return;
    if (hasSeenUpdateNote(releaseNote.version)) return;
    setUpdateNoteOpen(true);
  }, [ready, gameplayActive, releaseNote]);

  function closeUpdateNote() {
    if (releaseNote) markUpdateNoteSeen(releaseNote.version);
    armModalGuard();
    setUpdateNoteOpen(false);
  }

  function openTrophies() {
    if (!canOpenTrophies) return;
    playEnterMenu();
    setTrophiesTarget(null);
    setTrophiesOpen(true);
  }

  function closeTrophies() {
    armModalGuard();
    setTrophiesOpen(false);
    setTrophiesTarget(null);
  }

  function openProfile() {
    playEnterMenu();
    setProfileOpen(true);
  }

  function closeProfile() {
    armModalGuard();
    setProfileOpen(false);
  }

  function openLaunchOptions(target?: Game) {
    const game = target ?? selected;
    if (!game || isPermanentTile(game)) return;
    playEnterMenu();
    // Masquage synchrone : aucune frame où le hook global verrait encore la manette.
    maskGamepads();
    setOptionsGame(game);
  }

  function closeLaunchOptions() {
    setOptionsGame(null);
  }

  function openLibraryView() {
    setLibraryOpen(true);
  }

  function closeLibraryView() {
    setLibraryOpen(false);
  }

  useEffect(() => {
    setTrophiesOpen(false);
    setOptionsGame(null);
  }, [selected?.id]);

  return {
    ...panels,
    addOpen,
    canOpenTrophies,
    trophiesOpen,
    trophiesTarget,
    profileOpen,
    optionsGame,
    libraryOpen,
    updateNoteOpen,
    updateNote: releaseNote,
    closeUpdateNote,
    modalGuard,
    modalOpen,
    realGamepads,
    openTrophies,
    closeTrophies,
    openProfile,
    closeProfile,
    openLaunchOptions,
    closeLaunchOptions,
    openLibraryView,
    closeLibraryView,
  };
}
