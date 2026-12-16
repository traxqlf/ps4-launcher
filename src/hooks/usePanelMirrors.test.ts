import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePanelMirrors } from "./usePanelMirrors";

describe("usePanelMirrors", () => {
  it("démarre fermé avec des références stables", () => {
    const { result, rerender } = renderHook(() => usePanelMirrors());
    expect(result.current.audioOpen).toBe(false);
    expect(result.current.quickOverlayOpen).toBe(false);
    expect(result.current.audioPanelRef.current).toBeNull();
    expect(result.current.quickHubRef.current).toBeNull();

    const audioRef = result.current.audioPanelRef;
    const quickRef = result.current.quickHubRef;
    rerender();
    expect(result.current.audioPanelRef).toBe(audioRef);
    expect(result.current.quickHubRef).toBe(quickRef);
  });

  it("pilote le panneau audio par sa référence", () => {
    const open = vi.fn();
    const close = vi.fn();
    const { result } = renderHook(() => usePanelMirrors());

    act(() => {
      result.current.openAudioPanel();
      result.current.closeAudioPanel();
    });
    expect(open).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();

    result.current.audioPanelRef.current = { open, close };
    act(() => {
      result.current.openAudioPanel();
      result.current.closeAudioPanel();
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("tient les miroirs d'ouverture et la référence QuickMenu indépendants", () => {
    const handlePsButton = vi.fn();
    const { result } = renderHook(() => usePanelMirrors());

    act(() => result.current.setAudioOpen(true));
    expect(result.current.audioOpen).toBe(true);
    expect(result.current.quickOverlayOpen).toBe(false);

    act(() => result.current.setQuickOverlayOpen(true));
    expect(result.current.quickOverlayOpen).toBe(true);
    expect(result.current.audioOpen).toBe(true);

    act(() => {
      result.current.setAudioOpen(false);
      result.current.setQuickOverlayOpen(false);
    });
    expect(result.current.audioOpen).toBe(false);
    expect(result.current.quickOverlayOpen).toBe(false);

    result.current.quickHubRef.current = { handlePsButton };
    result.current.quickHubRef.current?.handlePsButton();
    expect(handlePsButton).toHaveBeenCalledTimes(1);
  });
});
