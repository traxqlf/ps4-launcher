import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { UserProfile } from "../types";
import { useLauncherStatus } from "./useLauncherStatus";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const profile: UserProfile = {
  username: "Thibault",
  bio: "En ligne",
  avatar_data_url: null,
  steamgriddb_api_key: "",
  steam_id: "",
  steam_api_key: "",
};

let documentHidden = false;
let batteryLevel: number | null = 80;

function batteryCalls() {
  return invokeMock.mock.calls.filter(
    ([command]) => command === "get_controller_battery",
  ).length;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

function setup(
  options: Partial<{ launching: boolean; gameSessionActive: boolean }> = {},
) {
  const initialProps = {
    launching: options.launching ?? false,
    gameSessionActive: options.gameSessionActive ?? false,
  };
  return renderHook(
    ({ launching, gameSessionActive }) =>
      useLauncherStatus({ launching, gameSessionActive }),
    { initialProps },
  );
}

beforeEach(() => {
  documentHidden = false;
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => documentHidden,
  });
  batteryLevel = 80;
  invokeMock.mockReset();
  invokeMock.mockImplementation((command: string) => {
    if (command === "get_profile") return Promise.resolve(profile);
    if (command === "get_controller_battery") {
      return Promise.resolve(batteryLevel);
    }
    return Promise.reject(new Error(`commande inattendue : ${command}`));
  });
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => false,
  });
});

describe("useLauncherStatus", () => {
  it("compose le profil, la batterie et la visibilité au montage", async () => {
    const { result } = setup();
    await flush();

    expect(result.current.profile).toEqual(profile);
    expect(result.current.batteryLevel).toBe(80);
    expect(result.current.appHidden).toBe(false);
    expect(result.current.enginePaused).toBe(false);
    expect(invokeMock).toHaveBeenCalledWith("get_profile");
    expect(invokeMock).toHaveBeenCalledWith("get_controller_battery");

    const updated = { ...profile, username: "Nouveau" };
    act(() => {
      result.current.setProfile(updated);
    });
    expect(result.current.profile).toEqual(updated);
  });

  it("met le moteur en pause pendant un lancement ou une session", async () => {
    const { result, rerender } = setup();
    await flush();
    expect(result.current.enginePaused).toBe(false);
    expect(batteryCalls()).toBe(1);

    rerender({ launching: true, gameSessionActive: false });
    expect(result.current.enginePaused).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });
    expect(batteryCalls()).toBe(1);

    rerender({ launching: false, gameSessionActive: false });
    expect(result.current.enginePaused).toBe(false);
    await flush();
    expect(batteryCalls()).toBe(2);

    rerender({ launching: false, gameSessionActive: true });
    expect(result.current.enginePaused).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });
    expect(batteryCalls()).toBe(2);
  });

  it("coupe la batterie quand la fenêtre est masquée et la reprend au retour", async () => {
    const { result } = setup();
    await flush();
    expect(batteryCalls()).toBe(1);

    documentHidden = true;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.appHidden).toBe(true);
    expect(result.current.enginePaused).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });
    expect(batteryCalls()).toBe(1);

    documentHidden = false;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.appHidden).toBe(false);
    expect(result.current.enginePaused).toBe(false);
    await flush();
    expect(batteryCalls()).toBe(2);
  });

  it("démarre en pause quand la fenêtre est masquée au montage", async () => {
    documentHidden = true;
    const { result } = setup();
    await flush();

    expect(result.current.profile).toEqual(profile);
    expect(result.current.appHidden).toBe(true);
    expect(result.current.enginePaused).toBe(true);
    expect(batteryCalls()).toBe(0);
  });
});
