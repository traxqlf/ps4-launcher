/** Erreurs de la recherche automatique de musique de thème (textes du back). */

export function isThemeCancellation(cause: unknown): boolean {
  return String(cause).includes("téléchargement annulé");
}

/**
 * Vrai quand le binaire yt-dlp figé n'arrive plus à lire YouTube. Le texte
 * vient de `YT_DLP_OUTDATED_PREFIX` dans src-tauri/src/lib.rs : les deux
 * doivent rester identiques.
 */
export function isThemeToolOutdated(cause: unknown): boolean {
  return String(cause).includes("yt-dlp obsolète");
}
