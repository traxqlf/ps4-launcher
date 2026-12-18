import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Ps4UpdateNote } from "./Ps4UpdateNote";
import type { ReleaseNote } from "../utils/releaseNotes";

const mocks = vi.hoisted(() => ({
  playBack: vi.fn(),
  playDialogYes: vi.fn(),
}));

vi.mock("../utils/ps4Audio", () => ({
  playBack: mocks.playBack,
  playDialogYes: mocks.playDialogYes,
}));

const NOTE: ReleaseNote = {
  version: "1.0.3",
  highlights: ["Première nouveauté", "Deuxième nouveauté"],
};

let frames: Map<number, FrameRequestCallback>;
let nextFrameId = 1;

function runFrame() {
  const pending = Array.from(frames.values());
  frames.clear();
  for (const callback of pending) callback(performance.now());
}

function fakePad(pressed: { confirm?: boolean; back?: boolean }): Gamepad {
  const buttons = Array.from(
    { length: 16 },
    () => ({ pressed: false }) as GamepadButton,
  );
  if (pressed.confirm) buttons[0] = { pressed: true } as GamepadButton;
  if (pressed.back) buttons[1] = { pressed: true } as GamepadButton;
  return { connected: true, buttons, axes: [0, 0] } as unknown as Gamepad;
}

beforeEach(() => {
  vi.clearAllMocks();
  frames = new Map();
  nextFrameId = 1;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = nextFrameId++;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
});

describe("Ps4UpdateNote", () => {
  it("affiche la version et les nouveautés", () => {
    render(<Ps4UpdateNote note={NOTE} onClose={vi.fn()} />);

    expect(
      screen.getByRole("dialog", {
        name: "Mise à jour du logiciel système",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Version 1.0.3")).toBeInTheDocument();
    expect(screen.getByText("Première nouveauté")).toBeInTheDocument();
    expect(screen.getByText("Deuxième nouveauté")).toBeInTheDocument();
  });

  it("ferme avec le bouton OK, focus par défaut", () => {
    const onClose = vi.fn();
    render(<Ps4UpdateNote note={NOTE} onClose={onClose} />);

    const button = screen.getByRole("button", { name: "OK" });
    expect(button).toHaveFocus();
    fireEvent.click(button, { detail: 1 });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
    expect(mocks.playBack).not.toHaveBeenCalled();
  });

  it("ferme avec Entrée, Espace et Échap, sans tenir compte de la répétition", () => {
    const onConfirm = vi.fn();
    const first = render(<Ps4UpdateNote note={NOTE} onClose={onConfirm} />);
    fireEvent.keyDown(window, { key: "Enter", repeat: true });
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
    first.unmount();

    const onSpace = vi.fn();
    const second = render(<Ps4UpdateNote note={NOTE} onClose={onSpace} />);
    fireEvent.keyDown(window, { key: " " });
    expect(onSpace).toHaveBeenCalledTimes(1);
    second.unmount();

    const onCancel = vi.fn();
    render(<Ps4UpdateNote note={NOTE} onClose={onCancel} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(mocks.playBack).toHaveBeenCalledTimes(1);
  });

  it("garde le focus sur OK quand on appuie sur Tab", () => {
    render(<Ps4UpdateNote note={NOTE} onClose={vi.fn()} />);
    const button = screen.getByRole("button", { name: "OK" });
    const notCancelled = fireEvent.keyDown(window, { key: "Tab" });

    expect(notCancelled).toBe(false);
    expect(button).toHaveFocus();
  });

  it("ferme avec Croix à la manette après relâchement du bouton", () => {
    const onClose = vi.fn();
    let current: (Gamepad | null)[] = [fakePad({ confirm: true })];
    render(
      <Ps4UpdateNote
        note={NOTE}
        getGamepads={() => current}
        onClose={onClose}
      />,
    );

    // Bouton déjà enfoncé à l'ouverture : rien ne se passe.
    runFrame();
    expect(onClose).not.toHaveBeenCalled();

    current = [fakePad({})];
    runFrame();
    current = [fakePad({ confirm: true })];
    runFrame();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mocks.playDialogYes).toHaveBeenCalledTimes(1);
  });

  it("ferme avec Rond à la manette", () => {
    const onClose = vi.fn();
    let current: (Gamepad | null)[] = [fakePad({})];
    render(
      <Ps4UpdateNote
        note={NOTE}
        getGamepads={() => current}
        onClose={onClose}
      />,
    );

    runFrame();
    current = [fakePad({ back: true })];
    runFrame();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mocks.playBack).toHaveBeenCalledTimes(1);
  });
});
