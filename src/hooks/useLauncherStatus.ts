/* Statut du launcher : composition du profil, de la visibilité de la fenêtre
   et de la batterie manette. Une seule source pour le « 0 % de CPU en jeu ». */

import { useProfile, type ProfileController } from "./useProfile";
import { useWindowVisibility } from "./useWindowVisibility";
import { useControllerBattery } from "./useControllerBattery";

export interface UseLauncherStatusOptions {
  launching: boolean;
  gameSessionActive: boolean;
}

export interface LauncherStatus extends ProfileController {
  batteryLevel: number | null;
  /** Vrai quand la fenêtre est masquée ou minimisée. */
  appHidden: boolean;
  /** Vrai pendant un lancement, une session de jeu ou fenêtre masquée. */
  enginePaused: boolean;
}

export function useLauncherStatus({
  launching,
  gameSessionActive,
}: UseLauncherStatusOptions): LauncherStatus {
  // Même ordre que les effets historiques : visibilité, profil, batterie.
  const appHidden = useWindowVisibility();
  const { profile, setProfile } = useProfile();
  // Jeu lancé, session en cours ou fenêtre masquée : les minuteries de
  // l'interface (horloge, batterie, file de thèmes) sont coupées pour tenir le
  // « 0 % de CPU en jeu » promis par le README.
  const enginePaused = launching || gameSessionActive || appHidden;
  const batteryLevel = useControllerBattery({ paused: enginePaused });

  return {
    profile,
    setProfile,
    batteryLevel,
    appHidden,
    enginePaused,
  };
}
