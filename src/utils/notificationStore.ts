/**
 * Historique persistant et file d'attente des notifications PS4 (Orbis OS).
 * Logique pure, sans React : testable dans jsdom et partagée par le bandeau
 * (Ps4Notification) et la liste plein écran (Ps4NotificationsPanel).
 */

export type Ps4NotificationIcon =
  | "gamepad"
  | "gamepad-off"
  | "game"
  | "playtime"
  | "trophy"
  | "info";

export interface Ps4NotificationInput {
  title: string;
  subtitle?: string;
  icon?: Ps4NotificationIcon;
}

/** Entrée de l'historique (liste des notifications). */
export interface Ps4NotificationRecord extends Ps4NotificationInput {
  id: number;
  /** Horodatage d'arrivée (ms epoch). */
  at: number;
  read: boolean;
}

export interface NotificationSnapshot {
  entries: Ps4NotificationRecord[];
  unread: number;
}

export interface Ps4NotificationItem extends Ps4NotificationInput {
  id: number;
}

// Au-delà, on jette les plus anciennes : une rafale d'événements ne doit pas
// faire défiler un bandeau pendant des minutes.
const MAX_QUEUE = 8;

// Historique persistant : 50 entrées maximum, les plus récentes en tête.
export const NOTIFICATION_HISTORY_KEY = "ps4-launcher:notifications";
export const NOTIFICATION_HISTORY_LIMIT = 50;
const NOTIFICATION_ICONS: Ps4NotificationIcon[] = [
  "gamepad",
  "gamepad-off",
  "game",
  "playtime",
  "trophy",
  "info",
];

/** Relit un historique sérialisé : JSON invalide ou entrées abîmées ignorés. */
export function parseNotificationHistory(
  raw: string | null,
): Ps4NotificationRecord[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object",
    )
    .filter(
      (item) =>
        typeof item.title === "string" &&
        typeof item.at === "number" &&
        Number.isFinite(item.at),
    )
    .map((item, index) => ({
      id:
        typeof item.id === "number" && Number.isFinite(item.id)
          ? item.id
          : index + 1,
      title: item.title as string,
      subtitle:
        typeof item.subtitle === "string" ? item.subtitle : undefined,
      icon: NOTIFICATION_ICONS.includes(item.icon as Ps4NotificationIcon)
        ? (item.icon as Ps4NotificationIcon)
        : "info",
      at: item.at as number,
      read: item.read === true,
    }))
    .sort((a, b) => b.at - a.at || b.id - a.id)
    .slice(0, NOTIFICATION_HISTORY_LIMIT);
}

function loadHistory(): Ps4NotificationRecord[] {
  if (typeof window === "undefined") return [];
  try {
    return parseNotificationHistory(
      window.localStorage.getItem(NOTIFICATION_HISTORY_KEY),
    );
  } catch {
    return [];
  }
}

const queue: Ps4NotificationItem[] = [];
const queueListeners = new Set<() => void>();
let history: Ps4NotificationRecord[] = loadHistory();
let nextId = history.reduce((max, item) => Math.max(max, item.id), 0) + 1;
const historyListeners = new Set<() => void>();

function buildSnapshot(): NotificationSnapshot {
  return {
    entries: history,
    unread: history.reduce((count, item) => count + (item.read ? 0 : 1), 0),
  };
}
let snapshot: NotificationSnapshot = buildSnapshot();

function commitHistory() {
  snapshot = buildSnapshot();
  try {
    window.localStorage.setItem(NOTIFICATION_HISTORY_KEY, JSON.stringify(history));
  } catch {
    // localStorage indisponible : l'historique reste en mémoire pour la session.
  }
  for (const listener of historyListeners) listener();
}

function pushHistory(input: Ps4NotificationInput): Ps4NotificationRecord {
  const record: Ps4NotificationRecord = {
    title: input.title,
    subtitle: input.subtitle,
    icon: input.icon ?? "info",
    id: nextId,
    at: Date.now(),
    read: false,
  };
  nextId += 1;
  history = [record, ...history].slice(0, NOTIFICATION_HISTORY_LIMIT);
  return record;
}

/** Dernier instantané de l'historique (référence stable entre deux changements). */
export function getNotificationSnapshot(): NotificationSnapshot {
  return snapshot;
}

/** Abonne un écouteur aux changements de l'historique. */
export function subscribeHistory(listener: () => void): () => void {
  historyListeners.add(listener);
  return () => {
    historyListeners.delete(listener);
  };
}

/** Abonne le bandeau à l'arrivée d'une notification dans la file. */
export function subscribeQueue(listener: () => void): () => void {
  queueListeners.add(listener);
  return () => {
    queueListeners.delete(listener);
  };
}

/** Retire la prochaine notification à afficher, ou `undefined` si la file est vide. */
export function dequeueNotification(): Ps4NotificationItem | undefined {
  return queue.shift();
}

/** Ajoute une entrée à l'historique sans afficher de bandeau (trophées). */
export function recordNotification(input: Ps4NotificationInput): void {
  pushHistory(input);
  commitHistory();
}

/** Ajoute une notification au bandeau et à l'historique. */
export function notify(input: Ps4NotificationInput) {
  const record = pushHistory(input);
  commitHistory();
  queue.push({ icon: "info", ...input, id: record.id });
  while (queue.length > MAX_QUEUE) queue.shift();
  for (const listener of queueListeners) listener();
}

/** Marque toutes les notifications comme lues (ouverture de la liste). */
export function markNotificationsRead(): void {
  if (!history.some((item) => !item.read)) return;
  history = history.map((item) => (item.read ? item : { ...item, read: true }));
  commitHistory();
}

/** Supprime une notification de l'historique (Triangle dans la liste). */
export function removeNotification(id: number): void {
  const next = history.filter((item) => item.id !== id);
  if (next.length === history.length) return;
  history = next;
  commitHistory();
}
