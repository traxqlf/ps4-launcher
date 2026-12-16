/* Rapports de trophées de l'accueil : rapport reçu du bus, chargement fiable
   à l'ouverture du tiroir d'informations et invalidation après un
   rafraîchissement de jaquette. Aucune navigation ici. */

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { TrophyUpdate } from "../utils/trophyBus";
import type { TrophyReport } from "../components/trophyHelpers";
import type { RibbonMode } from "../components/Ps4Ribbon";
import type { Game } from "../types";

export interface TrophyReportsOptions {
  level: RibbonMode;
  selected: Game | null;
  setLocalError: (message: string) => void;
}

export interface TrophyReports {
  selectedReport: TrophyReport | null;
  handleTrophyReport: (update: TrophyUpdate) => void;
  invalidateReport: (gameId: string) => void;
}

export function useTrophyReports({
  level,
  selected,
  setLocalError,
}: TrophyReportsOptions): TrophyReports {
  const [reports, setReports] = useState<Record<string, TrophyReport>>({});

  /** Rapport de trophées reçu du bus : l'écran Trophées le relit. */
  function handleTrophyReport(update: TrophyUpdate) {
    setReports((previous) => ({
      ...previous,
      [update.gameId]: update.report,
    }));
  }

  /** Oublie le rapport d'un jeu pour le recharger après une nouvelle jaquette. */
  function invalidateReport(gameId: string) {
    setReports((previous) => {
      const next = { ...previous };
      delete next[gameId];
      return next;
    });
  }

  useEffect(() => {
    if (level !== "info" || !selected?.steam_appid) return;
    const gameId = selected.id;
    if (reports[gameId]) return;

    let cancelled = false;
    invoke<TrophyReport>("get_game_trophies", {
      steamAppid: selected.steam_appid,
    })
      .then((report) => {
        if (cancelled || !report) return;
        setReports((previous) => ({ ...previous, [gameId]: report }));
      })
      .catch((cause) => {
        if (cancelled) return;
        setLocalError(`Trophées indisponibles: ${String(cause)}`);
      });

    return () => {
      cancelled = true;
    };
  }, [level, selected?.id, selected?.steam_appid, reports, setLocalError]);

  const selectedReport = selected ? (reports[selected.id] ?? null) : null;

  return { selectedReport, handleTrophyReport, invalidateReport };
}
