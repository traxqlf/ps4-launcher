/* Mise à jour du logiciel système : détection au démarrage puis installation
   silencieuse (l'installeur NSIS relance le launcher), sans retéléchargement
   manuel. Le bandeau PS4 ne sert plus que d'indicateur ou de secours. */

import { useEffect, useRef, useState } from "react";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import type { Game } from "../types";
import { playDialogYes, playError, playSystemMessage } from "../utils/ps4Audio";
import { Ps4UpdateBanner } from "./Ps4UpdateBanner";

interface SystemUpdateProps {
  /** Miroir du lancement en cours, partagé avec Ps4Home. */
  launchingGameRef: { readonly current: Game | null };
  /** Miroir de la session de jeu active, partagé avec Ps4Home. */
  gameSessionActiveRef: { readonly current: boolean };
}

export function SystemUpdate({
  launchingGameRef,
  gameSessionActiveRef,
}: SystemUpdateProps) {
  const [systemUpdate, setSystemUpdate] = useState<Update | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const updateCheckStarted = useRef(false);
  const installingUpdateRef = useRef(false);

  // Téléchargement + installation. Sur Windows, l'installeur NSIS prend le
  // relais en mode silencieux et relance l'application tout seul.
  const installSystemUpdate = async (target?: Update | null) => {
    const update = target ?? systemUpdate;
    if (!update || installingUpdateRef.current) return;
    // Jamais pendant une partie (0 % CPU réseau côté launcher, jeu intact).
    if (launchingGameRef.current !== null || gameSessionActiveRef.current) {
      return;
    }
    installingUpdateRef.current = true;
    setSystemUpdate(update);
    setInstallingUpdate(true);
    setUpdateError(null);
    playDialogYes();
    try {
      await update.downloadAndInstall();
      await relaunch();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      console.error("[mise à jour] installation impossible:", caught);
      installingUpdateRef.current = false;
      setInstallingUpdate(false);
      setUpdateError(message);
      playError();
    }
  };

  useEffect(() => {
    // Production uniquement : en dev, la vérification interrogerait la release
    // publiée alors que le binaire local n'est pas signé.
    if (import.meta.env.DEV || updateCheckStarted.current) return;
    updateCheckStarted.current = true;
    let cancelled = false;
    let autoInstallTimer = 0;

    const lookForUpdate = async () => {
      try {
        const found = await check();
        if (cancelled || !found) return;
        setSystemUpdate(found);
        playSystemMessage();
        // Délai court : le bandeau s'affiche, puis l'installation démarre
        // seule. Aucun `.exe` à retélécharger depuis GitHub.
        autoInstallTimer = window.setTimeout(() => {
          if (!cancelled) void installSystemUpdate(found);
        }, 2500);
      } catch (caught) {
        console.error("[mise à jour] vérification impossible:", caught);
      }
    };

    void lookForUpdate();
    return () => {
      cancelled = true;
      window.clearTimeout(autoInstallTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!systemUpdate) return null;

  return (
    <Ps4UpdateBanner
      installing={installingUpdate}
      error={updateError}
      onRetry={() => {
        void installSystemUpdate();
      }}
    />
  );
}
