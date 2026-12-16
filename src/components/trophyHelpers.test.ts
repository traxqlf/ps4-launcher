import { describe, expect, it } from "vitest";
import {
  LOCKED_ICON,
  RANK_META,
  displayName,
  formatPercent,
  formatTrophyName,
  formatUnlockDate,
  isPlatinum,
  offsetWithinRail,
  rarityColor,
  rarityLabel,
  rarityText,
  rowHeight,
  trophyImage,
  trophyImageClass,
  type Trophy,
} from "./trophyHelpers";

function trophy(overrides: Partial<Trophy> = {}): Trophy {
  return {
    id: "t1",
    name: "First Steps",
    description: "Terminer le tutoriel.",
    percent: 42.5,
    rank: "bronze",
    unlocked: true,
    ...overrides,
  };
}

describe("trophyHelpers", () => {
  it("met en forme les noms collés sans casser les mots courants", () => {
    expect(formatTrophyName("king_of_the_cups")).toBe("King of the Cups");
    expect(formatTrophyName("Kingofthecups")).toBe("King of the Cups");
    expect(formatTrophyName("firstSteps")).toBe("First Steps");
    expect(formatTrophyName("Champion")).toBe("Champion");
    expect(formatTrophyName("island")).toBe("Island");
  });

  it("conserve un nom déjà lisible et formate les identifiants dans displayName", () => {
    expect(displayName(trophy({ name: "Mon Trophée" }))).toBe("Mon Trophée");
    expect(displayName(trophy({ name: "super_star" }))).toBe("Super Star");
  });

  it("classe la rareté et sa couleur selon le pourcentage de joueurs", () => {
    expect(rarityLabel(0)).toBe("Ultra rare");
    expect(rarityLabel(4.99)).toBe("Ultra rare");
    expect(rarityLabel(5)).toBe("Très rare");
    expect(rarityLabel(14.99)).toBe("Très rare");
    expect(rarityLabel(15)).toBe("Rare");
    expect(rarityLabel(49.99)).toBe("Rare");
    expect(rarityLabel(50)).toBe("Courant");

    expect(rarityColor(2)).toBe("#7FD4FF");
    expect(rarityColor(10)).toBe("#F5C451");
    expect(rarityColor(30)).toBe("#4AA8FF");
    expect(rarityColor(75)).toBe("#FFFFFF");
  });

  it("formate les pourcentages et le libellé de rareté en français", () => {
    expect(formatPercent(12.34)).toBe("12,3 %");
    expect(formatPercent(0)).toBe("0,0 %");
    expect(rarityText(trophy({ percent: 10 }))).toBe("Très rare · 10,0 %");
  });

  it("formate la date de déblocage en français", () => {
    expect(formatUnlockDate(undefined)).toBe("");
    expect(formatUnlockDate(null)).toBe("");
    expect(formatUnlockDate(0)).toBe("");
    const seconds = new Date(2024, 0, 15, 12, 0, 0).getTime() / 1000;
    expect(formatUnlockDate(seconds)).toBe("15 janvier 2024");
  });

  it("choisit l'icône officielle, grisée ou verrouillée", () => {
    expect(trophyImage(trophy({ unlocked: true, icon: "/steam/icon.png" }))).toBe(
      "/steam/icon.png",
    );
    expect(trophyImage(trophy({ unlocked: true, rank: "or" }))).toBe(
      RANK_META.or.icon,
    );
    expect(trophyImage(trophy({ unlocked: true, rank: "inconnu" }))).toBe(
      RANK_META.bronze.icon,
    );
    expect(
      trophyImage(trophy({ unlocked: false, icongray: "/steam/gray.png" })),
    ).toBe("/steam/gray.png");
    expect(trophyImage(trophy({ unlocked: false }))).toBe(LOCKED_ICON);
  });

  it("reconnaît le Platine et applique son halo une fois obtenu", () => {
    expect(isPlatinum(trophy({ id: "ps4_platinum_trophy", rank: "bronze" }))).toBe(
      true,
    );
    expect(isPlatinum(trophy({ rank: "platinum" }))).toBe(true);
    expect(isPlatinum(trophy({ rank: "platine" }))).toBe(true);
    expect(isPlatinum(trophy({ rank: "or" }))).toBe(false);

    expect(trophyImageClass(trophy({ rank: "platinum", unlocked: true }))).toContain(
      "drop-shadow",
    );
    expect(trophyImageClass(trophy({ rank: "platinum", unlocked: false }))).toBe(
      "opacity-60",
    );
    expect(trophyImageClass(trophy({ unlocked: true }))).toBe("");
    expect(trophyImageClass(trophy({ unlocked: false }))).toBe("opacity-80");
  });

  it("convertit les unités de design en hauteur CSS", () => {
    expect(rowHeight(108)).toBe("calc(108 * var(--u))");
  });

  it("additionne les décalages jusqu'au rail sans dépendre des transforms", () => {
    const rail = document.createElement("div");
    const middle = document.createElement("div");
    const row = document.createElement("div");
    Object.defineProperty(middle, "offsetTop", { value: 40 });
    Object.defineProperty(row, "offsetTop", { value: 12 });
    Object.defineProperty(row, "offsetParent", { value: middle, configurable: true });
    Object.defineProperty(middle, "offsetParent", { value: rail, configurable: true });

    expect(offsetWithinRail(row, rail)).toBe(52);
    expect(offsetWithinRail(rail, rail)).toBe(0);
  });
});
