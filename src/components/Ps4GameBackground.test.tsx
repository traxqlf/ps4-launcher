import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Ps4GameBackground } from "./Ps4GameBackground";

function renderBackground(
  overrides: Partial<{ backgroundUrl: string | null; systemFocused: boolean }> = {},
) {
  return render(
    <Ps4GameBackground
      backgroundUrl={overrides.backgroundUrl ?? null}
      systemFocused={overrides.systemFocused ?? false}
    />,
  );
}

describe("Ps4GameBackground", () => {
  it("affiche seulement les voiles quand aucun jeu n'a de fond", () => {
    const { container } = renderBackground();
    expect(screen.queryByTestId("ps4-game-background")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ps4-under-background")).not.toBeInTheDocument();
    expect(screen.getByTestId("ps4-background-shade")).toHaveClass(
      "bg-transparent",
    );
    expect(container.querySelector(".ps4-shade-top")).toBeInTheDocument();
    expect(container.querySelector(".ps4-shade-game")).not.toBeInTheDocument();
    expect(container.querySelector(".ps4-vignette")).toBeInTheDocument();
  });

  it("affiche le fond du jeu et le voile de lecture", () => {
    const { container } = renderBackground({
      backgroundUrl: "/images/astro-bg.jpg",
    });
    expect(screen.getByTestId("ps4-game-background")).toHaveStyle({
      backgroundImage: 'url("/images/astro-bg.jpg")',
    });
    expect(screen.getByTestId("ps4-background-shade")).toHaveClass(
      "bg-[#020b20]/10",
    );
    expect(container.querySelector(".ps4-shade-game")).toBeInTheDocument();
  });

  it("renforce le voile quand le menu système a le focus", () => {
    renderBackground({
      backgroundUrl: "/images/astro-bg.jpg",
      systemFocused: true,
    });
    expect(screen.getByTestId("ps4-background-shade")).toHaveClass(
      "bg-[#020b20]/75",
    );
  });

  it("garde le voile système même sans fond de jeu", () => {
    const { container } = renderBackground({ systemFocused: true });
    expect(screen.getByTestId("ps4-background-shade")).toHaveClass(
      "bg-[#020b20]/75",
    );
    expect(screen.queryByTestId("ps4-game-background")).not.toBeInTheDocument();
    expect(container.querySelector(".ps4-shade-game")).not.toBeInTheDocument();
  });

  it("ne crée pas de sous-couche quand l'URL ne change pas", () => {
    const { rerender } = renderBackground({
      backgroundUrl: "/images/astro-bg.jpg",
    });
    rerender(
      <Ps4GameBackground
        backgroundUrl="/images/astro-bg.jpg"
        systemFocused={false}
      />,
    );
    expect(screen.queryByTestId("ps4-under-background")).not.toBeInTheDocument();
    expect(screen.getByTestId("ps4-game-background")).toHaveStyle({
      backgroundImage: 'url("/images/astro-bg.jpg")',
    });
  });

  it("garde l'ancien fond sous le nouveau pendant un changement", () => {
    const { rerender } = renderBackground({
      backgroundUrl: "/images/astro-bg.jpg",
    });
    expect(screen.queryByTestId("ps4-under-background")).not.toBeInTheDocument();

    rerender(
      <Ps4GameBackground
        backgroundUrl="/images/other-bg.jpg"
        systemFocused={false}
      />,
    );
    expect(screen.getByTestId("ps4-under-background")).toHaveStyle({
      backgroundImage: 'url("/images/astro-bg.jpg")',
    });
    expect(screen.getByTestId("ps4-game-background")).toHaveStyle({
      backgroundImage: 'url("/images/other-bg.jpg")',
    });

    // La sous-couche suit toujours l'image précédente, jamais l'avant-dernière.
    rerender(
      <Ps4GameBackground
        backgroundUrl="/images/third-bg.jpg"
        systemFocused={false}
      />,
    );
    expect(screen.getByTestId("ps4-under-background")).toHaveStyle({
      backgroundImage: 'url("/images/other-bg.jpg")',
    });
    expect(screen.getByTestId("ps4-game-background")).toHaveStyle({
      backgroundImage: 'url("/images/third-bg.jpg")',
    });

    // Retour à une tuile permanente : aucune sous-couche ne reste.
    rerender(<Ps4GameBackground backgroundUrl={null} systemFocused={false} />);
    expect(screen.queryByTestId("ps4-under-background")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ps4-game-background")).not.toBeInTheDocument();
  });
});
