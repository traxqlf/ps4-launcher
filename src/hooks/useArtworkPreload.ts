/* Préchargement des visuels du launcher : les fonds 4K et les jaquettes sont
   décodés une fois en arrière-plan pour ne pas bloquer le thread principal au
   moment d'afficher une nouvelle image. */

import { useEffect } from "react";

export interface GameArtwork {
  cover_url: string | null;
  bg_url: string | null;
  splash_url?: string | null;
}

// Tuiles permanentes : leurs visuels doivent être prêts avant le premier
// survol, sans attendre que les jeux soient chargés.
const PERMANENT_TILE_IMAGES = [
  "/images/psstore_large.png",
  "/images/LibraryNew.png",
];

// Cache partagé par toute l'application : une URL n'est décodée qu'une fois.
const preloadedImageUrls = new Set<string>();
const preloadedImages: HTMLImageElement[] = [];

function preloadImage(url: string | null | undefined) {
  if (!url || preloadedImageUrls.has(url)) return;
  preloadedImageUrls.add(url);
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  preloadedImages.push(image);
  const decoded = image.decode?.();
  decoded?.catch(() => {
    preloadedImageUrls.delete(url);
    const index = preloadedImages.indexOf(image);
    if (index >= 0) preloadedImages.splice(index, 1);
  });
}

for (const url of PERMANENT_TILE_IMAGES) preloadImage(url);

export function useArtworkPreload(games: readonly GameArtwork[]): void {
  const artworkKey = games
    .map(
      (game) =>
        `${game.cover_url ?? ""}\n${game.bg_url ?? ""}\n${game.splash_url ?? ""}`,
    )
    .join("\n");

  useEffect(() => {
    for (const url of PERMANENT_TILE_IMAGES) preloadImage(url);
    for (const game of games) {
      preloadImage(game.cover_url);
      preloadImage(game.bg_url);
      preloadImage(game.splash_url);
    }
    // Le décodage ne dépend que des URLs, pas des autres champs des jeux.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artworkKey]);
}
