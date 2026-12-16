import { useEffect, useRef, useState } from "react";
import { hasSystemModifier } from "../hooks/useGamepad";
import {
  EQ_PRESETS,
  applyEqPreset,
  getAudioSettings,
  playBack,
  playEnterMenu,
  playNav,
  previewEffectsVolume,
  updateAudioSettings,
  type AudioSettings,
} from "../utils/ps4Audio";
import { AudioSettingsModal } from "./AudioSettingsModal";

// Panneau de mixage : Muet, Volume musique, Volume bruits, Normalisation,
// Préréglage, Basses, Médiums, Aigus.
const AUDIO_ROW_COUNT = 8;

export interface AudioPanelHandle {
  open: () => void;
  close: () => void;
}

export interface AudioPanelProps {
  /** État muet de la musique, partagé avec la barre de fonctions. */
  muted: boolean;
  onToggleMute: () => void;
  getGamepads?: (() => (Gamepad | null)[]) | null;
  onOpenChange: (open: boolean) => void;
  controlRef?: { current: AudioPanelHandle | null };
}

/**
 * Panneau « Paramètres audio et égaliseur ».
 *
 * Il possède son état d'ouverture, sa ligne de focus, ses réglages persistants
 * et toute la navigation locale (clavier en capture et boucle manette).
 * Le parent pilote l'ouverture/fermeture via `controlRef` et garde un miroir
 * de l'état ouvert pour le verrou global, le thème et le menu rapide.
 */
export function AudioPanel({
  muted,
  onToggleMute,
  getGamepads = null,
  onOpenChange,
  controlRef,
}: AudioPanelProps) {
  // Panneau « Paramètres audio et égaliseur » ouvert depuis le haut-parleur.
  const [isOpen, setIsOpen] = useState(false);
  const [audioIndex, setAudioIndex] = useState(0);
  const [audioSettings, setAudioSettingsState] =
    useState<AudioSettings>(getAudioSettings);
  const audioIndexRef = useRef(0);
  audioIndexRef.current = audioIndex;
  const lastAudioNav = useRef(0);

  function openPanel() {
    playEnterMenu();
    audioIndexRef.current = 0;
    setAudioIndex(0);
    setAudioSettingsState(getAudioSettings());
    setIsOpen(true);
    onOpenChange(true);
  }

  function closePanel() {
    playBack();
    setIsOpen(false);
    onOpenChange(false);
  }

  function focusAudioRow(index: number) {
    audioIndexRef.current = index;
    setAudioIndex(index);
  }

  function moveAudioRow(delta: number) {
    const next =
      (audioIndexRef.current + delta + AUDIO_ROW_COUNT) % AUDIO_ROW_COUNT;
    focusAudioRow(next);
    playNav();
  }

  function toggleNormalization() {
    setAudioSettingsState(
      updateAudioSettings({
        normalization: !getAudioSettings().normalization,
      }),
    );
    playNav();
  }

  /** Ajuste la ligne active : curseurs par pas de 5 %, bandes par pas de 1 dB. */
  function adjustAudioRow(direction: -1 | 1) {
    const row = audioIndexRef.current;
    const current = getAudioSettings();

    if (row === 0) {
      // Le clic de confirmation doit rester audible après réactivation.
      onToggleMute();
      return;
    }

    if (row === 1) {
      setAudioSettingsState(
        updateAudioSettings({
          themeVolume: current.themeVolume + direction * 0.05,
        }),
      );
    } else if (row === 2) {
      setAudioSettingsState(
        updateAudioSettings({
          effectsVolume: current.effectsVolume + direction * 0.05,
        }),
      );
      // Aperçu immédiat : on entend le nouveau niveau à chaque cran.
      previewEffectsVolume();
    } else if (row === 3) {
      toggleNormalization();
      return;
    } else if (row === 4) {
      const match = EQ_PRESETS.findIndex(
        (preset) =>
          preset.low === current.eqLow &&
          preset.mid === current.eqMid &&
          preset.high === current.eqHigh,
      );
      const next =
        EQ_PRESETS[
          (match + direction + EQ_PRESETS.length) % EQ_PRESETS.length
        ];
      setAudioSettingsState(applyEqPreset(next.id));
    } else if (row === 5) {
      setAudioSettingsState(
        updateAudioSettings({ eqLow: current.eqLow + direction }),
      );
    } else if (row === 6) {
      setAudioSettingsState(
        updateAudioSettings({ eqMid: current.eqMid + direction }),
      );
    } else {
      setAudioSettingsState(
        updateAudioSettings({ eqHigh: current.eqHigh + direction }),
      );
    }
    playNav();
  }

  function activateAudioRow() {
    const row = audioIndexRef.current;
    if (row === 0) {
      onToggleMute();
      return;
    }
    if (row === 3) {
      toggleNormalization();
      return;
    }
    // Croix pousse aussi les curseurs, comme la croix directionnelle.
    adjustAudioRow(1);
  }

  function setAudioBand(band: "low" | "mid" | "high", value: number) {
    const db = Math.max(-12, Math.min(12, value));
    setAudioSettingsState(
      updateAudioSettings(
        band === "low"
          ? { eqLow: db }
          : band === "mid"
            ? { eqMid: db }
            : { eqHigh: db },
      ),
    );
  }

  // Le clavier et la manette lisent toujours les actions du dernier rendu :
  // les réglages changent sans réabonner les écouteurs à chaque frappe.
  const keyDownRef = useRef<(event: KeyboardEvent) => void>(() => {});
  keyDownRef.current = (event) => {
    if (hasSystemModifier(event)) return;
    const id = event.key.toLowerCase();
    const up = id === "arrowup" || id === "z";
    const down = id === "arrowdown" || id === "s";
    const left = id === "arrowleft" || id === "q";
    const right = id === "arrowright" || id === "d";
    const confirm = id === "a" || event.key === "Enter";
    const cancel = id === "b" || id === "escape" || id === "backspace";
    if (!up && !down && !left && !right && !confirm && !cancel) return;

    // La modale garde la main : aucun raccourci global ne passe.
    event.preventDefault();
    event.stopImmediatePropagation();

    if (cancel) {
      closePanel();
      return;
    }
    if (up || down) {
      const now = performance.now();
      if (event.repeat && now - lastAudioNav.current < 150) return;
      lastAudioNav.current = now;
      moveAudioRow(up ? -1 : 1);
      return;
    }
    if (left || right) {
      // Les bascules ne réagissent qu'à un nouvel appui.
      const row = audioIndexRef.current;
      if ((row === 0 || row === 3) && event.repeat) return;
      adjustAudioRow(left ? -1 : 1);
      return;
    }
    if (!event.repeat) activateAudioRow();
  };

  const actionsRef = useRef({
    moveAudioRow,
    adjustAudioRow,
    activateAudioRow,
    closePanel,
  });
  actionsRef.current = {
    moveAudioRow,
    adjustAudioRow,
    activateAudioRow,
    closePanel,
  };
  const getGamepadsRef = useRef(getGamepads);
  getGamepadsRef.current = getGamepads;

  // Clavier du panneau : ↑↓ / Z S changent de ligne, ←→ / Q D ajustent, Rond ferme.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => keyDownRef.current(event);
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isOpen]);

  // Manette : D-pad / stick pour les lignes et les curseurs, Croix / Rond.
  useEffect(() => {
    if (!isOpen) return;
    let frame = 0;
    let lastMove = 0;
    let lastAdjust = 0;
    let lastConfirm = false;
    let lastCancel = false;
    let lastLeft = false;
    let lastRight = false;

    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      let up = false;
      let down = false;
      let left = false;
      let right = false;
      let confirm = false;
      let cancel = false;

      for (const pad of getGamepadsRef.current?.() ?? []) {
        if (!pad?.connected) continue;
        up = up || Boolean(pad.buttons[12]?.pressed) || pad.axes[1] < -0.5;
        down =
          down || Boolean(pad.buttons[13]?.pressed) || pad.axes[1] > 0.5;
        left = left || Boolean(pad.buttons[14]?.pressed) || pad.axes[0] < -0.5;
        right =
          right || Boolean(pad.buttons[15]?.pressed) || pad.axes[0] > 0.5;
        confirm = confirm || Boolean(pad.buttons[0]?.pressed);
        cancel = cancel || Boolean(pad.buttons[1]?.pressed);
      }

      const actions = actionsRef.current;
      if ((up || down) && time - lastMove >= 180) {
        lastMove = time;
        actions.moveAudioRow(up ? -1 : 1);
      }

      const row = audioIndexRef.current;
      if (row === 0 || row === 3) {
        if (left && !lastLeft) actions.adjustAudioRow(-1);
        if (right && !lastRight) actions.adjustAudioRow(1);
      } else if ((left || right) && time - lastAdjust >= 110) {
        lastAdjust = time;
        actions.adjustAudioRow(left ? -1 : 1);
      }

      if (confirm && !lastConfirm) actions.activateAudioRow();
      if (cancel && !lastCancel) actions.closePanel();
      lastConfirm = confirm;
      lastCancel = cancel;
      lastLeft = left;
      lastRight = right;
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  if (controlRef) {
    controlRef.current = { open: openPanel, close: closePanel };
  }

  return (
    <AudioSettingsModal
      open={isOpen}
      index={audioIndex}
      settings={audioSettings}
      muted={muted}
      onClose={closePanel}
      onFocusRow={focusAudioRow}
      onToggleMute={onToggleMute}
      onToggleNormalization={toggleNormalization}
      onThemeVolume={(value) =>
        setAudioSettingsState(
          updateAudioSettings({ themeVolume: value / 100 }),
        )
      }
      onEffectsVolume={(value) =>
        setAudioSettingsState(
          updateAudioSettings({ effectsVolume: value / 100 }),
        )
      }
      onPreset={(id) => {
        focusAudioRow(4);
        setAudioSettingsState(applyEqPreset(id));
        playNav();
      }}
      onBand={setAudioBand}
    />
  );
}
