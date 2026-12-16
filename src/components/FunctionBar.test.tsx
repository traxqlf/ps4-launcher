import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  FunctionBar,
  type FunctionBarHandle,
  type FunctionBarProps,
} from "./FunctionBar";
import type { UserProfile } from "../types";
import { setInputMode } from "../hooks/useGamepad";
import { playNav } from "../utils/ps4Audio";

vi.mock("../utils/ps4Audio", () => ({ playNav: vi.fn() }));

const profile: UserProfile = {
  username: "Alex",
  bio: "",
  avatar_data_url: "data:image/png;base64,AA==",
  steamgriddb_api_key: "",
  steam_id: "",
  steam_api_key: "",
};

const ACTIVE_CLASS = "border-white bg-white/15";

function renderBar(overrides: Partial<FunctionBarProps> = {}) {
  const props: FunctionBarProps = {
    active: true,
    inputBlocked: false,
    canOpenTrophies: true,
    busy: false,
    bgmMuted: false,
    profile,
    batteryLevel: 72,
    clockPaused: true,
    onTrophies: vi.fn(),
    onAddGame: vi.fn(),
    onProfile: vi.fn(),
    onAudio: vi.fn(),
    onPower: vi.fn(),
    onLeave: vi.fn(),
    ...overrides,
  };
  const view = render(<FunctionBar {...props} />);
  return { props, ...view };
}

beforeEach(() => {
  vi.mocked(playNav).mockClear();
});

afterEach(() => {
  setInputMode("mouse");
});

describe("FunctionBar", () => {
  it("affiche les cinq fonctions, le profil, la batterie et l'état audio", () => {
    const { rerender, props } = renderBar();

    const trophies = screen.getByRole("button", { name: "Trophées" });
    const add = screen.getByRole("button", { name: "Ajouter un jeu" });
    const profileButton = screen.getByRole("button", {
      name: "Ouvrir le profil du joueur",
    });
    const audio = screen.getByRole("button", {
      name: "Paramètres audio et égaliseur",
    });
    const power = screen.getByRole("button", { name: "Alimentation" });

    expect(trophies).toBeEnabled();
    expect(add).toBeEnabled();
    expect(profileButton).toHaveAttribute("title", "Alex — En ligne");
    expect(screen.getByText("Alex")).toBeInTheDocument();
    expect(profileButton.querySelector("img")).toHaveAttribute(
      "src",
      profile.avatar_data_url,
    );
    expect(audio).toHaveAttribute("aria-pressed", "false");
    expect(power).toBeEnabled();
    expect(
      screen.getByRole("img", { name: "Batterie de la manette : 72 %" }),
    ).toBeInTheDocument();
    expect(document.querySelector("time.ps4-clock")).not.toBeNull();

    rerender(
      <FunctionBar
        {...props}
        canOpenTrophies={false}
        busy
        bgmMuted
        batteryLevel={null}
        profile={null}
      />,
    );
    expect(screen.getByRole("button", { name: "Trophées" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Ajouter un jeu" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("img", { name: /Batterie de la manette/ }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Paramètres audio et égaliseur" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Thibault")).toBeInTheDocument();
  });

  it("déclenche chaque action au clic et ignore les clics souris en mode manette", () => {
    const { props } = renderBar();

    fireEvent.click(screen.getByRole("button", { name: "Trophées" }));
    fireEvent.click(screen.getByRole("button", { name: "Ajouter un jeu" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Ouvrir le profil du joueur" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Paramètres audio et égaliseur" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Alimentation" }));

    expect(props.onTrophies).toHaveBeenCalledTimes(1);
    expect(props.onAddGame).toHaveBeenCalledTimes(1);
    expect(props.onProfile).toHaveBeenCalledTimes(1);
    expect(props.onAudio).toHaveBeenCalledTimes(1);
    expect(props.onPower).toHaveBeenCalledTimes(1);

    setInputMode("gamepad");
    const trophies = screen.getByRole("button", { name: "Trophées" });
    fireEvent.click(trophies, { detail: 1 });
    expect(props.onTrophies).toHaveBeenCalledTimes(1);
    fireEvent.click(trophies, { detail: 0 });
    expect(props.onTrophies).toHaveBeenCalledTimes(2);
  });

  it("gère la navigation clavier en capture, la répétition et la sortie", () => {
    const { props } = renderBar();
    const trophies = screen.getByRole("button", { name: "Trophées" });
    const add = screen.getByRole("button", { name: "Ajouter un jeu" });
    const profileButton = screen.getByRole("button", {
      name: "Ouvrir le profil du joueur",
    });
    const audio = screen.getByRole("button", {
      name: "Paramètres audio et égaliseur",
    });
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);

    expect(trophies.className).toContain(ACTIVE_CLASS);

    fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(playNav).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(playNav).toHaveBeenCalledTimes(1);
    expect(add.className).toContain(ACTIVE_CLASS);
    expect(trophies.className).not.toContain(ACTIVE_CLASS);

    now.mockReturnValue(1100);
    fireEvent.keyDown(window, { key: "ArrowRight", repeat: true });
    expect(playNav).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Enter", repeat: true });
    expect(props.onAddGame).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onAddGame).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1300);
    fireEvent.keyDown(window, { key: "ArrowRight", repeat: true });
    expect(playNav).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(window, { key: "a" });
    expect(props.onProfile).toHaveBeenCalledTimes(1);
    expect(profileButton.className).toContain(ACTIVE_CLASS);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(audio.className).toContain(ACTIVE_CLASS);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onAudio).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowUp" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onPower).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onLeave).toHaveBeenCalledTimes(1);
    expect(playNav).toHaveBeenCalledTimes(5);
  });

  it("capture les raccourcis secondaires et bloque les raccourcis globaux", () => {
    const { props } = renderBar();
    const laterListener = vi.fn();
    window.addEventListener("keydown", laterListener, true);
    try {
      const delivered = fireEvent.keyDown(window, { key: "d" });
      expect(delivered).toBe(false);
      expect(laterListener).not.toHaveBeenCalled();
      expect(playNav).toHaveBeenCalledTimes(1);

      for (const key of ["z", "w", "ArrowUp"]) {
        fireEvent.keyDown(window, { key });
      }
      expect(playNav).toHaveBeenCalledTimes(1);

      fireEvent.keyDown(window, { key: "q" });
      expect(playNav).toHaveBeenCalledTimes(2);
      fireEvent.keyDown(window, { key: "w" });
      fireEvent.keyDown(window, { key: "a" });
      expect(props.onTrophies).toHaveBeenCalledTimes(1);

      fireEvent.keyDown(window, { key: "b" });
      fireEvent.keyDown(window, { key: "Backspace" });
      fireEvent.keyDown(window, { key: "ArrowDown" });
      fireEvent.keyDown(window, { key: "s" });
      expect(props.onLeave).toHaveBeenCalledTimes(4);
      expect(playNav).toHaveBeenCalledTimes(6);
      expect(laterListener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", laterListener, true);
    }
  });

  it("ignore le clavier quand la barre est inactive, bloquée ou dans un champ", () => {
    const { props, rerender } = renderBar({ active: false });

    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(playNav).not.toHaveBeenCalled();
    expect(props.onTrophies).not.toHaveBeenCalled();

    rerender(<FunctionBar {...props} active inputBlocked />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onTrophies).not.toHaveBeenCalled();

    rerender(<FunctionBar {...props} active inputBlocked={false} />);
    const input = document.createElement("input");
    document.body.append(input);
    try {
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.keyDown(input, { key: "ArrowRight" });
      expect(playNav).not.toHaveBeenCalled();
      expect(props.onTrophies).not.toHaveBeenCalled();
    } finally {
      input.remove();
    }

    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onTrophies).toHaveBeenCalledTimes(1);
  });

  it("suit le pointeur et le focus seulement selon le mode d'entrée", () => {
    renderBar();
    const trophies = screen.getByRole("button", { name: "Trophées" });
    const add = screen.getByRole("button", { name: "Ajouter un jeu" });

    setInputMode("gamepad");
    fireEvent.mouseEnter(add);
    expect(add.className).not.toContain(ACTIVE_CLASS);
    expect(trophies.className).toContain(ACTIVE_CLASS);

    setInputMode("mouse");
    fireEvent.mouseEnter(add);
    expect(add.className).toContain(ACTIVE_CLASS);
    expect(trophies.className).not.toContain(ACTIVE_CLASS);

    fireEvent.focus(trophies);
    expect(trophies.className).toContain(ACTIVE_CLASS);
  });

  it("obéit au contrôleur manette via controlRef", () => {
    const controlRef = { current: null as FunctionBarHandle | null };
    const { props } = renderBar({ controlRef });

    act(() => controlRef.current!.move(1));
    expect(playNav).toHaveBeenCalledTimes(1);
    act(() => controlRef.current!.activate());
    expect(props.onAddGame).toHaveBeenCalledTimes(1);

    act(() => controlRef.current!.move(100));
    expect(playNav).toHaveBeenCalledTimes(2);
    act(() => controlRef.current!.activate());
    expect(props.onPower).toHaveBeenCalledTimes(1);

    act(() => controlRef.current!.leave());
    expect(props.onLeave).toHaveBeenCalledTimes(1);
    expect(playNav).toHaveBeenCalledTimes(3);
  });
});
