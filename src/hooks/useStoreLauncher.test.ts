import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useStoreLauncher } from "./useStoreLauncher";

const mocks = vi.hoisted(() => ({
  openUrl: vi.fn(),
  playDialogYes: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: mocks.openUrl }));
vi.mock("../utils/ps4Audio", () => ({ playDialogYes: mocks.playDialogYes }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.openUrl.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(window, "open").mockImplementation(() => null);
});

describe("useStoreLauncher", () => {
  it("ouvre le Store avec le son et l'URL attendue", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const { result } = renderHook(() => useStoreLauncher());

    act(() => result.current());
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
    expect(mocks.openUrl).toHaveBeenCalledWith("https://steamrip.com");
    expect(console.error).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
  });

  it("limite les ouvertures à une toutes les 500 ms", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const { result, rerender } = renderHook(() => useStoreLauncher());

    act(() => result.current());
    rerender();
    now.mockReturnValue(1200);
    act(() => result.current());
    now.mockReturnValue(1499);
    act(() => result.current());
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
    expect(mocks.openUrl).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1500);
    act(() => result.current());
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(2);
    expect(mocks.openUrl).toHaveBeenCalledTimes(2);

    now.mockReturnValue(1999);
    act(() => result.current());
    expect(mocks.openUrl).toHaveBeenCalledTimes(2);

    now.mockReturnValue(2000);
    act(() => result.current());
    expect(mocks.openUrl).toHaveBeenCalledTimes(3);
  });

  it("replie sur window.open si openUrl échoue, sans libérer le délai", async () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const failure = new Error("WebView refusée");
    mocks.openUrl.mockRejectedValueOnce(failure);
    const { result, rerender } = renderHook(() => useStoreLauncher());

    await act(async () => {
      result.current();
      await Promise.resolve();
    });
    rerender();
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(
      "Ouverture du PlayStation Store:",
      failure,
    );
    expect(window.open).toHaveBeenCalledWith(
      "https://steamrip.com",
      "_blank",
      "noopener,noreferrer",
    );

    now.mockReturnValue(1100);
    act(() => result.current());
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
    expect(mocks.openUrl).toHaveBeenCalledTimes(1);
    expect(window.open).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1500);
    act(() => result.current());
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(2);
    expect(mocks.openUrl).toHaveBeenCalledTimes(2);
    expect(window.open).toHaveBeenCalledTimes(1);
  });
});
