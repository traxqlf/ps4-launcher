/* Navigation de l'accueil : niveau d'interface, verrouillage des entrées,
   verrou global des hooks de manette et assemblage des commandes. Le mapping
   clavier / manette vit dans useHomeInputMapping et les règles des tuiles et
   des commandes dans useHomeNavigationActions. */

import { useEffect, useRef, useState, type RefObject } from "react";
import type { FunctionBarHandle } from "../components/FunctionBar";
import type { InfoDrawerHandle } from "../components/InfoDrawer";
import type { LaunchSessionHandle } from "../components/LaunchSession";
import type { QuickMenuHubHandle } from "../components/QuickMenuHub";
import type { RibbonMode } from "../components/Ps4Ribbon";
import { setGlobalGamepadLock } from "./useGamepad";
import { useHomeInputMapping } from "./useHomeInputMapping";
import { useHomeNavigationActions } from "./useHomeNavigationActions";
import type { Game } from "../types";

export interface HomeNavigationOptions {
  ready: boolean;
  selected: Game | null;
  displayGames: Game[];
  activeIndex: number;
  pendingDeleteId: string | null;
  launchingGame: Game | null;
  libraryOpen: boolean;
  modalOpen: boolean;
  modalGuard: boolean;
  launchSessionRef: RefObject<LaunchSessionHandle | null>;
  quickHubRef: RefObject<QuickMenuHubHandle | null>;
  onSelect: (index: number) => void;
  onCancelDelete: () => void;
  openProfile: () => void;
  openLibraryView: () => void;
}

export interface HomeNavigation {
  level: RibbonMode;
  setLevel: (level: RibbonMode) => void;
  systemFocused: boolean;
  inputBlocked: boolean;
  headerRef: RefObject<FunctionBarHandle | null>;
  drawerRef: RefObject<InfoDrawerHandle | null>;
  /** Clic sur une tuile du ruban : sélection, écran permanent ou tiroir. */
  handleTileClick: (index: number) => void;
  backToRibbon: () => void;
  launchSelected: () => void;
  launchFromLibrary: (game: Game) => void;
}

export function useHomeNavigation({
  ready,
  selected,
  displayGames,
  activeIndex,
  pendingDeleteId,
  launchingGame,
  libraryOpen,
  modalOpen,
  modalGuard,
  launchSessionRef,
  quickHubRef,
  onSelect,
  onCancelDelete,
  openProfile,
  openLibraryView,
}: HomeNavigationOptions): HomeNavigation {
  const [level, setLevel] = useState<RibbonMode>("ribbon");
  // Barre de fonctions : navigation manette déléguée au composant dédié.
  const headerRef = useRef<FunctionBarHandle | null>(null);
  const drawerRef = useRef<InfoDrawerHandle | null>(null);
  const {
    openSystem,
    openInfo,
    handleTileClick,
    launchSelected,
    launchFromLibrary,
    cancelSplash,
    backToRibbon,
    cancelDelete,
    jumpRibbon,
  } = useHomeNavigationActions({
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
  });

  const systemFocused = level === "system";
  // Toutes les entrées de l'accueil sont neutralisées pendant une modale, un
  // démarrage de jeu, la Bibliothèque, et jusqu'au relâchement des boutons qui
  // ont refermé l'écran précédent.
  const inputBlocked =
    !ready ||
    modalOpen ||
    modalGuard ||
    launchingGame !== null ||
    libraryOpen;

  // Le hook gamepad global d'App ne doit ni changer de jeu ni lancer pendant
  // que la barre de fonctions ou le panneau bas d'un jeu tient la navigation,
  // qu'un jeu démarre ou qu'une modale est ouverte (elle lit elle-même les
  // manettes). Tant que le focus n'est pas strictement sur le ruban, Gauche /
  // Droite restent donc confinés à la zone active.
  useEffect(() => {
    setGlobalGamepadLock(
      !ready || level !== "ribbon" || modalOpen || launchingGame !== null,
    );
    return () => setGlobalGamepadLock(false);
  }, [ready, level, modalOpen, launchingGame]);

  useEffect(() => {
    // Nouveau jeu sélectionné : le tiroir repart de son premier élément.
    drawerRef.current?.resetFocus();
    setLevel("ribbon");
  }, [selected?.id]);

  useHomeInputMapping({
    level,
    inputBlocked,
    launchingGame,
    pendingDeleteId,
    selected,
    displayGames,
    activeIndex,
    headerRef,
    drawerRef,
    quickHubRef,
    openSystem,
    backToRibbon,
    openProfile,
    cancelDelete,
    openInfo,
    launchSelected,
    cancelSplash,
    jumpRibbon,
  });

  return {
    level,
    setLevel,
    systemFocused,
    inputBlocked,
    headerRef,
    drawerRef,
    handleTileClick,
    backToRibbon,
    launchSelected,
    launchFromLibrary,
  };
}
