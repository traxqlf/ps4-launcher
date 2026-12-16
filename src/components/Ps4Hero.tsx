/* Cadre phare, bouton Démarrer et titre du jeu sélectionné.
   Le clic souris (detail > 0) est filtré en mode manette par
   shouldIgnoreClick ; l'activation sans détail reste transmise. La validation
   clavier/manette est gérée par le parent et la barre de fonctions. */

import { useEffect, useState } from "react";
import type { Game } from "../types";
import { shouldIgnoreClick } from "../hooks/useGamepad";

interface Ps4HeroProps {
  game: Pick<Game, "id" | "title"> | null;
  /** Menu système : le cadre et le bouton s'effacent, le titre reste lisible. */
  systemFocused: boolean;
  /** Lancement en cours : le bouton est désactivé et affiche l'attente. */
  busy: boolean;
  onLaunch: () => void | Promise<void>;
}

const du = (value: number) => `calc(${value} * var(--u))`;

export function Ps4Hero({
  game,
  systemFocused,
  busy,
  onLaunch,
}: Ps4HeroProps) {
  const gameId = game?.id ?? null;
  const [startDeployed, setStartDeployed] = useState(false);

  // Le bandeau « Démarrer » se déploie au lieu d'apparaître d'un coup ; il
  // reste en place d'un jeu à l'autre, puis se replie quand aucun jeu n'est
  // sélectionné (suppression), afin de ne pas rejouer un repli visible.
  useEffect(() => {
    if (!gameId) {
      setStartDeployed(false);
      return;
    }
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setStartDeployed(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [gameId]);

  return (
    <>
      {/* Cadre blanc : bordure, halo et bouton Démarrer de la tuile phare.
          La barre de fonctions prend le relais quand elle a le focus. */}
      <div className={`ps4-phare ${game && !systemFocused ? "" : "hidden"}`}>
        <div className="ps4-phare-border" aria-hidden="true" />
        <div
          className="ps4-start-slot"
          style={{
            maxHeight: startDeployed ? du(90) : 0,
            opacity: startDeployed ? 1 : 0,
            transform: startDeployed
              ? "translateY(0)"
              : `translateY(${du(-8)})`,
            transition:
              "max-height 360ms cubic-bezier(0.16, 1, 0.3, 1), opacity 360ms cubic-bezier(0.16, 1, 0.3, 1), transform 360ms cubic-bezier(0.16, 1, 0.3, 1)",
            pointerEvents: startDeployed ? "auto" : "none",
          }}
        >
          <button
            type="button"
            onClick={(event) => {
              if (shouldIgnoreClick(event)) return;
              onLaunch();
            }}
            disabled={busy || !game}
            className="ps4-start"
          >
            {busy ? "Lancement…" : "Démarrer"}
          </button>
        </div>
      </div>

      <div className="ps4-title-slot">
        {game ? (
          <h1
            key={game.id}
            className="ps4-title"
            style={{
              animationDuration: "360ms",
              animationTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
            }}
          >
            {game.title}
          </h1>
        ) : null}
      </div>
    </>
  );
}
