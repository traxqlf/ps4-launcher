/* Batterie de la manette : niveau lu via XInput sous Windows, rafraîchi
   toutes les 5 s tant que le moteur n'est pas en pause. Aucun profil, aucune
   visibilité ni navigation ici. */

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export interface ControllerBatteryOptions {
  /** Vrai pendant un lancement, une session de jeu ou une fenêtre masquée. */
  paused: boolean;
}

export function useControllerBattery({
  paused,
}: ControllerBatteryOptions): number | null {
  // Pourcentage de batterie de la manette (None hors Windows / sans manette).
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);

  // Batterie de la manette (XInput sous Windows) : rafraîchie toutes les 5 s,
  // pour faire apparaître l'icône dès la connexion et suivre la décharge.
  useEffect(() => {
    if (paused) return;
    let disposed = false;
    const read = () => {
      invoke<number | null>("get_controller_battery")
        .then((level) => {
          if (!disposed) setBatteryLevel(level);
        })
        .catch(() => {});
    };
    read();
    const timer = window.setInterval(read, 5000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [paused]);

  return batteryLevel;
}
