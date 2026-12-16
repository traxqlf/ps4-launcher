/* Focus, clavier et actions internes du tiroir d'informations : grille de
   navigation, répétition lente, validation, suppression et retour en haut.
   Le rendu et les styles restent dans InfoDrawer. */

import { useEffect, useRef, useState, type RefObject } from "react";
import { getInputMode, hasSystemModifier, isTypingTarget } from "./useGamepad";
import {
  playBack,
  playConfirm,
  playDialogYes,
  playNav,
  playNegative,
} from "../utils/ps4Audio";

// Éléments interactifs du tiroir, disposés comme à l'écran : « Démarrer » sous
// la jaquette à gauche, la colonne des cartes à droite, puis la rangée du bas.
type DrawerFocus =
  | "start"
  | "trophies"
  | "launch_options"
  | "refresh_art"
  | "pin_game"
  | "remove_game";

export type DrawerDirection = "up" | "down" | "left" | "right";

// Index 0 du tiroir : la carte Trophées, tout en haut de la colonne de droite.
// C'est toujours là que le curseur repart à l'ouverture.
const DRAWER_TOP: DrawerFocus = "trophies";

export interface InfoDrawerHandle {
  /** Remet le curseur sur la carte Trophées (ouverture, changement de jeu). */
  resetFocus: () => void;
  /** Déplace le curseur dans la grille du tiroir (croix directionnelle). */
  step: (direction: DrawerDirection) => void;
  /** Valide l'élément qui porte le curseur (Croix / Entrée). */
  activate: () => void;
}

export interface InfoDrawerFocusOptions {
  open: boolean;
  inputBlocked: boolean;
  gameId: string | undefined;
  permanent: boolean;
  busy: boolean;
  refreshingArtwork: boolean;
  deletePending: boolean;
  controlRef?: { current: InfoDrawerHandle | null };
  onClose: () => void;
  onLaunch: () => void;
  onOpenTrophies: () => void;
  onOpenOptions: () => void;
  onRefreshArtwork: () => void;
  onTogglePin: () => void;
  onRequestDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}

interface InfoDrawerFocusController {
  focus: DrawerFocus;
  scrollRef: RefObject<HTMLDivElement | null>;
  resetFocus: () => void;
  step: (direction: DrawerDirection) => void;
  activate: () => void;
  focusFromPointer: (next: DrawerFocus) => void;
  requestDelete: () => void;
  confirmDelete: () => void;
  cancelDelete: () => void;
}

export function useInfoDrawerFocus({
  open,
  inputBlocked,
  gameId,
  permanent,
  busy,
  refreshingArtwork,
  deletePending,
  controlRef,
  onClose,
  onLaunch,
  onOpenTrophies,
  onOpenOptions,
  onRefreshArtwork,
  onTogglePin,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: InfoDrawerFocusOptions): InfoDrawerFocusController {
  const [focus, setFocus] = useState<DrawerFocus>(DRAWER_TOP);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastNavRef = useRef(0);
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});

  function resetFocus() {
    focusRef.current = DRAWER_TOP;
    setFocus(DRAWER_TOP);
  }

  function requestDelete() {
    // Tuiles permanentes : aucune suppression possible.
    if (permanent) return;
    playNegative();
    onRequestDelete();
  }

  function confirmDelete() {
    playDialogYes();
    onConfirmDelete();
  }

  function cancelDelete() {
    playBack();
    onCancelDelete();
  }

  /**
   * Survol souris : on ne suit que le déplacement réel du pointeur. Un
   * `mouseenter` suffirait à voler le focus quand le tiroir glisse sous un
   * pointeur immobile (il atterrissait alors sur « Supprimer du launcher »).
   */
  function focusFromPointer(next: DrawerFocus) {
    if (getInputMode() !== "mouse") return;
    if (focusRef.current === next) return;
    focusRef.current = next;
    setFocus(next);
  }

  /**
   * Déplace le curseur interne du tiroir selon la grille affichée. Les flèches
   * ne peuvent jamais quitter la zone basse horizontalement : seul Haut depuis
   * la rangée supérieure (ou Rond / Échap) rend la main au ruban.
   */
  function step(direction: DrawerDirection) {
    // Tuile permanente : seul Haut rend la main au ruban, le reste est inerte.
    if (permanent) {
      if (direction === "up") onClose();
      return;
    }

    const current = focusRef.current;
    let next: DrawerFocus | null = null;

    if (direction === "left") {
      // Colonne de droite → Démarrer, puis rangée d'actions de droite à gauche.
      if (current === "remove_game") next = "pin_game";
      else if (current === "pin_game") next = "refresh_art";
      else if (current === "trophies" || current === "launch_options")
        next = "start";
    } else if (direction === "right") {
      // Démarrer → carte Trophées ; rangée d'actions de gauche à droite.
      if (current === "start") next = "trophies";
      else if (current === "refresh_art") next = "pin_game";
      else if (current === "pin_game") next = "remove_game";
    } else if (direction === "down") {
      if (current === "start") next = "trophies";
      else if (current === "trophies") next = "launch_options";
      else if (current === "launch_options") next = "refresh_art";
      // Bas depuis la rangée d'actions : rien (on ne remonte jamais au ruban).
    } else if (current === "launch_options") {
      next = "trophies";
    } else if (
      current === "refresh_art" ||
      current === "pin_game" ||
      current === "remove_game"
    ) {
      next = "launch_options";
    } else {
      // Haut uniquement depuis la rangée supérieure : retour au ruban.
      onClose();
      return;
    }

    if (!next || next === current) return;
    focusRef.current = next;
    setFocus(next);
    playNav();
  }

  /** Valide l'élément du tiroir qui porte le curseur. */
  function activate() {
    // Une tuile permanente n'a qu'une action : ouvrir son écran dédié.
    if (permanent) {
      onLaunch();
      return;
    }

    switch (focusRef.current) {
      case "start":
        onLaunch();
        return;
      case "trophies":
        onOpenTrophies();
        return;
      case "launch_options":
        onOpenOptions();
        return;
      case "refresh_art":
        if (refreshingArtwork || busy) return;
        playConfirm();
        onRefreshArtwork();
        return;
      case "pin_game":
        onTogglePin();
        return;
      case "remove_game":
        // Pendant la confirmation, la rangée Oui / Non remplace le bouton.
        if (deletePending) {
          confirmDelete();
          return;
        }
        onRequestDelete();
        return;
    }
  }

  keyHandlerRef.current = (event) => {
    if (hasSystemModifier(event)) return;
    if (isTypingTarget(event.target)) return;

    const id = event.key.toLowerCase();
    const up = id === "arrowup" || id === "z";
    const down = id === "arrowdown" || id === "s";
    const left = id === "arrowleft" || id === "q";
    const right = id === "arrowright" || id === "d";
    const confirm = id === "a" || event.key === "Enter";
    const back = id === "b" || id === "escape" || id === "backspace";
    if (!up && !down && !left && !right && !confirm && !back) return;

    // Zone verrouillée : aucun raccourci global (ruban, lancement) ne passe.
    event.preventDefault();
    event.stopImmediatePropagation();

    if (back) {
      if (deletePending) cancelDelete();
      else onClose();
      return;
    }
    if (confirm) {
      if (event.repeat) return;
      activate();
      return;
    }

    // Appui maintenu : répétition lente, comme la croix directionnelle.
    const now = performance.now();
    if (event.repeat && now - lastNavRef.current < 160) return;
    lastNavRef.current = now;

    step(up ? "up" : down ? "down" : left ? "left" : "right");
  };

  // Écouteur en phase capture : il passe avant le hook gamepad global d'App,
  // qui sinon change de jeu (et ferme le tiroir) sur Gauche / Droite.
  useEffect(() => {
    if (!open || inputBlocked) return;
    const onKeyDown = (event: KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, inputBlocked]);

  // Le tiroir s'ouvre toujours sur son sommet, même après avoir été déroulé.
  useEffect(() => {
    if (!open) return;
    scrollRef.current?.scrollTo?.({ top: 0 });
  }, [open, gameId]);

  if (controlRef) controlRef.current = { resetFocus, step, activate };

  return {
    focus,
    scrollRef,
    resetFocus,
    step,
    activate,
    focusFromPointer,
    requestDelete,
    confirmDelete,
    cancelDelete,
  };
}
