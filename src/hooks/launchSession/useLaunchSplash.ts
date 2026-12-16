/* Cycle de vie du splash : minuteries, blur DOM / focus Tauri et always-on-top.
   Le lancement réel n'est déclenché qu'une fois, à 1800 ms ou au blur, sauf
   annulation. Les verrous, l'état et la suspension restent la propriété de
   useLaunchSession. */

import { useEffect, useRef, type RefObject } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Game } from "../../types";

// Durée de l'écran de démarrage avant de lancer réellement l'exécutable.
const SPLASH_MS = 1800;
// Plafond absolu du splash : l'overlay ne doit jamais rester au-delà de ~2,5 s
// ni bloquer les entrées au retour sur le launcher.
const SPLASH_AUTO_CLOSE_MS = 2500;

export interface LaunchSplashOptions {
  /** Jeu dont le splash est affiché, ou null quand aucun splash n'est actif. */
  launchingGame: Game | null;
  /** Verrou synchrone prioritaire partagé avec useLaunchSession. */
  isLaunchingRef: RefObject<boolean>;
  /** Vrai dès que la commande Rust a réellement été déclenchée. */
  launchInvokedRef: RefObject<boolean>;
  /** Fermeture du splash courant, utilisée par le timeout, la manette et Échap. */
  closeSplashRef: RefObject<(() => void) | null>;
  /** Action de lancement la plus récente, lue au moment du timeout. */
  launchActionRef: RefObject<() => void | Promise<void>>;
  /** Appelé quand l'overlay se retire, avec l'état de session résultant. */
  onSplashClosed: (gameRunning: boolean) => void;
  /** Appelé si l'action de lancement échoue après l'invocation Rust. */
  onLaunchFailure: (cause: unknown) => void;
}

export function useLaunchSplash({
  launchingGame,
  isLaunchingRef,
  launchInvokedRef,
  closeSplashRef,
  launchActionRef,
  onSplashClosed,
  onLaunchFailure,
}: LaunchSplashOptions): void {
  const callbacksRef = useRef({ onSplashClosed, onLaunchFailure });
  callbacksRef.current = { onSplashClosed, onLaunchFailure };

  // Le splash est borné à ~2,5 s et disparaît dès que la fenêtre perd le
  // focus : il ne peut plus masquer l'accueil ni bloquer les entrées au
  // retour d'un jeu. Il n'est remonté que par un nouveau `startLaunch`.
  useEffect(() => {
    if (!launchingGame) return;
    const appWindow = getCurrentWindow();
    let closed = false;
    let launched = false;
    let unlistenFocus: (() => void) | undefined;
    let launchTimer = 0;
    let autoCloseTimer = 0;

    const closeSplash = (gameRunning: boolean) => {
      if (closed) return;
      closed = true;
      closeSplashRef.current = null;
      // Splash refermé avant tout appel Rust : rien n'a été lancé, on peut
      // réessayer. Après un appel Rust, le verrou reste tenu jusqu'à la fin
      // réelle de la session (événement games-updated / game-session-ended).
      if (!gameRunning && !launchInvokedRef.current) {
        isLaunchingRef.current = false;
      }
      window.clearTimeout(launchTimer);
      window.clearTimeout(autoCloseTimer);
      unlistenFocus?.();
      window.removeEventListener("blur", onWindowBlur);
      void appWindow
        .setAlwaysOnTop(false)
        .catch((cause) => console.warn("[splash] alwaysOnTop:", cause));
      callbacksRef.current.onSplashClosed(gameRunning);
    };
    // Rond / Échap : si la commande Rust est déjà partie, le jeu continue et
    // la session reste suivie ; sinon le splash est simplement annulé.
    closeSplashRef.current = () => closeSplash(launchInvokedRef.current);

    /** Lance le processus une seule fois, avec un échec toujours nettoyé. */
    const launchNow = () => {
      if (launched) return;
      launched = true;
      launchInvokedRef.current = true;
      void Promise.resolve(launchActionRef.current()).catch((cause) => {
        callbacksRef.current.onLaunchFailure(cause);
      });
    };

    void appWindow
      .setAlwaysOnTop(true)
      .catch((cause) => console.warn("[splash] alwaysOnTop:", cause));

    launchTimer = window.setTimeout(launchNow, SPLASH_MS);
    // Plafond absolu : l'overlay se retire même si la fenêtre du jeu n'est
    // pas encore détectée par le back.
    autoCloseTimer = window.setTimeout(() => {
      closeSplash(launchInvokedRef.current);
    }, SPLASH_AUTO_CLOSE_MS);

    const onWindowBlur = () => {
      // Le launcher cède le premier plan au jeu ou passe en arrière-plan :
      // l'overlay disparaît tout de suite. On déclenche le lancement prévu
      // s'il ne l'a pas encore été, pour ne pas annuler l'action utilisateur.
      launchNow();
      closeSplash(true);
    };
    window.addEventListener("blur", onWindowBlur);

    // La WebView minimisée ne relaie pas toujours le blur DOM : l'événement
    // natif Tauri garantit la fermeture instantanée de l'overlay.
    void appWindow
      .onFocusChanged(({ payload: focused }) => {
        if (!focused) onWindowBlur();
      })
      .then((stop) => {
        if (closed) stop();
        else unlistenFocus = stop;
      })
      .catch((cause) =>
        console.warn("[splash] focus Tauri indisponible:", cause),
      );

    return () => {
      closed = true;
      closeSplashRef.current = null;
      window.clearTimeout(launchTimer);
      window.clearTimeout(autoCloseTimer);
      unlistenFocus?.();
      window.removeEventListener("blur", onWindowBlur);
      void appWindow.setAlwaysOnTop(false).catch(() => {});
    };
  }, [
    launchingGame,
    isLaunchingRef,
    launchInvokedRef,
    closeSplashRef,
    launchActionRef,
  ]);
}
