/* Tiroir d'informations d'un jeu : temps de jeu, trophées, options de
   lancement, jaquettes, épinglage et suppression. La logique de focus, de
   clavier et de suppression vit dans useInfoDrawerFocus ; le rendu et les
   styles restent ici. Les types publics du tiroir restent exportés par ce
   module. */

import { shouldIgnoreClick } from "../hooks/useGamepad";
import {
  useInfoDrawerFocus,
  type DrawerDirection,
  type InfoDrawerHandle,
} from "../hooks/useInfoDrawerFocus";
import type { Game } from "../types";
import type { TrophyReport } from "./TrophyModal";
import { TROPHY_COUNTS } from "./trophyHelpers";
import { formatPlaytime } from "../utils/formatPlaytime";

export type { DrawerDirection, InfoDrawerHandle };

// Curseur PS4 : liseré blanc lumineux sur l'élément actif du tiroir. Les
// préfixes « ! » priment sur les bordures/fonds définis dans index.css.
const DRAWER_FOCUS_STYLE =
  "!border-[calc(3*var(--u))] !border-white !bg-white/10 shadow-[0_0_22px_rgba(255,255,255,0.55)]";

export interface InfoDrawerProps {
  /** Le tiroir est déployé (niveau « info » de l'accueil). */
  open: boolean;
  /** Une modale ou le splash bloque les entrées : le clavier du tiroir se tait. */
  inputBlocked: boolean;
  game: Game | null;
  report: TrophyReport | null;
  canOpenTrophies: boolean;
  busy: boolean;
  refreshingArtwork: boolean;
  /** Tuile permanente (Store, Bibliothèque) : seule l'ouverture est permise. */
  permanent: boolean;
  /** Confirmation de suppression en cours pour ce jeu. */
  confirming: boolean;
  /** Suppression en attente dans l'application (clavier : Rond annule). */
  deletePending: boolean;
  controlRef?: { current: InfoDrawerHandle | null };
  onClose: () => void;
  onLaunch: () => void;
  onOpenTrophies: () => void;
  onOpenOptions: () => void;
  onRefreshArtwork: () => void;
  onTogglePin: () => void;
  onRequestDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}

export function InfoDrawer({
  open,
  inputBlocked,
  game,
  report,
  canOpenTrophies,
  busy,
  refreshingArtwork,
  permanent,
  confirming,
  deletePending,
  controlRef,
  onClose,
  onLaunch,
  onOpenTrophies,
  onOpenOptions,
  onRefreshArtwork,
  onTogglePin,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: InfoDrawerProps) {
  const {
    focus,
    scrollRef,
    focusFromPointer,
    requestDelete,
    confirmDelete,
    cancelDelete,
  } = useInfoDrawerFocus({
    open,
    inputBlocked,
    gameId: game?.id,
    permanent,
    busy,
    refreshingArtwork,
    deletePending,
    controlRef,
    onClose,
    onLaunch,
    onOpenTrophies,
    onOpenOptions,
    onRefreshArtwork,
    onTogglePin,
    onRequestDelete,
    onConfirmDelete,
    onCancelDelete,
  });
  const launchArgs = (game?.launch_options ?? "").trim();

  return (
    <div
      className="ps4-info"
      data-open={open ? "true" : "false"}
      aria-hidden={!open}
      inert={open ? undefined : true}
    >
      <div className="ps4-info-shade" aria-hidden="true" />

      {game ? (
        <div ref={scrollRef} className="ps4-info-scroll">
          <div className="ps4-info-head">
            <div className="min-w-0">
              <p className="ps4-info-eyebrow">Jeu</p>
              <h2 className="ps4-info-title">{game.title}</h2>
            </div>
            <button
              type="button"
              onClick={(event) => {
                if (shouldIgnoreClick(event)) return;
                onClose();
              }}
              className="ps4-back"
            >
              <img
                src="/buttons/PS4_Circle.png"
                alt=""
                className="h-[calc(28*var(--u))] w-[calc(28*var(--u))] shrink-0 object-contain"
              />
              Retour
            </button>
          </div>

          <div className="ps4-info-sep" aria-hidden="true" />

          <div className="ps4-info-body">
            <div className="ps4-info-cover-col">
              <div className="ps4-info-cover">
                {game.cover_url ? (
                  <img
                    src={game.cover_url}
                    alt=""
                    draggable={false}
                    className="h-full w-full object-cover object-top"
                    style={{ objectPosition: "top" }}
                  />
                ) : (
                  <span
                    className="ps4-info-cover-fallback"
                    aria-hidden="true"
                  >
                    {game.title.slice(0, 1).toUpperCase()}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={(event) => {
                  if (shouldIgnoreClick(event)) return;
                  onLaunch();
                }}
                onPointerMove={() => focusFromPointer("start")}
                disabled={busy}
                className={`ps4-info-start ${
                  focus === "start" ? DRAWER_FOCUS_STYLE : ""
                }`}
              >
                {busy ? "Lancement…" : "Démarrer"}
              </button>
            </div>

            <div className="ps4-info-details">
              <div className="ps4-playtime">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  className="ps4-playtime-icon"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path
                    d="M12 7v5l3 2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>
                  Temps de jeu : {formatPlaytime(game.playtime_seconds)}
                </span>
              </div>

              <button
                type="button"
                onClick={(event) => {
                  if (shouldIgnoreClick(event)) return;
                  onOpenTrophies();
                }}
                onPointerMove={() => focusFromPointer("trophies")}
                disabled={!canOpenTrophies}
                className={`ps4-trophy-panel ${
                  focus === "trophies" ? DRAWER_FOCUS_STYLE : ""
                }`}
              >
                <div className="ps4-trophy-head">
                  <div className="ps4-trophy-label">
                    <img
                      src="/trophies/hide.png"
                      alt=""
                      className="ps4-trophy-icon brightness-0 invert opacity-90"
                    />
                    <span>Trophées</span>
                  </div>
                  <span className="ps4-trophy-progress-value">
                    {report
                      ? `${report.progress.toFixed(1)} %`
                      : canOpenTrophies
                        ? "…"
                        : "—"}
                  </span>
                </div>

                <div className="ps4-progress">
                  <div
                    className="ps4-progress-fill"
                    style={{ width: `${report?.progress ?? 0}%` }}
                  />
                </div>

                <div className="ps4-trophy-counts">
                  {TROPHY_COUNTS.map((item) => (
                    <div key={item.key} className="ps4-trophy-count">
                      <img src={item.icon} alt="" />
                      <strong>{report?.counts[item.key] ?? 0}</strong>
                      <span>{item.label}</span>
                    </div>
                  ))}
                </div>

                <p className="ps4-trophy-note">
                  {canOpenTrophies
                    ? "Ouvrir la liste des trophées"
                    : "Actualisez les jaquettes pour détecter l'AppID Steam"}
                </p>
              </button>

              <button
                type="button"
                onClick={(event) => {
                  if (shouldIgnoreClick(event)) return;
                  onOpenOptions();
                }}
                onPointerMove={() => focusFromPointer("launch_options")}
                disabled={busy}
                className={`mt-[calc(20*var(--u))] flex w-full flex-col gap-[calc(8*var(--u))] border-[calc(2*var(--u))] border-white/30 bg-black/25 px-[calc(28*var(--u))] py-[calc(20*var(--u))] text-left transition hover:border-white/85 hover:bg-white/10 disabled:opacity-50 ${
                  focus === "launch_options" ? DRAWER_FOCUS_STYLE : ""
                }`}
              >
                <span className="flex w-full min-w-0 items-center justify-between gap-[calc(24*var(--u))]">
                  <span className="flex min-w-0 flex-1 items-center gap-[calc(14*var(--u))] pr-[calc(8*var(--u))] text-[calc(28*var(--u))]">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.5}
                      strokeLinecap="round"
                      className="h-[calc(34*var(--u))] w-[calc(34*var(--u))] shrink-0 text-white/85"
                      aria-hidden="true"
                    >
                      <path d="M4 7h8M18 7h2M4 12h3M13 12h7M4 17h8M18 17h2" />
                      <circle cx="15" cy="7" r="3" />
                      <circle cx="10" cy="12" r="3" />
                      <circle cx="15" cy="17" r="3" />
                    </svg>
                    <span className="min-w-0 truncate">
                      Options de lancement et emplacement
                    </span>
                  </span>
                  <span className="shrink-0 text-[calc(22*var(--u))] text-white/55">
                    Configurer
                  </span>
                </span>
                <span
                  className={`truncate pl-[calc(48*var(--u))] text-[calc(22*var(--u))] ${
                    launchArgs ? "text-white/75" : "text-white/45"
                  }`}
                >
                  {launchArgs || "Aucun argument personnalisé"}
                </span>
              </button>

              <div className="ps4-info-actions">
                <button
                  type="button"
                  onClick={(event) => {
                    if (shouldIgnoreClick(event)) return;
                    onRefreshArtwork();
                  }}
                  onPointerMove={() => focusFromPointer("refresh_art")}
                  disabled={refreshingArtwork || busy}
                  className={`ps4-info-action ${
                    focus === "refresh_art" ? DRAWER_FOCUS_STYLE : ""
                  }`}
                >
                  {refreshingArtwork
                    ? "Actualisation…"
                    : "Actualiser les jaquettes"}
                </button>

                <button
                  type="button"
                  onClick={(event) => {
                    if (shouldIgnoreClick(event)) return;
                    onTogglePin();
                  }}
                  onPointerMove={() => focusFromPointer("pin_game")}
                  disabled={busy}
                  className={`ps4-info-action ${
                    focus === "pin_game" ? DRAWER_FOCUS_STYLE : ""
                  }`}
                >
                  {game.pinned
                    ? "Désépingler du ruban"
                    : "Épingler en tête du ruban"}
                </button>

                {confirming ? (
                  <div className="ps4-delete-confirm">
                    <span>Supprimer ?</span>
                    <button
                      type="button"
                      onClick={(event) => {
                        if (shouldIgnoreClick(event)) return;
                        confirmDelete();
                      }}
                      disabled={busy}
                      className="ps4-info-action is-danger"
                    >
                      Oui
                    </button>
                    <button
                      type="button"
                      onClick={(event) => {
                        if (shouldIgnoreClick(event)) return;
                        cancelDelete();
                      }}
                      className="ps4-info-action"
                    >
                      Non
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={(event) => {
                      if (shouldIgnoreClick(event)) return;
                      requestDelete();
                    }}
                    onPointerMove={() => focusFromPointer("remove_game")}
                    disabled={busy}
                    className={`ps4-info-action is-danger ${
                      focus === "remove_game" ? DRAWER_FOCUS_STYLE : ""
                    }`}
                  >
                    Supprimer du launcher
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
