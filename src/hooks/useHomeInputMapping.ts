/* Mapping clavier / manette de l'accueil : traduit les entrées de useGamepad
   en commandes selon le niveau et le verrouillage des entrées. Aucun état
   propre, aucun son et aucune règle métier ici. */

import type { RefObject } from "react";
import type { FunctionBarHandle } from "../components/FunctionBar";
import type { InfoDrawerHandle } from "../components/InfoDrawer";
import type { QuickMenuHubHandle } from "../components/QuickMenuHub";
import type { RibbonMode } from "../components/Ps4Ribbon";
import { useGamepad } from "./useGamepad";
import type { Game } from "../types";

export interface HomeInputMappingOptions {
  level: RibbonMode;
  inputBlocked: boolean;
  launchingGame: Game | null;
  pendingDeleteId: string | null;
  selected: Game | null;
  displayGames: Game[];
  activeIndex: number;
  headerRef: RefObject<FunctionBarHandle | null>;
  drawerRef: RefObject<InfoDrawerHandle | null>;
  quickHubRef: RefObject<QuickMenuHubHandle | null>;
  openSystem: () => void;
  backToRibbon: () => void;
  openProfile: () => void;
  cancelDelete: () => void;
  openInfo: () => void;
  launchSelected: () => void;
  cancelSplash: () => void;
  jumpRibbon: (index: number) => void;
}

export function useHomeInputMapping({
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
}: HomeInputMappingOptions): void {
  // Gauche/Droite : ruban via App, barre de fonctions en mode système, et
  // grille 2D du panneau bas quand un jeu est ouvert. Le verrou global empêche
  // App de faire défiler le ruban dans ces deux dernières zones.
  useGamepad({
    onLeft: inputBlocked
      ? undefined
      : level === "system"
        ? () => headerRef.current?.move(-1)
        : level === "info"
          ? () => drawerRef.current?.step("left")
          : undefined,
    onRight: inputBlocked
      ? undefined
      : level === "system"
        ? () => headerRef.current?.move(1)
        : level === "info"
          ? () => drawerRef.current?.step("right")
          : undefined,
    onUp:
      inputBlocked || level === "system"
        ? undefined
        : () => {
            if (level === "info") drawerRef.current?.step("up");
            else openSystem();
          },
    onDown: inputBlocked
      ? undefined
      : () => {
          if (level === "info") drawerRef.current?.step("down");
          else if (level === "system") headerRef.current?.leave();
          else if (selected) openInfo();
        },
    onConfirm: inputBlocked
      ? undefined
      : level === "system"
        ? () => headerRef.current?.activate()
        : level === "info"
          ? () => drawerRef.current?.activate()
          : launchSelected,
    onOptions: inputBlocked
      ? undefined
      : level === "system"
        ? openProfile
        : () => {
            if (level === "info") backToRibbon();
            else openInfo();
          },
    onBack: launchingGame
      ? cancelSplash
      : inputBlocked
        ? undefined
        : () => {
            // Rond annule d'abord la confirmation de suppression, sans quitter le tiroir.
            if (pendingDeleteId) {
              cancelDelete();
            } else if (level === "system") {
              headerRef.current?.leave();
            } else if (level !== "ribbon") {
              backToRibbon();
            }
          },
    // Gâchettes uniquement sur le ruban : le menu du haut et le tiroir gardent
    // leur navigation propre.
    onL1:
      inputBlocked || level !== "ribbon"
        ? undefined
        : () => jumpRibbon(activeIndex - 4),
    onR1:
      inputBlocked || level !== "ribbon"
        ? undefined
        : () => jumpRibbon(activeIndex + 4),
    onL2:
      inputBlocked || level !== "ribbon" ? undefined : () => jumpRibbon(0),
    onR2:
      inputBlocked || level !== "ribbon"
        ? undefined
        : () => jumpRibbon(displayGames.length - 1),
    onPs: () => quickHubRef.current?.handlePsButton(),
  });
}
