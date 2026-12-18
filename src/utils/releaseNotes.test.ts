import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  APP_VERSION,
  getReleaseNote,
  hasSeenUpdateNote,
  markUpdateNoteSeen,
  RELEASE_NOTES,
  UPDATE_NOTE_STORAGE_KEY,
} from "./releaseNotes";

beforeEach(() => {
  window.localStorage.clear();
});

describe("releaseNotes", () => {
  it("fournit une note pour la version courante", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    const note = getReleaseNote(APP_VERSION);
    expect(note?.version).toBe(APP_VERSION);
    expect(note?.highlights.length).toBeGreaterThan(0);
    expect(
      RELEASE_NOTES.some((entry) => entry.version === APP_VERSION),
    ).toBe(true);
  });

  it("retourne null pour une version sans note", () => {
    expect(getReleaseNote("0.0.0")).toBeNull();
  });

  it("mémorise la version lue dans localStorage", () => {
    expect(hasSeenUpdateNote(APP_VERSION)).toBe(false);

    markUpdateNoteSeen(APP_VERSION);
    expect(window.localStorage.getItem(UPDATE_NOTE_STORAGE_KEY)).toBe(
      APP_VERSION,
    );
    expect(hasSeenUpdateNote(APP_VERSION)).toBe(true);
    expect(hasSeenUpdateNote("0.0.0")).toBe(false);
  });

  it("reste utilisable quand localStorage est indisponible", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("stockage bloqué");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("stockage bloqué");
    });

    expect(hasSeenUpdateNote(APP_VERSION)).toBe(false);
    expect(() => markUpdateNoteSeen(APP_VERSION)).not.toThrow();
  });
});
