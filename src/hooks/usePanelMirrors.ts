/* Miroirs des panneaux Audio et QuickMenu : leur état réel et leur navigation
   vivent dans les composants enfants ; ce hook garde les miroirs lus par le
   verrou global, le thème et le menu rapide, ainsi que leurs références de
   contrôle. Aucun état de modale ni navigation clavier / manette ici. */

import { useRef, useState } from "react";
import type { AudioPanelHandle } from "../components/AudioPanel";
import type { QuickMenuHubHandle } from "../components/QuickMenuHub";

export interface PanelMirrors {
  audioOpen: boolean;
  audioPanelRef: { current: AudioPanelHandle | null };
  setAudioOpen: (open: boolean) => void;
  openAudioPanel: () => void;
  closeAudioPanel: () => void;
  quickOverlayOpen: boolean;
  quickHubRef: { current: QuickMenuHubHandle | null };
  setQuickOverlayOpen: (open: boolean) => void;
}

export function usePanelMirrors(): PanelMirrors {
  // Panneau « Paramètres audio et égaliseur » : l'état et la navigation vivent
  // dans AudioPanel ; ce miroir sert au verrou global, au thème et au menu rapide.
  const [audioOpen, setAudioOpen] = useState(false);
  const audioPanelRef = useRef<AudioPanelHandle | null>(null);
  // Menu rapide et notifications : l'état et l'enchaînement vivent dans
  // QuickMenuHub ; ce miroir sert au verrou global des entrées.
  const [quickOverlayOpen, setQuickOverlayOpen] = useState(false);
  const quickHubRef = useRef<QuickMenuHubHandle | null>(null);

  function openAudioPanel() {
    audioPanelRef.current?.open();
  }

  function closeAudioPanel() {
    audioPanelRef.current?.close();
  }

  return {
    audioOpen,
    audioPanelRef,
    setAudioOpen,
    openAudioPanel,
    closeAudioPanel,
    quickOverlayOpen,
    quickHubRef,
    setQuickOverlayOpen,
  };
}
