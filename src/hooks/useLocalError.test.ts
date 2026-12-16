import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useLocalError } from "./useLocalError";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useLocalError", () => {
  it("démarre sans erreur", () => {
    const { result } = renderHook(() => useLocalError());
    expect(result.current.localError).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("garde un setter stable et accepte une mise à jour fonctionnelle", () => {
    const { result } = renderHook(() => useLocalError());
    const setter = result.current.setLocalError;
    act(() => {
      result.current.setLocalError("Erreur");
    });
    expect(result.current.setLocalError).toBe(setter);

    act(() => {
      result.current.setLocalError((previous) => `${previous} !`);
    });
    expect(result.current.localError).toBe("Erreur !");
    expect(result.current.setLocalError).toBe(setter);
  });

  it("affiche l'erreur puis l'efface après 6 secondes", () => {
    const { result } = renderHook(() => useLocalError());
    act(() => {
      result.current.setLocalError("Trophées indisponibles");
    });
    expect(result.current.localError).toBe("Trophées indisponibles");
    expect(vi.getTimerCount()).toBe(1);

    act(() => {
      vi.advanceTimersByTime(5999);
    });
    expect(result.current.localError).toBe("Trophées indisponibles");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.localError).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("relance le délai quand une nouvelle erreur arrive", () => {
    const { result } = renderHook(() => useLocalError());
    act(() => {
      result.current.setLocalError("Première erreur");
    });
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    act(() => {
      result.current.setLocalError("Deuxième erreur");
    });
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(result.current.localError).toBe("Deuxième erreur");
    expect(vi.getTimerCount()).toBe(1);

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(result.current.localError).toBeNull();
  });

  it("annule le minuteur quand l'erreur est effacée manuellement", () => {
    const { result } = renderHook(() => useLocalError());
    act(() => {
      result.current.setLocalError("Erreur");
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    act(() => {
      result.current.setLocalError(null);
    });
    expect(result.current.localError).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(result.current.localError).toBeNull();
  });

  it("ne lance aucun minuteur pour une chaîne vide", () => {
    const { result } = renderHook(() => useLocalError());
    act(() => {
      result.current.setLocalError("");
    });
    expect(result.current.localError).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("annule le minuteur au démontage", () => {
    const { result, unmount } = renderHook(() => useLocalError());
    act(() => {
      result.current.setLocalError("Erreur");
    });
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
