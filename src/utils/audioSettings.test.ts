import { describe, expect, it } from "vitest";
import {
  DEFAULT_AUDIO_SETTINGS,
  clampAudio,
  parseAudioSettings,
} from "./audioSettings";

describe("audioSettings", () => {
  it("retombe sur les valeurs par défaut sans réglage valide", () => {
    expect(parseAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings("")).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings("{tronqué")).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings("null")).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it("borne les volumes à 100 % et les bandes d'égaliseur à ±12 dB", () => {
    const parsed = parseAudioSettings(
      JSON.stringify({
        themeVolume: 150,
        effectsVolume: -0.5,
        normalization: false,
        eqPreset: "ps4",
        eqLow: 40,
        eqMid: -30,
        eqHigh: 5,
      }),
    );
    expect(parsed).toEqual({
      themeVolume: 1,
      effectsVolume: 0,
      normalization: false,
      eqPreset: "ps4",
      eqLow: 12,
      eqMid: -12,
      eqHigh: 5,
    });
  });

  it("remplace les champs invalides sans perdre les autres", () => {
    const parsed = parseAudioSettings(
      JSON.stringify({
        themeVolume: "fort",
        effectsVolume: 0.4,
        normalization: "oui",
        eqPreset: "inconnu",
        eqLow: null,
        eqMid: 3,
        eqHigh: Number.NaN,
      }),
    );
    expect(parsed).toEqual({
      themeVolume: 0.85,
      effectsVolume: 0.4,
      normalization: true,
      eqPreset: "balanced",
      eqLow: 0,
      eqMid: 3,
      eqHigh: 0,
    });
  });

  it("borne aussi les valeurs non finies", () => {
    expect(clampAudio(Number.NaN, 0, 1)).toBe(0);
    expect(clampAudio(Number.POSITIVE_INFINITY, -12, 12)).toBe(-12);
    expect(clampAudio(5, 0, 1)).toBe(1);
    expect(clampAudio(0.3, 0, 1)).toBe(0.3);
  });
});
