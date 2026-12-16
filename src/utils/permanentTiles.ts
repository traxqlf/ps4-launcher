import type { Game } from "../types";

// Tuiles permanentes injectées par App : ce ne sont pas des jeux.
const STORE_ID = "playstation_store";
const LIBRARY_ID = "library";

/**
 * Tuile verrouillée (Store, Bibliothèque) : pas de suppression, pas de
 * trophées, pas d'options de lancement ni de jaquette à actualiser.
 */
export function isPermanentTile(game: Game | null | undefined): boolean {
  if (!game) return false;
  return (
    (game as Game & { isPermanent?: boolean }).isPermanent === true ||
    game.id === STORE_ID ||
    game.id === LIBRARY_ID
  );
}

export function isStoreGame(game: Game | null | undefined): boolean {
  return game?.id === STORE_ID;
}

export function isLibraryGame(game: Game | null | undefined): boolean {
  return game?.id === LIBRARY_ID;
}
