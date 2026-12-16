import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "ps4-launcher:notifications";

async function freshStore() {
  vi.resetModules();
  return import("./notificationStore");
}

describe("notificationStore", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("relit un historique sérialisé en ignorant le JSON abîmé et les entrées invalides", async () => {
    const { parseNotificationHistory } = await freshStore();

    expect(parseNotificationHistory(null)).toEqual([]);
    expect(parseNotificationHistory("")).toEqual([]);
    expect(parseNotificationHistory("{tronqué")).toEqual([]);
    expect(parseNotificationHistory('{"entries":[]}')).toEqual([]);

    const parsed = parseNotificationHistory(
      JSON.stringify([
        {
          id: 4,
          title: "Récent",
          at: 200,
          icon: "trophy",
          read: true,
          subtitle: "Or",
        },
        { title: "Sans icône", at: 100 },
        { title: "Ancien", at: 50, icon: "inconnu" },
        { title: 42, at: 60 },
        { title: "Date invalide", at: "hier" },
        null,
      ]),
    );

    expect(parsed.map((entry) => entry.title)).toEqual([
      "Récent",
      "Sans icône",
      "Ancien",
    ]);
    expect(parsed[0]).toMatchObject({
      id: 4,
      icon: "trophy",
      read: true,
      subtitle: "Or",
    });
    expect(parsed[1]).toMatchObject({ id: 2, icon: "info", read: false });
    expect(parsed[2].icon).toBe("info");
  });

  it("recharge l'historique persistant au démarrage et compte les non lues", async () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify([
        { id: 7, title: "Ancienne", at: 100, read: true },
        { id: 9, title: "Nouvelle", at: 300, icon: "playtime" },
      ]),
    );
    const store = await freshStore();

    const snapshot = store.getNotificationSnapshot();
    expect(snapshot.entries.map((entry) => entry.title)).toEqual([
      "Nouvelle",
      "Ancienne",
    ]);
    expect(snapshot.unread).toBe(1);

    // Les identifiants continuent après le plus grand identifiant relu.
    store.recordNotification({ title: "Suivante" });
    expect(store.getNotificationSnapshot().entries[0].id).toBe(10);
  });

  it("ajoute une notification en tête, la persiste et prévient les abonnés", async () => {
    const store = await freshStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribeHistory(listener);

    store.recordNotification({
      title: "Trophée obtenu",
      subtitle: "Platine · Jeu",
      icon: "trophy",
    });
    store.recordNotification({ title: "Deuxième" });

    const snapshot = store.getNotificationSnapshot();
    expect(snapshot.entries.map((entry) => entry.title)).toEqual([
      "Deuxième",
      "Trophée obtenu",
    ]);
    expect(snapshot.unread).toBe(2);
    expect(snapshot.entries[1]).toMatchObject({
      icon: "trophy",
      read: false,
      subtitle: "Platine · Jeu",
    });
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    expect(stored).toHaveLength(2);
    expect(stored[0].title).toBe("Deuxième");
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.recordNotification({ title: "Troisième" });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("plafonne l'historique à 50 entrées, les plus récentes en tête", async () => {
    const store = await freshStore();
    for (let index = 1; index <= 55; index += 1) {
      store.recordNotification({ title: `Notification ${index}` });
    }
    const entries = store.getNotificationSnapshot().entries;
    expect(entries).toHaveLength(50);
    expect(entries[0].title).toBe("Notification 55");
    expect(entries[49].title).toBe("Notification 6");
  });

  it("met toutes les notifications comme lues et le persiste", async () => {
    const store = await freshStore();
    store.recordNotification({ title: "Une" });
    store.recordNotification({ title: "Deux" });
    const listener = vi.fn();
    store.subscribeHistory(listener);

    store.markNotificationsRead();
    expect(store.getNotificationSnapshot().unread).toBe(0);
    expect(
      store.getNotificationSnapshot().entries.every((entry) => entry.read),
    ).toBe(true);
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    expect(stored.every((entry: { read: boolean }) => entry.read)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    // Déjà tout lu : aucune écriture ni notification supplémentaire.
    store.markNotificationsRead();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("supprime une notification par son identifiant", async () => {
    const store = await freshStore();
    store.recordNotification({ title: "Une" });
    store.recordNotification({ title: "Deux" });
    const entries = store.getNotificationSnapshot().entries;
    const second = entries.find((entry) => entry.title === "Deux")!;
    const listener = vi.fn();
    store.subscribeHistory(listener);

    store.removeNotification(second.id);
    expect(
      store.getNotificationSnapshot().entries.map((entry) => entry.title),
    ).toEqual(["Une"]);
    expect(store.getNotificationSnapshot().unread).toBe(1);
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? "[]")).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);

    // Identifiant inconnu : rien ne change.
    store.removeNotification(9999);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("empile les notifications dans la file du bandeau et la borne à 8", async () => {
    const store = await freshStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribeQueue(listener);

    for (let index = 1; index <= 10; index += 1) {
      store.notify({ title: `Bandeau ${index}`, icon: "game" });
    }
    expect(listener).toHaveBeenCalledTimes(10);
    // Toutes sont dans l'historique, même celles écartées de la file.
    expect(store.getNotificationSnapshot().entries).toHaveLength(10);

    const queued = [];
    for (let index = 0; index < 8; index += 1) {
      queued.push(store.dequeueNotification()?.title);
    }
    expect(queued).toEqual([
      "Bandeau 3",
      "Bandeau 4",
      "Bandeau 5",
      "Bandeau 6",
      "Bandeau 7",
      "Bandeau 8",
      "Bandeau 9",
      "Bandeau 10",
    ]);
    expect(store.dequeueNotification()).toBeUndefined();
    unsubscribe();
  });

  it("reste utilisable quand localStorage est corrompu", async () => {
    window.localStorage.setItem(KEY, "{pas du json");
    const store = await freshStore();
    expect(store.getNotificationSnapshot()).toEqual({
      entries: [],
      unread: 0,
    });

    store.recordNotification({ title: "Après corruption" });
    expect(store.getNotificationSnapshot().entries).toHaveLength(1);
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? "[]")).toHaveLength(1);
  });
});
