/* Logique de l'écran Trophées : chargement des jeux et des rapports, filtrage
   de la fenêtre rendue, navigation clavier/manette, révélation et synchro.
   Le rendu, les styles et les animations du cadre restent dans TrophyModal. */

import { useEffect, useRef, useState, type WheelEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  playBack,
  playConfirm,
  playEnterMenu,
  playNav,
} from "../utils/ps4Audio";
import { hasSystemModifier, isMenuKey, isTypingTarget } from "./useGamepad";
import type { Game } from "../types";
import type { Trophy, TrophyReport } from "../components/trophyHelpers";

// Glissement des vues et fermeture de la modale.
export const TROPHY_MODAL_ANIM_MS = 320;

// Virtualisation de la liste détaillée : 5 trophées au-dessus, 10 en dessous.
const TROPHY_WINDOW_ABOVE = 5;
const TROPHY_WINDOW_BELOW = 10;

interface UseTrophyModalOptions {
  game: Game;
  onClose: () => void;
  onViewChange: (direction: 1 | -1) => void;
  onResetLayout: () => void;
}

export function useTrophyModal({
  game,
  onClose,
  onViewChange,
  onResetLayout,
}: UseTrophyModalOptions) {
  const [games, setGames] = useState<Game[]>([game]);
  const [stats, setStats] = useState<Record<string, TrophyReport | null>>({});
  const [level, setLevel] = useState(0);
  const [gamesCursor, setGamesCursor] = useState(0);
  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [report, setReport] = useState<TrophyReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [detailOpen, setDetailOpen] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [closing, setClosing] = useState(false);
  // Synchronisation manuelle (bouton dédié, Options ou Triangle).
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const wheelAtRef = useRef(0);

  const activeGame =
    games.find((item) => item.id === activeGameId) ??
    games.find((item) => item.id === game.id) ??
    games[0] ??
    game;
  const trophies = report?.trophies ?? [];
  const cursor = level === 0 ? gamesCursor : selectedIndex;

  const levelRef = useRef(level);
  levelRef.current = level;
  const gamesRef = useRef<Game[]>([game]);
  gamesRef.current = games;
  const gamesCursorRef = useRef(0);
  gamesCursorRef.current = gamesCursor;
  const selectedIndexRef = useRef(0);
  selectedIndexRef.current = selectedIndex;
  const detailOpenRef = useRef(false);
  detailOpenRef.current = detailOpen;
  const trophiesRef = useRef<Trophy[]>([]);
  trophiesRef.current = trophies;
  const activeGameRef = useRef<Game>(game);
  activeGameRef.current = activeGame;

  const closeRef = useRef<() => void>(() => {});
  const backRef = useRef<() => void>(() => {});
  const revealRef = useRef<() => void>(() => {});
  const activateRef = useRef<() => void>(() => {});
  const syncRef = useRef<() => void>(() => {});
  const syncingRef = useRef(false);

  closeRef.current = () => {
    if (closing) return;
    setClosing(true);
    playBack();
    window.setTimeout(onClose, TROPHY_MODAL_ANIM_MS);
  };

  // Niveau 1 : tous les jeux du launcher (repli sur le jeu ouvert).
  useEffect(() => {
    let cancelled = false;
    invoke<Game[]>("get_games")
      .then((list) => {
        if (cancelled) return;
        const target = list.length > 0 ? list : [game];
        gamesRef.current = target;
        setGames(target);
        const index = target.findIndex((item) => item.id === game.id);
        if (index >= 0) {
          gamesCursorRef.current = index;
          setGamesCursor(index);
        }
      })
      .catch(() => {
        if (cancelled) return;
        gamesRef.current = [game];
        setGames([game]);
      });
    return () => {
      cancelled = true;
    };
    // Le jeu sélectionné change d'identité à chaque rafraîchissement du ruban.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  // Progression de chaque jeu pour la vue principale (sans consommer les
  // notifications de trophées : `markNew: false`).
  useEffect(() => {
    let cancelled = false;
    for (const entry of games) {
      if (!entry.steam_appid) continue;
      invoke<TrophyReport>("get_game_trophies", {
        steamAppid: entry.steam_appid,
        markNew: false,
      })
        .then((data) => {
          if (cancelled) return;
          setStats((previous) => ({ ...previous, [entry.id]: data }));
        })
        .catch(() => {
          if (cancelled) return;
          setStats((previous) => ({ ...previous, [entry.id]: null }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [games]);

  // Niveau 2 : rapport complet du jeu ouvert (notifications comprises).
  useEffect(() => {
    if (level !== 1) return;
    const target = activeGameRef.current;
    if (!target.steam_appid) {
      setReport(null);
      setError("Steam AppID manquant. Lancez « Actualiser les jaquettes ».");
      return;
    }

    let cancelled = false;
    setReport(null);
    setError(null);
    invoke<TrophyReport>("get_game_trophies", {
      steamAppid: target.steam_appid,
      markNew: true,
    })
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((cause) => {
        if (!cancelled) setError(String(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [level, activeGameId]);

  function openGame(target: Game) {
    if (target.id !== activeGameRef.current.id) {
      setSelectedIndex(0);
      selectedIndexRef.current = 0;
      setDetailOpen(false);
      setRevealedIds(new Set());
    }
    setActiveGameId(target.id);
    levelRef.current = 1;
    setLevel(1);
    onResetLayout();
    onViewChange(1);
    playEnterMenu();
  }

  function openGameAt(target: Game, index: number) {
    if (index !== gamesCursorRef.current) {
      gamesCursorRef.current = index;
      setGamesCursor(index);
      playNav();
    }
    openGame(target);
  }

  function moveSelection(delta: 1 | -1) {
    if (detailOpenRef.current) return;
    if (levelRef.current === 0) {
      const total = gamesRef.current.length;
      if (total === 0) return;
      const next = Math.min(total - 1, Math.max(0, gamesCursorRef.current + delta));
      if (next === gamesCursorRef.current) return;
      gamesCursorRef.current = next;
      setGamesCursor(next);
      playNav();
      return;
    }
    const total = trophiesRef.current.length;
    if (total === 0) return;
    const next = Math.min(
      total - 1,
      Math.max(0, selectedIndexRef.current + delta),
    );
    if (next === selectedIndexRef.current) return;
    selectedIndexRef.current = next;
    setSelectedIndex(next);
    playNav();
  }

  /** Molette : même pas que Haut/Bas, avec un anti-rebond de 60 ms. */
  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    if (detailOpenRef.current) return;
    if (Math.abs(event.deltaY) < 4) return;
    const time = performance.now();
    if (time - wheelAtRef.current < 60) return;
    wheelAtRef.current = time;
    moveSelection(event.deltaY > 0 ? 1 : -1);
  }

  function openDetail() {
    if (levelRef.current !== 1) return;
    if (trophiesRef.current.length === 0) return;
    playConfirm();
    setDetailOpen(true);
  }

  function openTrophyAt(index: number) {
    if (index !== selectedIndexRef.current) {
      selectedIndexRef.current = index;
      setSelectedIndex(index);
      playNav();
    }
    openDetail();
  }

  backRef.current = () => {
    if (detailOpenRef.current) {
      playBack();
      setDetailOpen(false);
      return;
    }
    if (levelRef.current === 1) {
      playBack();
      levelRef.current = 0;
      setLevel(0);
      onResetLayout();
      onViewChange(-1);
      return;
    }
    closeRef.current();
  };

  revealRef.current = () => {
    if (levelRef.current !== 1) return;
    const trophy = trophiesRef.current[selectedIndexRef.current];
    if (!trophy || trophy.unlocked || !trophy.hidden) return;
    playNav();
    setRevealedIds((previous) => {
      const next = new Set(previous);
      if (next.has(trophy.id)) next.delete(trophy.id);
      else next.add(trophy.id);
      return next;
    });
  };

  activateRef.current = () => {
    if (levelRef.current === 0) {
      const target = gamesRef.current[gamesCursorRef.current];
      if (target) openGame(target);
      return;
    }
    openDetail();
  };

  /** Relit tous les succès locaux puis Steam, sans jamais bloquer l'interface. */
  async function syncTrophiesNow() {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setSyncNote(null);
    playConfirm();

    try {
      if (levelRef.current === 0) {
        // Niveau 1 : tous les jeux ; le back résout l'AppID si nécessaire.
        const entries = gamesRef.current;
        let updated = 0;
        let failed = 0;
        for (const entry of entries) {
          try {
            const data = await invoke<TrophyReport>("sync_game_trophies", {
              gameId: entry.id,
            });
            setStats((previous) => ({ ...previous, [entry.id]: data }));
            updated += 1;
          } catch {
            failed += 1;
          }
        }
        if (entries.length === 0) {
          setSyncNote("Aucun jeu dans la bibliothèque");
        } else {
          setSyncNote(
            failed === 0
              ? `${updated} jeu${updated > 1 ? "x" : ""} synchronisé${
                  updated > 1 ? "s" : ""
                }`
              : `${updated} synchronisé${
                  updated > 1 ? "s" : ""
                } · ${failed} sans succès`,
          );
        }
      } else {
        const target = activeGameRef.current;
        const data = await invoke<TrophyReport>("sync_game_trophies", {
          gameId: target.id,
        });
        setReport(data);
        setStats((previous) => ({ ...previous, [target.id]: data }));
        setError(null);
        setSyncNote(
          `${data.unlocked} / ${data.total} trophées à jour${
            data.offline ? " · cache hors ligne" : ""
          }`,
        );
      }
    } catch (cause) {
      setSyncNote(`Synchronisation impossible : ${String(cause)}`);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }

  syncRef.current = () => {
    void syncTrophiesNow();
  };

  // Manette : croix directionnelle / stick pour naviguer, Croix / Rond / Carré.
  // Le hook global d'App lit aussi les manettes : on lui renvoie une liste vide
  // le temps de l'écran et on interroge la vraie API pour notre navigation.
  useEffect(() => {
    const target = navigator as unknown as {
      getGamepads?: () => (Gamepad | null)[];
    };
    const api = target.getGamepads;
    const readPads = api ? api.bind(navigator) : null;
    if (api) target.getGamepads = () => [];

    let frame = 0;
    let lastNav = 0;
    let crossHeld = false;
    let circleHeld = false;
    let squareHeld = false;
    let triangleHeld = false;

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      let up = false;
      let down = false;
      let cross = false;
      let circle = false;
      let square = false;
      let triangle = false;

      for (const pad of readPads?.() ?? []) {
        if (!pad?.connected) continue;
        const axisY = pad.axes[1] ?? 0;
        // Zone morte stricte : le stick au repos ne doit jamais faire défiler.
        const stickUp = Math.abs(axisY) > 0.55 && axisY < 0;
        const stickDown = Math.abs(axisY) > 0.55 && axisY > 0;
        up = up || Boolean(pad.buttons[12]?.pressed) || stickUp;
        down = down || Boolean(pad.buttons[13]?.pressed) || stickDown;
        cross = cross || Boolean(pad.buttons[0]?.pressed);
        circle = circle || Boolean(pad.buttons[1]?.pressed);
        square = square || Boolean(pad.buttons[2]?.pressed);
        triangle = triangle || Boolean(pad.buttons[3]?.pressed);
      }

      if ((up || down) && now - lastNav >= 180) {
        lastNav = now;
        moveSelection(down ? 1 : -1);
      }

      if (cross && !crossHeld) activateRef.current();
      if (circle && !circleHeld) backRef.current();
      if (square && !squareHeld) revealRef.current();
      if (triangle && !triangleHeld) syncRef.current();
      crossHeld = cross;
      circleHeld = circle;
      squareHeld = square;
      triangleHeld = triangle;
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      if (api) target.getGamepads = api;
    };
  }, []);

  // Neutralise les raccourcis globaux (lancer, navigation) sous l'overlay.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasSystemModifier(event)) return;
      const id = event.key.toLowerCase();

      if (isTypingTarget(event.target)) {
        // Aucun champ ici, mais on garde le même contrat que les autres fenêtres.
        if (id === "escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          backRef.current();
        }
        return;
      }
      // « R » et Tab révèlent les trophées masqués en plus de Carré (X).
      if (!isMenuKey(id) && id !== "r" && event.key !== "Tab") return;

      event.preventDefault();
      event.stopImmediatePropagation();

      // Une action ne part qu'une fois par pression (contrairement aux directions).
      const isDirection =
        id === "arrowup" || id === "z" || id === "arrowdown" || id === "s";
      if (event.repeat && !isDirection) return;

      if (id === "b" || id === "escape" || id === "backspace") {
        backRef.current();
        return;
      }
      if (id === "arrowup" || id === "z") {
        moveSelection(-1);
        return;
      }
      if (id === "arrowdown" || id === "s") {
        moveSelection(1);
        return;
      }
      if (id === "x" || id === "r" || event.key === "Tab") {
        revealRef.current();
        return;
      }
      // Options (Y / O) : synchronisation manuelle des trophées.
      if (id === "y" || id === "o") {
        syncRef.current();
        return;
      }
      if (id === "a" || id === "enter") activateRef.current();
      // q, d : avalés, l'écran n'a pas d'autre action.
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // Un succès masqué et verrouillé reste anonyme tant que Carré ne l'a pas
  // révélé : ni nom, ni description, ni visuel d'origine.
  const focused = trophies[selectedIndex];
  const isMasked = (trophy: Trophy) =>
    Boolean(trophy.hidden && !trophy.unlocked && !revealedIds.has(trophy.id));
  const focusedHidden = Boolean(focused?.hidden && !focused.unlocked);
  const focusedMasked = focused ? isMasked(focused) : false;

  // Seuls ~16 trophées sont montés dans le DOM, quelle que soit la taille du jeu.
  const windowStart = Math.max(0, selectedIndex - TROPHY_WINDOW_ABOVE);
  const windowEnd = Math.min(
    trophies.length,
    selectedIndex + TROPHY_WINDOW_BELOW + 1,
  );
  const visibleTrophies = trophies.slice(windowStart, windowEnd);

  // Totaux de tous les jeux, pour l'en-tête du niveau 1.
  const globalCounts = { platinum: 0, gold: 0, silver: 0, bronze: 0 };
  let globalUnlocked = 0;
  let globalTotal = 0;
  for (const entry of Object.values(stats)) {
    if (!entry) continue;
    globalCounts.platinum += entry.counts.platinum;
    globalCounts.gold += entry.counts.gold;
    globalCounts.silver += entry.counts.silver;
    globalCounts.bronze += entry.counts.bronze;
    globalUnlocked += entry.unlocked;
    globalTotal += entry.total;
  }
  const globalPercent =
    globalTotal > 0 ? (globalUnlocked / globalTotal) * 100 : 0;
  const globalPoints =
    globalCounts.platinum * 180 +
    globalCounts.gold * 90 +
    globalCounts.silver * 30 +
    globalCounts.bronze * 15;
  const globalLevel = Math.floor(globalPoints / 300) + 1;

  return {
    games,
    stats,
    level,
    gamesCursor,
    activeGame,
    trophies,
    report,
    error,
    selectedIndex,
    detailOpen,
    cursor,
    closing,
    syncing,
    syncNote,
    focused,
    isMasked,
    focusedHidden,
    focusedMasked,
    windowStart,
    windowEnd,
    visibleTrophies,
    globalCounts,
    globalUnlocked,
    globalTotal,
    globalPercent,
    globalLevel,
    openGameAt,
    openTrophyAt,
    handleWheel,
    syncTrophies: syncRef.current,
  };
}
