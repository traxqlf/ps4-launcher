/**
 * Retour haptique PS4 (dual-rumble). Ne lève jamais d'erreur : l'API peut
 * manquer (macOS, manette filaire sans vibreur, navigateur sans support), dans
 * ce cas le son système reste seul.
 */
export function triggerHaptic(
  durationMs = 120,
  weakMagnitude = 0.35,
  strongMagnitude = 0.6,
) {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.getGamepads !== "function"
  ) {
    return;
  }

  try {
    for (const pad of navigator.getGamepads() ?? []) {
      if (!pad?.connected) continue;
      const actuator = (
        pad as Gamepad & {
          vibrationActuator?: {
            playEffect?: (
              type: string,
              params: Record<string, number>,
            ) => Promise<unknown> | undefined;
          };
        }
      ).vibrationActuator;
      if (!actuator?.playEffect) continue;

      const effect = actuator.playEffect("dual-rumble", {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude,
        strongMagnitude,
      });
      if (effect && typeof effect.catch === "function") {
        void effect.catch(() => {});
      }
    }
  } catch {
    // Vibreur indisponible : on ne perturbe jamais le son ni la navigation.
  }
}
