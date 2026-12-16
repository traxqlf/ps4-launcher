/* Helpers purs de l'écran Trophées : mise en forme des noms, rareté, dates,
   visuels et positionnement dans le rail. */

export interface Trophy {
  id: string;
  name: string;
  description: string;
  percent: number;
  rank: string;
  unlocked: boolean;
  /** Succès masqué : nom et description cachés jusqu'à révélation (Carré). */
  hidden?: boolean;
  /** Icône officielle couleur fournie par Steam. */
  icon?: string;
  /** Icône officielle grisée, affichée tant que le trophée est verrouillé. */
  icongray?: string;
  /** Date de déblocage en secondes Unix. */
  unlocked_at?: number | null;
}

export interface TrophyReport {
  appid: string;
  progress: number;
  unlocked: number;
  total: number;
  counts: {
    bronze: number;
    silver: number;
    gold: number;
    platinum: number;
  };
  trophies: Trophy[];
  /** Trophées débloqués depuis la vérification précédente. */
  new_trophies?: Trophy[];
  offline: boolean;
}

export const RANK_META: Record<string, { label: string; icon: string }> = {
  bronze: { label: "Bronze", icon: "/trophies/bronze.png" },
  argent: { label: "Argent", icon: "/trophies/silver.png" },
  or: { label: "Or", icon: "/trophies/gold.png" },
  platinum: { label: "Platine", icon: "/trophies/platinum.png" },
  // Ancien identifiant, conservé pour les rapports déjà en cache.
  platine: { label: "Platine", icon: "/trophies/platinum.png" },
};

// Trophée Platine ajouté par le launcher (Steam n'en fournit pas).
const PLATINUM_ID = "ps4_platinum_trophy";

export const LOCKED_ICON = "/trophies/hide.png";

export const TROPHY_COUNTS = [
  { key: "platinum", label: "Platine", icon: "/trophies/platinum.png" },
  { key: "gold", label: "Or", icon: "/trophies/gold.png" },
  { key: "silver", label: "Argent", icon: "/trophies/silver.png" },
  { key: "bronze", label: "Bronze", icon: "/trophies/bronze.png" },
] as const;

/** Hauteur d'une ligne en CSS : N unités de design, mises à l'échelle par --u. */
export function rowHeight(units: number): string {
  return `calc(${units} * var(--u))`;
}

/** Petits mots anglais qui restent collés quand Steam ne donne que l'identifiant. */
const FUNCTION_WORDS = new Set([
  "of",
  "the",
  "for",
  "is",
  "in",
  "on",
  "to",
  "and",
]);

/**
 * Même découpe que côté Rust : un bloc comme « Kingofthecups » est séparé sur
 * les petits mots, mais uniquement s'ils sont encadrés de fragments francs,
 * pour ne pas éclater « Champion » ou « Island ».
 */
function splitGlued(word: string): string[] {
  const chars = [...word];
  if (chars.length < 8) return [word];

  const pieces: string[] = [];
  let start = 0;
  let cursor = 0;
  while (cursor < chars.length) {
    let matched = 0;
    for (const wordFn of FUNCTION_WORDS) {
      const len = wordFn.length;
      if (cursor + len > chars.length) continue;
      if (chars.slice(cursor, cursor + len).join("").toLowerCase() !== wordFn) {
        continue;
      }
      const before = cursor - start;
      const after = chars.length - (cursor + len);
      const boundaryOk =
        cursor === start
          ? pieces.length > 0 && after >= 4
          : before >= 3 && after >= 3;
      if (boundaryOk) {
        matched = len;
        break;
      }
    }

    if (matched > 0) {
      if (cursor > start) pieces.push(chars.slice(start, cursor).join(""));
      pieces.push(chars.slice(cursor, cursor + matched).join(""));
      cursor += matched;
      start = cursor;
    } else {
      cursor += 1;
    }
  }

  if (start < chars.length) pieces.push(chars.slice(start).join(""));
  return pieces;
}

/** Filet de sécurité pour les noms encore collés renvoyés par Steam. */
export function formatTrophyName(raw: string): string {
  const spaced = raw
    .replace(/[_\-.]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim();
  const words = spaced.split(/\s+/).filter(Boolean).flatMap(splitGlued);
  if (words.length === 0) return raw.trim();

  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && FUNCTION_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function displayName(trophy: Trophy): string {
  // Un nom déjà lisible (avec espaces) est conservé tel quel.
  return /\s/.test(trophy.name) ? trophy.name : formatTrophyName(trophy.name);
}

export function rarityLabel(percent: number): string {
  if (percent < 5) return "Ultra rare";
  if (percent < 15) return "Très rare";
  if (percent < 50) return "Rare";
  return "Courant";
}

export function rarityColor(percent: number): string {
  if (percent < 5) return "#7FD4FF";
  if (percent < 15) return "#F5C451";
  if (percent < 50) return "#4AA8FF";
  return "#FFFFFF";
}

export function formatPercent(percent: number): string {
  return `${percent.toFixed(1).replace(".", ",")} %`;
}

/**
 * Position statique d'une ligne dans le rail. `offsetTop` ne dépend pas du
 * `translate3d` appliqué au rail : contrairement à `getBoundingClientRect`, il
 * ne change pas pendant la transition CSS et ne peut donc pas boucler.
 */
export function offsetWithinRail(element: HTMLElement, rail: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = element;
  while (node && node !== rail) {
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return top;
}

export function formatUnlockDate(seconds: number | null | undefined): string {
  if (!seconds) return "";
  return new Date(seconds * 1000).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

/** Icône officielle quand Steam la fournit, sinon le visuel PS4 du grade. */
export function trophyImage(trophy: Trophy): string {
  const fallback = (RANK_META[trophy.rank] ?? RANK_META.bronze).icon;
  if (trophy.unlocked) return trophy.icon || fallback;
  return trophy.icongray || LOCKED_ICON;
}

export function isPlatinum(trophy: Trophy): boolean {
  return (
    trophy.id === PLATINUM_ID ||
    trophy.rank === "platinum" ||
    trophy.rank === "platine"
  );
}

/** Le Platine brille bleu/blanc une fois obtenu, reste terne sinon. */
export function trophyImageClass(trophy: Trophy): string {
  if (isPlatinum(trophy)) {
    return trophy.unlocked
      ? "[filter:drop-shadow(0_0_9px_rgba(150,200,255,0.95))_drop-shadow(0_0_26px_rgba(255,255,255,0.55))]"
      : "opacity-60";
  }
  return trophy.unlocked ? "" : "opacity-80";
}

export function rarityText(trophy: Trophy): string {
  return `${rarityLabel(trophy.percent)} · ${formatPercent(trophy.percent)}`;
}
