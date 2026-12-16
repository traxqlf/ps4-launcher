import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useWindowVisibility } from "./useWindowVisibility";

let documentHidden = false;

beforeEach(() => {
  documentHidden = false;
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => documentHidden,
  });
});

afterEach(() => {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => false,
  });
});

describe("useWindowVisibility", () => {
  it("suit les changements de visibilité de la fenêtre", () => {
    const { result } = renderHook(() => useWindowVisibility());
    expect(result.current).toBe(false);

    documentHidden = true;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(true);

    documentHidden = false;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(false);
  });

  it("démarre masqué quand la fenêtre est déjà cachée au montage", () => {
    documentHidden = true;
    const { result } = renderHook(() => useWindowVisibility());
    expect(result.current).toBe(true);
  });

  it("retire l'écouteur de visibilité au démontage", () => {
    const addSpy = vi.spyOn(document, "addEventListener");
    const removeSpy = vi.spyOn(document, "removeEventListener");
    const { unmount } = renderHook(() => useWindowVisibility());
    const listener = addSpy.mock.calls.find(
      ([type]) => type === "visibilitychange",
    )?.[1];
    expect(listener).toBeTypeOf("function");

    unmount();
    expect(removeSpy).toHaveBeenCalledWith("visibilitychange", listener);
  });
});
