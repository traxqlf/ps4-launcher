/* Règles des tuiles et des commandes de l'accueil : clic et validation des
   tuiles, tuiles permanentes, tiroir, retour au ruban, suppression et
   gâchettes. Le niveau, les refs et le verrouillage restent dans
   useHomeNavigation ; l'ouverture du Store vient de useStoreLauncher. */

import type { RefObject } from "react";
import type { InfoDrawerHandle } from "../components/InfoDrawer";
import type { LaunchSessionHandle } from "../components/LaunchSession";
import type { RibbonMode } from "../components/Ps4Ribbon";
import { useStoreLauncher } from "./useStoreLauncher";
import {
  isLibraryGame,
  isPermanentTile,
  isStoreGame,
} from "../utils/permanentTiles";
import { playBack, playEnterMenu, playNav } from "../utils/ps4Audio";
import type { Game } from "../types";

export interface HomeNavigationActionsOptions {
  level: RibbonMode;
  setLevel: (level: RibbonMode) => void;
  selected: Game | null;
  displayGames: Game[];
  activeIndex: number;
  libraryOpen: boolean;
  drawerRef: RefObject<InfoDrawerHandle | null>;
  launchSessionRef: RefObject<LaunchSessionHandle | null>;
  onSelect: (index: number) => void;
  onCancelDelete: () => void;
  openLibraryView: () => void;
}

export interface HomeNavigationActions {
  openSystem: () => void;
  openInfo: () => void;
  handleTileClick: (index: number) => void;
  launchSelected: () => void;
  launchFromLibrary: (game: Game) => void;
  cancelSplash: () => void;
  backToRibbon: () => void;
  cancelDelete: () => void;
  jumpRibbon: (index: number) => void;
}

export function useHomeNavigationActions({
  level,
  setLevel,
  selected,
  displayGames,
  activeIndex,
  libraryOpen,
  drawerRef,
  launchSessionRef,
  onSelect,
  onCancelDelete,
  openLibraryView,
}: HomeNavigationActionsOptions): HomeNavigationActions {
  const openStore = useStoreLauncher();

  function openSystem() {
    playNav();
    setLevel("system");
  }

  function openInfo() {
    // Tuile permanente : pas de tiroir d'informations, pas d'options, pas de
    // trophées. Bas / Triangle n'ont donc aucun effet sur cette case.
    if (!selected || isPermanentTile(selected)) return;
    // Le curseur repart toujours du haut du tiroir, jamais de l'élément
    // précédemment survolé ou validé.
    drawerRef.current?.resetFocus();
    setLevel("info");
    playNav();
  }

  /**
   * Seul point d'ouverture des tuiles permanentes, partagé par le clic et la
   * validation clavier / manette. Aucune ne lance de processus.
   */
  function activatePermanentTile(tile: Game) {
    if (isLibraryGame(tile)) {
      if (libraryOpen) return;
      playEnterMenu();
      setLevel("ribbon");
      openLibraryView();
      return;
    }
    if (isStoreGame(tile)) openStore();
  }

  /** Clic sur une tuile : sélectionne l'index, puis ouvre l'écran ou le tiroir. */
  function handleTileClick(index: number) {
    const target = displayGames[index] ?? null;
    // Un clic sur une tuile permanente ouvre directement son écran, sans tiroir.
    if (target && isPermanentTile(target)) {
      if (index !== activeIndex) {
        playNav();
        onSelect(index);
      }
      activatePermanentTile(target);
      return;
    }
    if (level === "ribbon" && index === activeIndex) {
      openInfo();
      return;
    }
    if (index !== activeIndex) {
      playNav();
      onSelect(index);
    }
    setLevel("ribbon");
  }

  /**
   * Validation du jeu sélectionné (Croix, Démarrer, tiroir, menu rapide) :
   * une tuile permanente ouvre son écran, un vrai jeu part vers LaunchSession
   * avec l'identifiant du jeu affiché.
   */
  function launchSelected() {
    if (selected && isPermanentTile(selected)) {
      activatePermanentTile(selected);
      return;
    }
    launchSessionRef.current?.launchSelected();
  }

  function launchFromLibrary(game: Game) {
    launchSessionRef.current?.launchFromLibrary(game);
  }

  function cancelSplash() {
    launchSessionRef.current?.cancelSplash();
  }

  function backToRibbon() {
    playBack();
    setLevel("ribbon");
  }

  function cancelDelete() {
    playBack();
    onCancelDelete();
  }

  /**
   * Saut direct sur le ruban (gâchettes) : l'index est borné entre le
   * PlayStation Store (0) et la tuile Bibliothèque (dernière tuile).
   */
  function jumpRibbon(index: number) {
    if (displayGames.length === 0) return;
    const next = Math.max(0, Math.min(displayGames.length - 1, index));
    if (next === activeIndex) return;
    playNav();
    onSelect(next);
  }

  return {
    openSystem,
    openInfo,
    handleTileClick,
    launchSelected,
    launchFromLibrary,
    cancelSplash,
    backToRibbon,
    cancelDelete,
    jumpRibbon,
  };
}
