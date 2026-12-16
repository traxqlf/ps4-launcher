import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { setInputMode } from "../hooks/useGamepad";
import { Ps4Hero } from "./Ps4Hero";

const astro = { id: "astro", title: "Astro Bot" };
const other = { id: "other", title: "Autre jeu" };

let frames: Map<number, FrameRequestCallback>;
let nextFrameId = 1;

function runFrame() {
  const batch = Array.from(frames.values());
  frames.clear();
  act(() => {
    for (const callback of batch) callback(0);
  });
}

function renderHero(overrides: Partial<ComponentProps<typeof Ps4Hero>> = {}) {
  const props: ComponentProps<typeof Ps4Hero> = {
    game: astro,
    systemFocused: false,
    busy: false,
    onLaunch: vi.fn(),
    ...overrides,
  };
  const result = render(<Ps4Hero {...props} />);
  const rerenderHero = (
    next: Partial<ComponentProps<typeof Ps4Hero>> = {},
  ) => result.rerender(<Ps4Hero {...props} {...next} />);
  return { ...result, props, rerenderHero };
}

beforeEach(() => {
  setInputMode("mouse");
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

describe("Ps4Hero", () => {
  it("affiche le cadre, le bouton Démarrer et le titre animé", () => {
    const { container } = renderHero();
    expect(container.querySelector(".ps4-phare")).not.toHaveClass("hidden");
    expect(container.querySelector(".ps4-phare-border")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(screen.getByRole("button", { name: "Démarrer" })).toBeEnabled();
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Astro Bot");
    expect(heading).toHaveClass("ps4-title");
    expect(heading.style.animationDuration).toBe("360ms");
    expect(heading.style.animationTimingFunction).toBe(
      "cubic-bezier(0.16, 1, 0.3, 1)",
    );
  });

  it("appelle onLaunch au clic sur Démarrer", () => {
    const { props } = renderHero();
    fireEvent.click(screen.getByRole("button", { name: "Démarrer" }), {
      detail: 1,
    });
    expect(props.onLaunch).toHaveBeenCalledTimes(1);
  });

  it("ignore le clic souris en mode manette mais garde l'activation sans détail", () => {
    const { props } = renderHero();
    setInputMode("gamepad");
    const button = screen.getByRole("button", { name: "Démarrer" });
    fireEvent.click(button, { detail: 1 });
    expect(props.onLaunch).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(props.onLaunch).toHaveBeenCalledTimes(1);
  });

  it("cache le cadre et le bouton dans le menu système mais garde le titre", () => {
    const { container } = renderHero({ systemFocused: true });
    expect(container.querySelector(".ps4-phare")).toHaveClass("hidden");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Astro Bot",
    );
  });

  it("désactive le bouton et affiche l'attente pendant un lancement", () => {
    const { props } = renderHero({ busy: true });
    const button = screen.getByRole("button", { name: "Lancement…" });
    expect(button).toBeDisabled();
    fireEvent.click(button, { detail: 1 });
    expect(props.onLaunch).not.toHaveBeenCalled();
  });

  it("masque le cadre et le titre quand aucun jeu n'est sélectionné", () => {
    const { container } = renderHero({ game: null });
    expect(container.querySelector(".ps4-phare")).toHaveClass("hidden");
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Démarrer" })).toBeDisabled();
    expect(container.querySelector(".ps4-title-slot")).toBeEmptyDOMElement();
    expect(container.querySelector(".ps4-start-slot")).toHaveStyle({
      maxHeight: "0px",
      opacity: "0",
    });
  });

  it("replie le bandeau puis le déploie après deux frames", () => {
    const { container } = renderHero();
    const slot = container.querySelector(".ps4-start-slot") as HTMLElement;
    expect(slot.style.maxHeight).toBe("0px");
    expect(slot.style.opacity).toBe("0");
    expect(slot.style.pointerEvents).toBe("none");
    expect(slot.style.transform).toBe("translateY(calc(-8 * var(--u)))");

    runFrame();
    expect(slot.style.maxHeight).toBe("0px");
    runFrame();
    expect(slot.style.maxHeight).toBe("calc(90 * var(--u))");
    expect(slot.style.opacity).toBe("1");
    expect(slot.style.pointerEvents).toBe("auto");
    expect(slot.style.transform).toBe("translateY(0)");
  });

  it("annule le déploiement en attente au démontage", () => {
    const { unmount } = renderHero();
    expect(frames.size).toBe(1);
    unmount();
    expect(frames.size).toBe(0);
  });

  it("recrée le titre au changement de jeu pour rejouer l'animation", () => {
    const { rerenderHero } = renderHero();
    const firstHeading = screen.getByRole("heading", { level: 1 });
    expect(firstHeading).toHaveTextContent("Astro Bot");

    rerenderHero({ game: other });
    const secondHeading = screen.getByRole("heading", { level: 1 });
    expect(secondHeading).toHaveTextContent("Autre jeu");
    expect(secondHeading).not.toBe(firstHeading);
  });
});
