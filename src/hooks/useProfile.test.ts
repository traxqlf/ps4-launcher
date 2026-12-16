import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { UserProfile } from "../types";
import { useProfile } from "./useProfile";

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

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((command: string) => {
    if (command === "get_profile") return Promise.resolve(profile);
    return Promise.reject(new Error(`commande inattendue : ${command}`));
  });
});

describe("useProfile", () => {
  it("charge le profil au montage et permet de le mettre à jour", async () => {
    const { result } = renderHook(() => useProfile());

    await flush();
    expect(invokeMock).toHaveBeenCalledWith("get_profile");
    expect(result.current.profile).toEqual(profile);

    const updated = { ...profile, username: "Nouveau" };
    act(() => {
      result.current.setProfile(updated);
    });
    expect(result.current.profile).toEqual(updated);
  });

  it("journalise l'échec du chargement et laisse le profil vide", async () => {
    const profileError = new Error("profil absent");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    invokeMock.mockRejectedValueOnce(profileError);

    const { result } = renderHook(() => useProfile());
    await flush();

    expect(result.current.profile).toBeNull();
    expect(consoleError).toHaveBeenCalledWith(
      "Chargement du profil:",
      profileError,
    );
  });

});
