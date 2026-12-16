/* Notification de trophée Orbis : carte noire collée au bord gauche,
   glissement depuis la gauche en 0,4 s (opaque), maintien, puis sortie en
   0,4 s avec fondu. Métriques RCO (u = 1 px en 1920 × 1080) : boîte 563 × 125
   à y = 110, icône 64 à x = 102, texte à x = 189, bouton PS 48 centré en x = 478. */

const SST_STYLE = { fontFamily: "'SST', sans-serif" } as const;

// Grades PS4 : mêmes visuels que l'écran Trophées pour la notification.
const TROPHY_GRADES: Record<string, { icon: string }> = {
  bronze: { icon: "/trophies/bronze.png" },
  argent: { icon: "/trophies/silver.png" },
  or: { icon: "/trophies/gold.png" },
  platinum: { icon: "/trophies/platinum.png" },
  platine: { icon: "/trophies/platinum.png" },
};

export interface TrophyToast {
  id: string;
  name: string;
  rank: string;
  icon: string;
}

/** Libellé lisible d'un grade de trophée pour l'historique des notifications. */
export function trophyGradeLabel(rank: string): string {
  switch (rank.toLowerCase()) {
    case "bronze":
      return "Bronze";
    case "argent":
    case "silver":
      return "Argent";
    case "or":
    case "gold":
      return "Or";
    case "platinum":
    case "platine":
      return "Platine";
    default:
      return rank;
  }
}

interface Ps4TrophyToastProps {
  toast: TrophyToast | null;
  visible: boolean;
  leaving: boolean;
}

export function Ps4TrophyToast({
  toast,
  visible,
  leaving,
}: Ps4TrophyToastProps) {
  if (!toast) return null;
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed left-0 top-[calc(110*var(--u))] z-[85] h-[calc(125*var(--u))] w-[calc(563*var(--u))] transition-[transform,opacity] duration-[400ms] motion-reduce:transition-none ${
        visible
          ? "translate-x-0 opacity-100 ease-[cubic-bezier(0.215,0.61,0.355,1)]"
          : `-translate-x-full ease-[cubic-bezier(0.55,0.085,0.68,0.53)] ${
              leaving ? "opacity-0" : "opacity-100"
            }`
      }`}
      style={SST_STYLE}
    >
      <div className="relative h-[calc(107*var(--u))] w-full overflow-hidden rounded-r-[calc(16*var(--u))] border-t border-r border-white/10 bg-[#050506] shadow-[calc(10*var(--u))_calc(18*var(--u))_calc(30*var(--u))_rgba(0,0,0,0.6)]">
        <div className="absolute left-[calc(102*var(--u))] top-[calc(21.5*var(--u))] h-[calc(64*var(--u))] w-[calc(64*var(--u))] overflow-hidden border-[calc(2*var(--u))] border-white bg-[#141418]">
          <img
            src={
              toast.icon ||
              (TROPHY_GRADES[toast.rank] ?? TROPHY_GRADES.bronze)
                .icon
            }
            alt=""
            className={`h-full w-full ${
              toast.icon
                ? "object-cover"
                : "object-contain p-[calc(4*var(--u))]"
            }`}
          />
        </div>
        <p className="absolute left-[calc(189*var(--u))] top-[calc(22*var(--u))] w-[calc(266*var(--u))] truncate text-[calc(32*var(--u))] font-medium leading-none text-white">
          Trophée obtenu !
        </p>
        <img
          src={
            (TROPHY_GRADES[toast.rank] ?? TROPHY_GRADES.bronze).icon
          }
          alt=""
          className="absolute left-[calc(189*var(--u))] top-[calc(58*var(--u))] h-[calc(24*var(--u))] w-[calc(24*var(--u))] object-contain"
        />
        <p className="absolute left-[calc(221*var(--u))] top-[calc(61*var(--u))] w-[calc(224*var(--u))] truncate text-[calc(24*var(--u))] leading-none text-[#d7dce6]">
          {toast.name}
        </p>
        <span className="pointer-events-none absolute left-[calc(442*var(--u))] top-[calc(17.5*var(--u))] h-[calc(72*var(--u))] w-[calc(72*var(--u))] rounded-full bg-[#0096ff]/55 [animation:ps4-trophy-ps-flash_700ms_ease-out_150ms_both] motion-reduce:hidden" />
        <div className="absolute left-[calc(454*var(--u))] top-[calc(29.5*var(--u))] flex h-[calc(48*var(--u))] w-[calc(48*var(--u))] items-center justify-center rounded-full bg-[radial-gradient(circle_at_38%_28%,#55565c_0%,#2b2b30_48%,#141416_100%)] shadow-[0_calc(2*var(--u))_calc(4*var(--u))_rgba(0,0,0,0.5)]">
          <svg
            viewBox="0 0 200 154.82"
            aria-hidden="true"
            className="h-[calc(23*var(--u))] w-[calc(30*var(--u))]"
            fill="#ffffff"
          >
            <path
              fillRule="evenodd"
              d="m 197.23914,117.96194 c -3.8677,4.8796 -13.34356,8.36053 -13.34356,8.36053 0,0 -70.49109,25.31994 -70.49109,25.31994 0,0 0,-18.67289 0,-18.67289 0,0 51.87665,-18.48401 51.87665,-18.48401 5.887,-2.10924 6.79096,-5.09097 2.00581,-6.65604 -4.77616,-1.56957 -13.42451,-1.11983 -19.31601,0.99841 0,0 -34.56645,12.17426 -34.56645,12.17426 0,0 0,-19.37898 0,-19.37898 0,0 1.99232,-0.6746 1.99232,-0.6746 0,0 9.98856,-3.534896 24.03371,-5.09097 14.04515,-1.547081 31.24291,0.211374 44.74389,5.32933 15.21445,4.80764 16.92793,11.89543 13.06473,16.77502 z M 120.11451,86.165853 c 0,0 0,-47.752601 0,-47.752601 0,-5.608163 -1.03439,-10.771093 -6.29626,-12.232725 -4.0296,-1.290734 -6.53012,2.45104 -6.53012,8.054706 0,0 0,119.583887 0,119.583887 0,0 -32.250314,-10.23591 -32.250314,-10.23591 0,0 0,-142.58321 0,-142.58321 13.712343,2.54549 33.689454,8.56291 44.429074,12.18326 27.31226,9.376917 36.57225,21.047482 36.57225,47.343343 0,25.630256 -15.82159,35.344478 -35.92463,25.63925 z M 15.862004,131.01768 C 0.24279269,126.6193 -2.3566614,117.45375 4.7626047,112.17389 c 6.5795883,-4.8751 17.7689333,-8.54492 17.7689333,-8.54492 0,0 46.241498,-16.442224 46.241498,-16.442224 0,0 0,18.744854 0,18.744854 0,0 -33.275709,11.90892 -33.275709,11.90892 -5.878004,2.10924 -6.781967,5.09547 -2.005807,6.66054 4.780657,1.56506 13.433512,1.11983 19.320511,-0.99391 0,0 15.961005,-5.79256 15.961005,-5.79256 0,0 0,16.77053 0,16.77053 -1.011893,0.17989 -2.140724,0.35978 -3.184104,0.53518 -15.965505,2.60845 -32.969893,1.5201 -49.726928,-4.00262 z"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}
