import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Ps4QuickMenu } from "./Ps4QuickMenu";

vi.mock("../utils/ps4Audio", () => ({
  playNav: vi.fn(),
  playBack: vi.fn(),
  playConfirm: vi.fn(),
}));

function menuProps(
  overrides: Partial<ComponentProps<typeof Ps4QuickMenu>> = {},
): ComponentProps<typeof Ps4QuickMenu> {
  return {
    open: true,
    suspended: false,
    index: 0,
    app: null,
    username: "Thibault",
    audioMuted: false,
    unread: 0,
    getGamepads: null,
    onFocus: vi.fn(),
    onSelect: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
}

describe("Ps4QuickMenu", () => {
  it("affiche les trois lignes système quand aucun jeu n'est sélectionné", () => {
    render(<Ps4QuickMenu {...menuProps()} />);

    const dialog = screen.getByRole("dialog", { name: "Menu rapide" });
    expect(dialog).toBeInTheDocument();
    const rows = screen.getAllByRole("button");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Son et périphériques");
    expect(rows[1]).toHaveTextContent("Notifications");
    expect(rows[2]).toHaveTextContent("Alimentation");
    expect(screen.queryByText("Lancer le jeu")).not.toBeInTheDocument();
    expect(screen.getByText("Thibault · En ligne")).toBeInTheDocument();
  });

  it("place le jeu sélectionné en tête avec sa jaquette et ses sous-titres", () => {
    render(
      <Ps4QuickMenu
        {...menuProps({
          app: { title: "Astro Bot", coverUrl: "/covers/astro.png" },
          audioMuted: true,
          unread: 3,
        })}
      />,
    );

    const rows = screen.getAllByRole("button");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent("Astro Bot");
    expect(rows[0]).toHaveTextContent("Lancer le jeu");
    // La jaquette est décorative (alt vide) : elle n'a pas de rôle accessible.
    const cover = rows[0].querySelector("img");
    expect(cover).not.toBeNull();
    expect(cover).toHaveAttribute("src", "/covers/astro.png");
    expect(rows[1]).toHaveTextContent("Muet");
    expect(rows[2]).toHaveTextContent("3 nouvelles");
    expect(within(rows[2]).getByText("3")).toBeInTheDocument();
  });

  it("accorde le libellé du badge et le remplace par le chevron quand tout est lu", () => {
    const { rerender } = render(
      <Ps4QuickMenu {...menuProps({ unread: 1 })} />,
    );
    expect(screen.getByText("1 nouvelle")).toBeInTheDocument();

    rerender(<Ps4QuickMenu {...menuProps({ unread: 0 })} />);
    expect(screen.getByText("Aucune nouvelle notification")).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("navigue au clavier, valide la ligne active et ferme avec Rond / Échap", () => {
    const onFocus = vi.fn();
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <Ps4QuickMenu
        {...menuProps({ index: 1, onFocus, onSelect, onClose })}
      />,
    );

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(onFocus).toHaveBeenCalledWith(2);

    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(onFocus).toHaveBeenCalledWith(0);

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSelect).toHaveBeenLastCalledWith("notifications");

    fireEvent.keyDown(window, { key: "a" });
    expect(onSelect).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "b" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("sélectionne « app » en tête quand un jeu est présent", () => {
    const onSelect = vi.fn();
    render(
      <Ps4QuickMenu
        {...menuProps({
          app: { title: "Astro Bot", coverUrl: null },
          onSelect,
        })}
      />,
    );
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("app");
  });

  it("reste borné aux extrémités de la liste", () => {
    const onFocus = vi.fn();
    const { rerender } = render(
      <Ps4QuickMenu {...menuProps({ index: 0, onFocus })} />,
    );
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(onFocus).not.toHaveBeenCalled();

    rerender(
      <Ps4QuickMenu
        {...menuProps({
          index: 3,
          app: { title: "Astro Bot", coverUrl: null },
          onFocus,
        })}
      />,
    );
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(onFocus).not.toHaveBeenCalled();
  });

  it("sélectionne une ligne au clic et la focalise", () => {
    const onFocus = vi.fn();
    const onSelect = vi.fn();
    render(<Ps4QuickMenu {...menuProps({ onFocus, onSelect })} />);

    fireEvent.click(screen.getByText("Alimentation"));
    expect(onFocus).toHaveBeenCalledWith(2);
    expect(onSelect).toHaveBeenCalledWith("power");
  });

  it("ignore le clavier quand un panneau est ouvert par-dessus", () => {
    const onClose = vi.fn();
    const onSelect = vi.fn();
    render(
      <Ps4QuickMenu
        {...menuProps({ suspended: true, onClose, onSelect })}
      />,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("ne rend rien tant qu'il n'a jamais été ouvert", () => {
    render(<Ps4QuickMenu {...menuProps({ open: false })} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
