import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { TrophyReport } from "../components/TrophyModal";

/** Rapport de trophées diffusé par le back après une synchronisation. */
export interface TrophyUpdate {
  gameId: string;
  report: TrophyReport;
}

type TrophyListener = (update: TrophyUpdate) => void;

const listeners = new Set<TrophyListener>();
const pending: TrophyUpdate[] = [];

// Abonnement installé au chargement du module, avant le rendu React : les
// rapports émis pendant le boot sont mis en attente puis rejoués.
void listen<TrophyUpdate>("trophies-updated", (event) => {
  const update = event.payload;
  if (!update?.gameId || !update.report) return;
  if (listeners.size === 0) {
    pending.push(update);
    if (pending.length > 64) pending.shift();
    return;
  }
  for (const listener of listeners) listener(update);
}).catch((cause) => console.error("Écoute trophies-updated:", cause));

/**
 * Reçoit les rapports de trophées. Les rapports arrivés avant l'abonnement
 * sont rejoués immédiatement.
 */
export function onTrophyUpdate(listener: TrophyListener): UnlistenFn {
  listeners.add(listener);
  for (const update of pending.splice(0)) listener(update);
  return () => {
    listeners.delete(listener);
  };
}
