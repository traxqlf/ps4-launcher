/* Ouverture externe du PlayStation Store : une seule ouverture par 500 ms,
   via le plugin opener de Tauri avec repli sur `window.open`. Aucune
   navigation clavier / manette ni autre état du ruban ici. */

import { useRef } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { playDialogYes } from "../utils/ps4Audio";

// Seule fonction de la tuile permanente : ouvrir ce site dans le navigateur
// par défaut du système. Aucun processus de jeu n'est lancé.
const PS_STORE_URL = "https://steamrip.com";

export function useStoreLauncher(): () => void {
  // Une validation clavier peut aussi activer le bouton qui a le focus : on
  // n'ouvre qu'une seule fenêtre par appui.
  const lastStoreOpen = useRef(0);

  function openStore() {
    const now = performance.now();
    if (now - lastStoreOpen.current < 500) return;
    lastStoreOpen.current = now;
    playDialogYes();
    void openUrl(PS_STORE_URL).catch((cause) => {
      console.error("Ouverture du PlayStation Store:", cause);
      window.open(PS_STORE_URL, "_blank", "noopener,noreferrer");
    });
  }

  return openStore;
}
