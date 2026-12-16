import { useEffect, useState } from "react";

interface Ps4ClockProps {
  /** Jeu lancé, session en cours ou fenêtre masquée : l'horloge se fige. */
  paused?: boolean;
}

/**
 * Horloge de la barre système (format HH:MM, locale française).
 *
 * L'état et l'intervalle d'une seconde vivent ici : seul ce petit composant se
 * re-rend chaque seconde, l'écran d'accueil complet reste figé.
 */
export function Ps4Clock({ paused = false }: Ps4ClockProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    // Pendant une partie, aucune seconde ne réveille le thread principal.
    // Le retour au menu remet l'heure à jour avant de relancer le minuteur.
    setNow(new Date());
    if (paused) return;
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [paused]);

  const clock = now.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });

  return <time className="ps4-clock">{clock}</time>;
}
