/* Calque des fonds de jeux au-dessus du fond Flow.
   L'ancienne image reste une frame sous la nouvelle pendant le fondu entre
   deux jeux ; sans nouveau fond (tuile permanente), elle disparaît dans la
   même frame que la sélection. Purement visuel : aucun élément interactif. */

import { useRef } from "react";

interface Ps4GameBackgroundProps {
  backgroundUrl: string | null;
  /** Menu système : voile bleu nuit renforcé au-dessus du fond. */
  systemFocused: boolean;
}

export function Ps4GameBackground({
  backgroundUrl,
  systemFocused,
}: Ps4GameBackgroundProps) {
  // Crossfade dérivé pendant le rendu : aucune frame de retard et aucune
  // minuterie. L'ancienne image ne sert de sous-couche qu'entre deux jeux.
  const lastBackgroundRef = useRef<string | null>(backgroundUrl);
  const underBackgroundRef = useRef<string | null>(null);
  if (lastBackgroundRef.current !== backgroundUrl) {
    underBackgroundRef.current =
      backgroundUrl && lastBackgroundRef.current
        ? lastBackgroundRef.current
        : null;
    lastBackgroundRef.current = backgroundUrl;
  }
  const underBackground = underBackgroundRef.current;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-[1]"
      aria-hidden="true"
    >
      {/* Ancienne image, sous-couche du fondu entre deux jeux uniquement. */}
      {underBackground ? (
        <div
          data-testid="ps4-under-background"
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url("${underBackground}")` }}
        />
      ) : null}

      {backgroundUrl ? (
        <div
          key={backgroundUrl}
          data-testid="ps4-game-background"
          className="ps4-game-bg absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url("${backgroundUrl}")` }}
        />
      ) : null}

      <div
        data-testid="ps4-background-shade"
        className={`absolute inset-0 transition-colors duration-500 ${
          systemFocused
            ? "bg-[#020b20]/75"
            : backgroundUrl
              ? "bg-[#020b20]/10"
              : "bg-transparent"
        }`}
      />
      <div className="ps4-shade-top absolute inset-0" />
      {backgroundUrl ? (
        <div className="ps4-shade-game absolute inset-0" />
      ) : null}
      <div className="ps4-vignette absolute inset-0" />
    </div>
  );
}
