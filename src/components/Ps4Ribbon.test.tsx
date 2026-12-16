import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Ps4Ribbon, type Ps4RibbonProps } from "./Ps4Ribbon";
import type { Game } from "../types";
import { isGamepadSuspended, setInputMode } from "../hooks/useGamepad";
import { playNav } from "../utils/ps4Audio";

vi.mock("../utils/ps4Audio", () => ({ playNav: vi.fn() }));
vi.mock("../hooks/useGamepad", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../hooks/useGamepad")>();
  return {
    ...actual,
    isGamepadSuspended: vi.fn(() => false),
  };
});

function game(overrides: Partial<Game> & { id: string }): Game {
  const { id, ...rest } = overrides;
  return {
    id,
    title: id,
    exe_path: "",
    steam_appid: null,
    cover_url: null,
    bg_url: null,
    last_played: null,
    playtime_seconds: 0,
    launch_options: "",
    ...rest,
  };
}

const store = game({
  id: "playstation_store",
  title: "PlayStation Store",
  cover_url: "/images/psstore_large.png",
});
const astro = game({
  id: "astro",
  title: "Astro Bot",
  cover_url: "/covers/astro.png",
});
const hades = game({ id: "hades", title: "Hades" });
const library = game({
  id: "library",
  title: "Bibliothèque",
  cover_url: "/images/LibraryNew.png",
});

function renderRibbon(overrides: Partial<Ps4RibbonProps> = {}) {
  const props: Ps4RibbonProps = {
    games: [store, astro, hades, library],
    activeIndex: 1,
    mode: "ribbon",
    inputBlocked: false,
    onSelect: vi.fn(),
    onTileClick: vi.fn(),
    ...overrides,
  };
  const view = render(<Ps4Ribbon {...props} />);
  return {
    props,
    ...view,
    ribbon: view.container.querySelector(".ps4-ribbon") as HTMLElement,
  };
}

function dispatchWheel(target: Element, init: WheelEventInit) {
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

beforeEach(() => {
  vi.mocked(playNav).mockClear();
  vi.mocked(isGamepadSuspended).mockReturnValue(false);
});

afterEach(() => {
  setInputMode("mouse");
});

describe("Ps4Ribbon", () => {
  it("affiche les tuiles, les cases vides et les modes d'interface", () => {
    const { props, rerender, ribbon } = renderRibbon({
      children: <div data-testid="phare">Cadre</div>,
    });

    expect(ribbon).not.toHaveAttribute("inert");
    expect(ribbon.className).not.toContain("is-hidden");
    expect(ribbon.className).not.toContain("is-dimmed");
    expect(screen.getAllByRole("button")).toHaveLength(4);

    const storeTile = screen.getByRole("button", {
      name: "Ouvrir PlayStation Store",
    });
    expect(storeTile.querySelector("img")).toHaveAttribute(
      "src",
      "/images/psstore_large.png",
    );
    const activeTile = screen.getByRole("button", {
      name: "Informations sur Astro Bot",
    });
    expect(activeTile).toHaveAttribute("aria-current", "true");
    expect(activeTile).toHaveClass("ps4-tile", "brightness-100");
    expect(activeTile.querySelector("img")).toHaveAttribute(
      "src",
      "/covers/astro.png",
    );

    const hadesTile = screen.getByRole("button", {
      name: "Sélectionner Hades",
    });
    expect(hadesTile).not.toHaveAttribute("aria-current");
    expect(hadesTile.querySelector("img")).toBeNull();
    expect(hadesTile.querySelector(".ps4-tile-fallback")).toHaveTextContent(
      "H",
    );

    const empties = document.querySelectorAll(".ps4-empty");
    expect(empties).toHaveLength(4);
    expect(empties[0]).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("phare").parentElement).toBe(ribbon);

    rerender(<Ps4Ribbon {...props} mode="system" />);
    expect(ribbon.className).toContain("is-dimmed");
    expect(ribbon).not.toHaveAttribute("inert");

    rerender(<Ps4Ribbon {...props} mode="info" />);
    expect(ribbon.className).toContain("is-hidden");
    expect(ribbon).toHaveAttribute("inert");
  });

  it("transmet les clics de tuile et ignore les clics souris en mode manette", () => {
    const { props, ribbon } = renderRibbon();
    const tiles = Array.from(
      ribbon.querySelectorAll<HTMLButtonElement>(".ps4-tile"),
    );

    fireEvent.click(tiles[1]);
    expect(props.onTileClick).toHaveBeenCalledWith(1);
    expect(props.onSelect).not.toHaveBeenCalled();

    setInputMode("gamepad");
    fireEvent.click(tiles[0], { detail: 1 });
    expect(props.onTileClick).toHaveBeenCalledTimes(1);
    fireEvent.click(tiles[0], { detail: 0 });
    expect(props.onTileClick).toHaveBeenLastCalledWith(0);
    expect(props.onTileClick).toHaveBeenCalledTimes(2);
  });

  it("avance par accumulation de molette et verrouille l'inertie", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const { props, ribbon } = renderRibbon({ activeIndex: 1 });

    dispatchWheel(ribbon, { deltaY: 20 });
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(playNav).not.toHaveBeenCalled();

    dispatchWheel(ribbon, { deltaY: 25 });
    expect(playNav).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith(2);

    dispatchWheel(ribbon, { deltaY: 50 });
    expect(props.onSelect).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1200);
    dispatchWheel(ribbon, { deltaX: -60, deltaY: 10 });
    expect(playNav).toHaveBeenCalledTimes(2);
    expect(props.onSelect).toHaveBeenLastCalledWith(0);
  });

  it("ignore les champs, les modes bloqués et borne les extrémités", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const { props, ribbon, rerender } = renderRibbon({
      activeIndex: 1,
      children: <input aria-label="Champ" />,
    });
    const input = screen.getByLabelText("Champ");

    dispatchWheel(input, { deltaY: 60 });
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(playNav).not.toHaveBeenCalled();
    dispatchWheel(ribbon, { deltaY: 50 });
    expect(props.onSelect).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenLastCalledWith(2);
    expect(playNav).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1200);
    rerender(<Ps4Ribbon {...props} activeIndex={1} mode="system" />);
    dispatchWheel(ribbon, { deltaY: 60 });
    rerender(<Ps4Ribbon {...props} activeIndex={1} mode="info" />);
    dispatchWheel(ribbon, { deltaY: 60 });
    rerender(<Ps4Ribbon {...props} activeIndex={1} inputBlocked />);
    dispatchWheel(ribbon, { deltaY: 60 });
    vi.mocked(isGamepadSuspended).mockReturnValue(true);
    rerender(<Ps4Ribbon {...props} activeIndex={1} />);
    dispatchWheel(ribbon, { deltaY: 60 });
    expect(props.onSelect).toHaveBeenCalledTimes(1);
    expect(playNav).toHaveBeenCalledTimes(1);
    vi.mocked(isGamepadSuspended).mockReturnValue(false);

    now.mockReturnValue(1500);
    rerender(<Ps4Ribbon {...props} activeIndex={3} />);
    dispatchWheel(ribbon, { deltaY: 60 });
    expect(props.onSelect).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1700);
    dispatchWheel(ribbon, { deltaY: -60 });
    expect(props.onSelect).toHaveBeenCalledTimes(2);
    expect(props.onSelect).toHaveBeenLastCalledWith(2);
    expect(playNav).toHaveBeenCalledTimes(2);
  });

  it("gère un ruban vide sans erreur", () => {
    const { container, ribbon } = renderRibbon({ games: [], activeIndex: 0 });
    const track = container.querySelector(
      ".ps4-ribbon-track",
    ) as HTMLElement;

    expect(ribbon.querySelectorAll(".ps4-tile")).toHaveLength(0);
    expect(ribbon.querySelectorAll(".ps4-empty")).toHaveLength(8);
    expect(track.style.transform).toBe("translate3d(0.00px, 0, 0)");
  });

  it("fait avancer la piste avec le ressort amorti sans mouvement réduit", () => {
    const widthSpy = vi
      .spyOn(HTMLElement.prototype, "offsetWidth", "get")
      .mockReturnValue(200);
    const nowSpy = vi
      .spyOn(performance, "now")
      .mockReturnValue(1000);
    const frames: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback) => {
        frames.push(callback);
        return frames.length;
      });
    const cancelSpy = vi
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation(() => {});
    try {
      const { container, rerender, props, unmount } = renderRibbon({
        activeIndex: 0,
      });
      const track = container.querySelector(
        ".ps4-ribbon-track",
      ) as HTMLElement;
      const tiles = Array.from(
        container.querySelectorAll<HTMLButtonElement>(".ps4-tile"),
      );

      expect(frames).toHaveLength(1);
      rerender(<Ps4Ribbon {...props} activeIndex={1} />);
      act(() => {
        frames.shift()?.(1016);
      });
      expect(track.style.transform).toBe("translate3d(-18.77px, 0, 0)");
      expect(tiles[0].style.transform).toBe(
        "translate3d(0.00px, 0, 0) scale(1.5890)",
      );
      expect(frames).toHaveLength(1);

      act(() => {
        frames.shift()?.(5016);
      });
      expect(track.style.transform).toBe("translate3d(-59.00px, 0, 0)");
      expect(tiles[0].style.transform).toBe(
        "translate3d(0.00px, 0, 0) scale(1.4583)",
      );

      unmount();
      expect(cancelSpy).toHaveBeenCalled();
    } finally {
      widthSpy.mockRestore();
      nowSpy.mockRestore();
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
    }
  });

  it("déplace la piste et les tuiles avec le ressort au changement de sélection", () => {
    vi.useFakeTimers();
    const widthSpy = vi
      .spyOn(HTMLElement.prototype, "offsetWidth", "get")
      .mockReturnValue(200);
    const mediaSpy = vi
      .spyOn(window, "matchMedia")
      .mockImplementation(
        (query: string) =>
          ({
            matches: query.includes("prefers-reduced-motion"),
            media: query,
            onchange: null,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => false,
          }) as MediaQueryList,
      );
    try {
      const { container, rerender, props, unmount } = renderRibbon({
        activeIndex: 0,
      });
      const track = container.querySelector(
        ".ps4-ribbon-track",
      ) as HTMLElement;
      const tiles = Array.from(
        container.querySelectorAll<HTMLButtonElement>(".ps4-tile"),
      );

      expect(track.style.transform).toBe("translate3d(0.00px, 0, 0)");
      expect(tiles[0].style.transform).toBe(
        "translate3d(0.00px, 0, 0) scale(1.6500)",
      );
      expect(parseFloat(tiles[0].style.opacity)).toBe(1);
      expect(tiles[1].style.transform).toBe(
        "translate3d(130.00px, 0, 0) scale(1.0000)",
      );
      expect(tiles[2].style.transform).toBe(
        "translate3d(130.00px, 0, 0) scale(1.0000)",
      );

      rerender(<Ps4Ribbon {...props} activeIndex={1} />);
      act(() => {
        vi.advanceTimersByTime(16);
      });

      expect(track.style.transform).toBe("translate3d(-200.00px, 0, 0)");
      expect(tiles[0].style.transform).toBe(
        "translate3d(0.00px, 0, 0) scale(1.0000)",
      );
      expect(parseFloat(tiles[0].style.opacity)).toBeCloseTo(0.72);
      expect(tiles[1].style.transform).toBe(
        "translate3d(0.00px, 0, 0) scale(1.6500)",
      );
      expect(parseFloat(tiles[1].style.opacity)).toBe(1);
      expect(tiles[2].style.transform).toBe(
        "translate3d(130.00px, 0, 0) scale(1.0000)",
      );

      widthSpy.mockReturnValue(300);
      act(() => {
        window.dispatchEvent(new Event("resize"));
        vi.advanceTimersByTime(16);
      });
      expect(track.style.transform).toBe("translate3d(-300.00px, 0, 0)");
      expect(tiles[2].style.transform).toBe(
        "translate3d(195.00px, 0, 0) scale(1.0000)",
      );
      unmount();
    } finally {
      widthSpy.mockRestore();
      mediaSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});
