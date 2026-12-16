/** Durée de jeu lisible en français (« Jamais joué », « 2 min jouées », « 3,5 h jouées »). */
export function formatPlaytime(seconds: number): string {
  if (seconds <= 0) return "Jamais joué";
  if (seconds < 3600) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    return `${minutes} min jouées`;
  }
  return `${(seconds / 3600).toFixed(1).replace(".", ",")} h jouées`;
}
