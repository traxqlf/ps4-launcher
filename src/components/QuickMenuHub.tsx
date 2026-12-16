/* Enchaînement du menu rapide PS4 et de la liste des notifications.
   Le composant possède l'ouverture, la ligne active, le passage menu rapide
   → notifications, les actions de chaque ligne et le bouton PS (touche
   P / Home, ou manette via handlePsButton). Ps4QuickMenu et
   Ps4NotificationsPanel gardent leur navigation locale ; Ps4Home fournit les
   actions (lancement, audio, alimentation) et garde un miroir « ouvert » pour
   son verrou global d'entrées. */

import { useEffect, useRef, useState } from "react";
import type { Game } from "../types";
import { hasSystemModifier, isTypingTarget } from "../hooks/useGamepad";
import { playBack, playEnterMenu } from "../utils/ps4Audio";
import { isPermanentTile } from "../utils/permanentTiles";
import { Ps4NotificationsPanel } from "./Ps4NotificationsPanel";
import { useNotificationHistory } from "./Ps4Notification";
import { Ps4QuickMenu, type Ps4QuickRow } from "./Ps4QuickMenu";

type HubOverlay = "quick" | "notifications" | null;

export interface QuickMenuHubHandle {
  /** Bouton PS de la manette (ou touche P / Home). */
  handlePsButton: () => void;
}

export interface QuickMenuHubProps {
  ready: boolean;
  launchingGame: boolean;
  gameSessionActive: boolean;
  libraryOpen: boolean;
  addOpen: boolean;
  optionsOpen: boolean;
  trophiesOpen: boolean;
  profileOpen: boolean;
  audioOpen: boolean;
  selectedGame: Game | null;
  username: string;
  audioMuted: boolean;
  getGamepads?: (() => (Gamepad | null)[]) | null;
  onOpenAudio: () => void;
  onCloseAudio: () => void;
  onLaunchSelected: () => void | Promise<void>;
  onQuit: () => void;
  onOpenChange: (open: boolean) => void;
  controlRef?: { current: QuickMenuHubHandle | null };
}

export function QuickMenuHub({
  ready,
  launchingGame,
  gameSessionActive,
  libraryOpen,
  addOpen,
  optionsOpen,
  trophiesOpen,
  profileOpen,
  audioOpen,
  selectedGame,
  username,
  audioMuted,
  getGamepads,
  onOpenAudio,
  onCloseAudio,
  onLaunchSelected,
  onQuit,
  onOpenChange,
  controlRef,
}: QuickMenuHubProps) {
  // Un seul panneau superposé à la fois : menu rapide ou liste des
  // notifications. Chaque transition passe par commitOverlay pour garder le
  // miroir du parent synchronisé.
  const [overlay, setOverlay] = useState<HubOverlay>(null);
  const [quickIndex, setQuickIndex] = useState(0);
  const { unread } = useNotificationHistory();
  const quickOpen = overlay === "quick";
  const notificationsOpen = overlay === "notifications";

  // Jeu proposé en tête du menu rapide (jamais une tuile permanente).
  const app =
    selectedGame && !isPermanentTile(selectedGame)
      ? { title: selectedGame.title, coverUrl: selectedGame.cover_url }
      : null;

  function commitOverlay(next: HubOverlay) {
    setOverlay(next);
    onOpenChange(next !== null);
  }

  function openQuickMenu() {
    if (!ready || launchingGame || gameSessionActive) return;
    playEnterMenu();
    setQuickIndex(0);
    commitOverlay("quick");
  }

  function closeQuickMenu() {
    playBack();
    commitOverlay(null);
  }

  function focusQuickRow(index: number) {
    setQuickIndex(index);
  }

  function openNotifications() {
    playEnterMenu();
    commitOverlay("notifications");
  }

  function closeNotifications() {
    playBack();
    commitOverlay(null);
  }

  function selectQuickRow(row: Ps4QuickRow) {
    if (row === "app") {
      commitOverlay(null);
      void onLaunchSelected();
      return;
    }
    if (row === "audio") {
      // Le menu rapide reste monté sous le panneau audio : Rond le retrouve.
      onOpenAudio();
      return;
    }
    if (row === "notifications") {
      openNotifications();
      return;
    }
    commitOverlay(null);
    onQuit();
  }

  /**
   * Bouton PS de la manette (ou touche P / Home) : ouvre le menu rapide, le
   * referme, ou ferme le panneau audio / la liste des notifications ouverts
   * par-dessus, comme sur PS4.
   */
  function handlePsButton() {
    if (!ready || launchingGame || gameSessionActive || libraryOpen || addOpen) {
      return;
    }
    if (notificationsOpen) {
      playBack();
      commitOverlay(null);
      return;
    }
    if (audioOpen) {
      onCloseAudio();
      commitOverlay(null);
      return;
    }
    if (optionsOpen || trophiesOpen || profileOpen) return;
    if (quickOpen) closeQuickMenu();
    else openQuickMenu();
  }

  const psButtonRef = useRef(handlePsButton);
  psButtonRef.current = handlePsButton;

  if (controlRef) {
    controlRef.current = { handlePsButton };
  }

  // Touche P ou Home : équivalent clavier du bouton PS.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasSystemModifier(event)) return;
      const id = event.key.toLowerCase();
      if (id !== "p" && id !== "home") return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      psButtonRef.current();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  return (
    <>
      <Ps4QuickMenu
        open={quickOpen}
        suspended={audioOpen || launchingGame}
        index={quickIndex}
        app={app}
        username={username}
        audioMuted={audioMuted}
        unread={unread}
        getGamepads={getGamepads}
        onFocus={focusQuickRow}
        onSelect={selectQuickRow}
        onClose={closeQuickMenu}
      />

      <Ps4NotificationsPanel
        open={notificationsOpen}
        getGamepads={getGamepads}
        onClose={closeNotifications}
      />
    </>
  );
}
