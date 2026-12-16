/* Bandeau « Mise à jour du logiciel système » d'Orbis OS, en haut à gauche.
   L'installation démarre seule dans Ps4Home ; le clic ne sert qu'à réessayer. */

import { shouldIgnoreClick } from "../hooks/useGamepad";

const SST_STYLE = { fontFamily: "'SST', sans-serif" } as const;

interface Ps4UpdateBannerProps {
  installing: boolean;
  error: string | null;
  onRetry: () => void;
}

export function Ps4UpdateBanner({
  installing,
  error,
  onRetry,
}: Ps4UpdateBannerProps) {
  return (
    <div
      className="absolute left-0 top-[calc(32*var(--u))] z-[55] w-[calc(336*var(--u))]"
      style={SST_STYLE}
    >
      <button
        type="button"
        onClick={(event) => {
          if (shouldIgnoreClick(event)) return;
          onRetry();
        }}
        disabled={installing}
        title={
          error ??
          "Mise à jour du logiciel système — installation automatique"
        }
        className="pointer-events-auto relative flex w-full items-center gap-[calc(12*var(--u))] rounded-r-[calc(12*var(--u))] bg-[#101828]/90 py-[calc(12*var(--u))] pl-[calc(20*var(--u))] pr-[calc(24*var(--u))] text-left shadow-[0_calc(18*var(--u))_calc(40*var(--u))_rgba(0,0,0,0.55)] backdrop-blur-md transition hover:bg-[#1b2b4b]/90 disabled:cursor-default"
      >
        <span
          aria-hidden="true"
          className="absolute left-0 top-1/2 h-[calc(44*var(--u))] w-[calc(3*var(--u))] -translate-y-1/2 rounded-r-full bg-white"
        />
        <span className="flex h-[calc(40*var(--u))] w-[calc(40*var(--u))] shrink-0 items-center justify-center rounded-full bg-white/10 text-white">
          <svg
            viewBox="0 0 24 24"
            className="h-[calc(20*var(--u))] w-[calc(20*var(--u))]"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M12 4.2v8.6m0 0 3.4-3.4M12 12.8 8.6 9.4"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M4.8 15.2v2.4a2 2 0 0 0 2 2h10.4a2 2 0 0 0 2-2v-2.4"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[max(12px,calc(14*var(--u)))] font-bold leading-tight text-white">
            Mise à jour du logiciel système disponible
          </span>
          <span className="mt-[calc(2*var(--u))] block truncate text-[max(11px,calc(12*var(--u)))] font-normal text-white/65">
            {error
              ? "Échec de l'installation — cliquez pour réessayer"
              : installing
                ? "Installation en cours…"
                : "Téléchargement automatique…"}
          </span>
        </span>
      </button>
    </div>
  );
}
