/**
 * Réglages audio persistants du launcher (mixage, normalisation, égaliseur).
 * Logique pure, séparée du moteur Web Audio de ps4Audio.ts : validation et
 * bornage testables sans AudioContext.
 */

export type EqPresetId = "balanced" | "deep" | "ps4" | "clear";

export interface AudioSettings {
  /** 0 → 1 : plafonné à 100 %, jamais au-delà. */
  themeVolume: number;
  /** 0 → 1, appliqué au bus des bruitages système. */
  effectsVolume: number;
  /** Compresseur dynamique d'égalisation des pistes YouTube. */
  normalization: boolean;
  eqPreset: EqPresetId;
  eqLow: number;
  eqMid: number;
  eqHigh: number;
}

export const EQ_PRESETS: {
  id: EqPresetId;
  label: string;
  low: number;
  mid: number;
  high: number;
}[] = [
  { id: "balanced", label: "Équilibré", low: 0, mid: 0, high: 0 },
  { id: "deep", label: "Basses profondes", low: 6, mid: -1, high: 2 },
  { id: "ps4", label: "Ambiance PS4", low: 3, mid: -2, high: 4 },
  { id: "clear", label: "Clair", low: -2, mid: 3, high: 5 },
];

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  themeVolume: 0.85,
  effectsVolume: 0.65,
  normalization: true,
  eqPreset: "balanced",
  eqLow: 0,
  eqMid: 0,
  eqHigh: 0,
};

export const AUDIO_SETTINGS_KEY = "ps4-launcher:audio-settings";

export function clampAudio(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Relit des réglages sérialisés : valeurs hors bornes ramenées, champs invalides remplacés. */
export function parseAudioSettings(raw: string | null): AudioSettings {
  if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<AudioSettings> | null;
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_AUDIO_SETTINGS };
    }
    const preset = EQ_PRESETS.some((item) => item.id === parsed.eqPreset)
      ? (parsed.eqPreset as EqPresetId)
      : DEFAULT_AUDIO_SETTINGS.eqPreset;
    const read = (value: unknown, fallback: number, min: number, max: number) =>
      typeof value === "number" && Number.isFinite(value)
        ? clampAudio(value, min, max)
        : fallback;
    return {
      // Une ancienne valeur > 100 % (ex. 150) est ramenée à 100 %.
      themeVolume: read(parsed.themeVolume, 0.85, 0, 1),
      effectsVolume: read(parsed.effectsVolume, 0.65, 0, 1),
      normalization:
        typeof parsed.normalization === "boolean"
          ? parsed.normalization
          : DEFAULT_AUDIO_SETTINGS.normalization,
      eqPreset: preset,
      eqLow: read(parsed.eqLow, 0, -12, 12),
      eqMid: read(parsed.eqMid, 0, -12, 12),
      eqHigh: read(parsed.eqHigh, 0, -12, 12),
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

/** Lit les réglages persistés dans localStorage (repli sur les valeurs par défaut). */
export function loadAudioSettings(): AudioSettings {
  if (typeof window === "undefined") return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    return parseAudioSettings(
      window.localStorage.getItem(AUDIO_SETTINGS_KEY),
    );
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}
