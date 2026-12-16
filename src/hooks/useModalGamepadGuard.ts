/* Lecture des vraies manettes et garde de fermeture des modales : capture
   l'API avant tout masquage local et maintient l'accueil verrouillé jusqu'au
   relâchement des boutons (Croix / Rond) et au moins 200 ms. Aucune navigation
   clavier / manette ici. */

import { useEffect, useRef, useState } from "react";

export interface ModalGamepadGuardOptions {
  /** Une modale, la Bibliothèque ou « Ajouter un jeu » est ouverte. */
  modalOpen: boolean;
}

export interface ModalGamepadGuardController {
  /** Vrai tant que l'appui de fermeture peut encore être enfoncé. */
  modalGuard: boolean;
  /** Lecture des vraies manettes, capturée avant tout masquage local. */
  realGamepads: (() => (Gamepad | null)[]) | null;
  /** Arme la garde après la fermeture d'une modale. */
  armModalGuard: () => void;
}

export function useModalGamepadGuard({
  modalOpen,
}: ModalGamepadGuardOptions): ModalGamepadGuardController {
  // Une modale refermée (Trophées, Profil) ne doit pas rejouer l'appui qui l'a
  // fermée : l'accueil reste verrouillé jusqu'au relâchement de Croix / Rond.
  const [modalGuard, setModalGuard] = useState(false);

  // Le panneau masque les manettes aux hooks globaux : on lit la vraie API ici.
  const realGamepads = useRef<(() => (Gamepad | null)[]) | null>(null);
  if (realGamepads.current === null) {
    realGamepads.current = navigator.getGamepads
      ? navigator.getGamepads.bind(navigator)
      : null;
  }

  function armModalGuard() {
    setModalGuard(true);
  }

  // Rond / Échap utilisés pour fermer une modale peuvent encore être enfoncés
  // à l'instant du démontage : on attend leur relâchement (comme pour les
  // options de lancement) avant de rendre la main au ruban et à la barre.
  useEffect(() => {
    if (!modalGuard || modalOpen) return;
    const startedAt = performance.now();
    let frame = 0;
    const tick = (time: number) => {
      const stillPressed = (realGamepads.current?.() ?? []).some(
        (pad) => pad?.connected && pad.buttons.some((button) => button.pressed),
      );
      if (time - startedAt < 200 || stillPressed) {
        frame = requestAnimationFrame(tick);
        return;
      }
      setModalGuard(false);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [modalGuard, modalOpen]);

  return {
    modalGuard,
    realGamepads: realGamepads.current,
    armModalGuard,
  };
}
