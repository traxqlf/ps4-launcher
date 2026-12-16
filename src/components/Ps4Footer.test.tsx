import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Ps4Footer } from "./Ps4Footer";

type FooterProps = ComponentProps<typeof Ps4Footer>;

interface ExpectedHint {
  label: string;
  icon: string | null;
}

function renderFooter(overrides: Partial<FooterProps> = {}) {
  return render(
    <Ps4Footer
      level={overrides.level ?? "ribbon"}
      selectedIsPermanent={overrides.selectedIsPermanent ?? false}
    />,
  );
}

/** Aides dans l'ordre du DOM, avec l'icône de chaque bouton. */
function hints(container: HTMLElement): ExpectedHint[] {
  return Array.from(container.querySelectorAll(".ps4-hint")).map((hint) => ({
    label: hint.querySelector(".ps4-ps-button")
      ? "Menu rapide"
      : (hint.textContent?.trim() ?? ""),
    icon: hint.querySelector("img")?.getAttribute("src") ?? null,
  }));
}

const CROSS = "/buttons/PS4_Cross.png";
const CIRCLE = "/buttons/PS4_Circle.png";
const DPAD = "/buttons/PS4_Dpad.png";
const DPAD_DOWN = "/buttons/PS4_Dpad_Down.png";
const TRIANGLE = "/buttons/PS4_Triangle.png";

const CASES: Array<{
  name: string;
  props: FooterProps;
  expected: ExpectedHint[];
}> = [
  {
    name: "menu système",
    props: { level: "system", selectedIsPermanent: false },
    expected: [
      { label: "Sélectionner", icon: CROSS },
      { label: "Naviguer", icon: DPAD },
      { label: "Retour", icon: CIRCLE },
      { label: "Menu rapide", icon: null },
    ],
  },
  {
    name: "tiroir d'informations",
    props: { level: "info", selectedIsPermanent: false },
    expected: [
      { label: "Sélectionner", icon: CROSS },
      { label: "Retour", icon: CIRCLE },
      { label: "Menu rapide", icon: null },
    ],
  },
  {
    name: "tuile permanente du ruban",
    props: { level: "ribbon", selectedIsPermanent: true },
    expected: [
      { label: "Démarrer", icon: CROSS },
      { label: "Menu rapide", icon: null },
    ],
  },
  {
    name: "jeu du ruban",
    props: { level: "ribbon", selectedIsPermanent: false },
    expected: [
      { label: "Démarrer", icon: CROSS },
      { label: "Informations", icon: DPAD_DOWN },
      { label: "Options", icon: TRIANGLE },
      { label: "Menu rapide", icon: null },
    ],
  },
  {
    name: "menu système prioritaire sur une tuile permanente",
    props: { level: "system", selectedIsPermanent: true },
    expected: [
      { label: "Sélectionner", icon: CROSS },
      { label: "Naviguer", icon: DPAD },
      { label: "Retour", icon: CIRCLE },
      { label: "Menu rapide", icon: null },
    ],
  },
  {
    name: "tiroir d'informations prioritaire sur une tuile permanente",
    props: { level: "info", selectedIsPermanent: true },
    expected: [
      { label: "Sélectionner", icon: CROSS },
      { label: "Retour", icon: CIRCLE },
      { label: "Menu rapide", icon: null },
    ],
  },
];

describe("Ps4Footer", () => {
  it.each(CASES)("affiche les aides dans l'ordre : $name", ({ props, expected }) => {
    const { container } = renderFooter(props);
    expect(container.querySelector("footer")).toHaveClass("ps4-footer");
    expect(container.querySelector(".ps4-hints")).toBeInTheDocument();
    expect(hints(container)).toEqual(expected);
  });

  it("affiche le badge PS décoratif dans l'aide du menu rapide", () => {
    const { container } = renderFooter();
    const badge = container.querySelector(".ps4-ps-button");
    expect(badge).toHaveTextContent("PS");
    expect(badge).toHaveAttribute("aria-hidden", "true");
  });
});
