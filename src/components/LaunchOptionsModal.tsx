/* Modale « Options de lancement et emplacement » : arguments de lancement,
   chemin de l'exécutable, copie et gestion de la musique de thème.
   Navigation complète à la manette et au clavier, comme le reste d'Orbis OS. */

import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  hasSystemModifier,
  isMenuKey,
  isTypingTarget,
  shouldIgnoreClick,
} from "../hooks/useGamepad";
import {
  playBack,
  playConfirm,
  playDialogYes,
  playError,
  playNav,
} from "../utils/ps4Audio";
import type { Game } from "../types";
import type { ThemeQueueState } from "../hooks/useThemeMusic";
import { isThemeCancellation, isThemeToolOutdated } from "../utils/themeErrors";
import { notify } from "./Ps4Notification";

export interface LaunchOptionsModalProps {
  game: Game;
  /** Appelé à la fermeture (Échap, Rond, Annuler, enregistrement réussi). */
  onClose: () => void;
  /** Applique la liste complète renvoyée par Rust quand un jeu change. */
  onGamesUpdated: (games: Game[]) => void;
  /** Met à jour la file de musiques de thème du parent. */
  onThemeState: (gameId: string, state: ThemeQueueState) => void;
  /** Vrai pendant une session de jeu ou une veille : recherche suspendue. */
  themePaused?: boolean;
}

// Un seul masquage des manettes à la fois : la modale lit la vraie API avant de
// masquer `navigator.getGamepads` aux hooks globaux. Au démontage, on attend le
// relâchement des boutons avant de rendre la main pour ne pas rejouer l'appui
// qui vient de valider ou de fermer la modale.
let nativeGamepads: (() => (Gamepad | null)[]) | null = null;
let restoreFrame = 0;

export function maskGamepads(): (() => (Gamepad | null)[]) | null {
  if (nativeGamepads) return nativeGamepads;
  const target = navigator as Navigator & {
    getGamepads?: () => (Gamepad | null)[];
  };
  if (typeof target.getGamepads !== "function") return null;
  nativeGamepads = target.getGamepads.bind(navigator);
  target.getGamepads = () => [];
  return nativeGamepads;
}

function unmaskGamepadsWhenReleased() {
  if (!nativeGamepads) return;
  cancelAnimationFrame(restoreFrame);
  const readPads = nativeGamepads;
  const startedAt = performance.now();
  const tick = () => {
    const stillPressed = (readPads() ?? []).some(
      (pad) => pad?.connected && pad.buttons.some((button) => button.pressed),
    );
    if (performance.now() - startedAt < 250 || stillPressed) {
      restoreFrame = requestAnimationFrame(tick);
      return;
    }
    delete (navigator as { getGamepads?: unknown }).getGamepads;
    nativeGamepads = null;
    restoreFrame = 0;
  };
  restoreFrame = requestAnimationFrame(tick);
}

export function LaunchOptionsModal({
  game,
  onClose,
  onGamesUpdated,
  onThemeState,
  themePaused = false,
}: LaunchOptionsModalProps) {
  const [currentGame, setCurrentGame] = useState(game);
  const [draft, setDraft] = useState(game.launch_options ?? "");
  const [cursor, setCursor] = useState(0);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Horodatage de la dernière copie : affiche « Copié ✓ » pendant 2 s.
  const [copiedAt, setCopiedAt] = useState<number | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const pathRef = useRef<HTMLInputElement | null>(null);
  const copyButtonRef = useRef<HTMLButtonElement | null>(null);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const regenButtonRef = useRef<HTMLButtonElement | null>(null);
  const deleteButtonRef = useRef<HTMLButtonElement | null>(null);

  const currentGameRef = useRef(currentGame);
  currentGameRef.current = currentGame;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const savingRef = useRef(false);
  const themeBusyRef = useRef(false);
  const readPadsRef = useRef<(() => (Gamepad | null)[]) | null>(null);

  // Actions appelées depuis les boucles clavier / manette via des refs.
  const closeRef = useRef<() => void>(() => {});
  const saveRef = useRef<() => void>(() => {});
  const moveCursorRef = useRef<(delta: number) => void>(() => {});
  const activateRef = useRef<() => void>(() => {});

  useEffect(() => {
    cancelAnimationFrame(restoreFrame);
    restoreFrame = 0;
    readPadsRef.current = maskGamepads();
    return () => unmaskGamepadsWhenReleased();
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  // Retour visuel du bouton de copie, remis à zéro après 2 secondes.
  useEffect(() => {
    if (copiedAt === null) return;
    const timer = window.setTimeout(() => setCopiedAt(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedAt]);

  // Manette : croix directionnelle / stick pour naviguer, Croix / Rond.
  useEffect(() => {
    let frame = 0;
    let lastNav = 0;
    let lastConfirm = false;
    let lastBack = false;

    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      let up = false;
      let down = false;
      let left = false;
      let right = false;
      let confirm = false;
      let back = false;

      for (const pad of readPadsRef.current?.() ?? []) {
        if (!pad?.connected) continue;
        up = up || Boolean(pad.buttons[12]?.pressed) || (pad.axes[1] ?? 0) < -0.5;
        down = down || Boolean(pad.buttons[13]?.pressed) || (pad.axes[1] ?? 0) > 0.5;
        left = left || Boolean(pad.buttons[14]?.pressed) || (pad.axes[0] ?? 0) < -0.5;
        right = right || Boolean(pad.buttons[15]?.pressed) || (pad.axes[0] ?? 0) > 0.5;
        confirm = confirm || Boolean(pad.buttons[0]?.pressed);
        back = back || Boolean(pad.buttons[1]?.pressed);
      }

      if ((up || down || left || right) && time - lastNav >= 180) {
        lastNav = time;
        moveCursorRef.current(up || left ? -1 : 1);
      }
      if (confirm && !lastConfirm) activateRef.current();
      if (back && !lastBack) closeRef.current();
      lastConfirm = confirm;
      lastBack = back;
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Clavier : flèches / ZQSD, Entrée, A, Échap / B, saisie libre dans les arguments.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasSystemModifier(event)) return;
      const id = event.key.toLowerCase();

      if (isTypingTarget(event.target)) {
        // Saisie des arguments : ZQSD / A / B / Y / X restent du texte.
        if (id === "escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          (document.activeElement as HTMLElement | null)?.blur?.();
          closeRef.current();
        } else if (id === "enter") {
          event.preventDefault();
          event.stopImmediatePropagation();
          saveRef.current();
        } else if (
          event.target === inputRef.current &&
          (id === "arrowup" || id === "arrowdown")
        ) {
          // Champ mono-ligne : Haut / Bas sortent de la saisie vers les
          // autres éléments du panneau (Gauche / Droite déplacent le curseur).
          event.preventDefault();
          event.stopImmediatePropagation();
          moveCursorRef.current(id === "arrowup" ? -1 : 1);
        }
        return;
      }

      if (event.key === "Enter") {
        // Bloque le lancement de jeu global et valide l'élément focalisé.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) activateRef.current();
        return;
      }
      if (!isMenuKey(id)) return;

      event.preventDefault();
      event.stopImmediatePropagation();

      // Une action ne part qu'une fois par pression (contrairement aux directions).
      const isDirection =
        id === "arrowup" ||
        id === "z" ||
        id === "arrowdown" ||
        id === "s" ||
        id === "arrowleft" ||
        id === "q" ||
        id === "arrowright" ||
        id === "d";
      if (event.repeat && !isDirection) return;

      if (id === "a") {
        activateRef.current();
        return;
      }
      if (id === "b" || id === "escape") {
        closeRef.current();
        return;
      }
      if (id === "arrowup" || id === "z" || id === "arrowleft" || id === "q") {
        moveCursorRef.current(-1);
        return;
      }
      if (
        id === "arrowdown" ||
        id === "s" ||
        id === "arrowright" ||
        id === "d"
      )
        moveCursorRef.current(1);
      // x, y, o : avalés, aucune action dans ce panneau.
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  /** Éléments navigables : arguments, Copier, Enregistrer, Annuler, Régénérer
   *  puis Supprimer (uniquement quand une piste validée existe). La case
   *  d'emplacement reste hors du parcours (tabIndex -1). */
  function optionTargets() {
    const targets: (HTMLButtonElement | HTMLInputElement | null)[] = [
      inputRef.current,
      copyButtonRef.current,
      saveButtonRef.current,
      cancelButtonRef.current,
      regenButtonRef.current,
    ];
    if (currentGameRef.current.themeAudioPath) {
      targets.push(deleteButtonRef.current);
    }
    return targets;
  }

  function focusOptionItem(index: number) {
    const targets = optionTargets();
    const bounded = Math.max(0, Math.min(index, targets.length - 1));
    setCursor(bounded);
    targets[bounded]?.focus();
  }

  function moveOptionsCursor(delta: number) {
    playNav();
    const count = optionTargets().length;
    focusOptionItem((cursorRef.current + delta + count) % count);
  }

  async function copyGamePath() {
    const gamePath = currentGameRef.current.exe_path;
    if (!gamePath) {
      playError();
      return;
    }

    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(gamePath);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      const field = pathRef.current;
      if (field) {
        field.focus();
        field.select();
        try {
          copied = document.execCommand("copy");
        } catch {
          copied = false;
        }
      }
    }

    if (!copied) {
      playError();
      return;
    }
    playDialogYes();
    setCopiedAt(performance.now());
  }

  function closeOptions() {
    if (savingRef.current) return;
    playBack();
    onClose();
  }

  async function saveOptions() {
    if (savingRef.current) return;
    const target = currentGameRef.current;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const list = await invoke<Game[]>("update_launch_options", {
        id: target.id,
        launchOptions: draftRef.current,
      });
      onGamesUpdated(list);
      playConfirm();
      onClose();
    } catch (cause) {
      playError();
      setError(String(cause));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function applyList(list: Game[], gameId: string) {
    onGamesUpdated(list);
    const updated = list.find((entry) => entry.id === gameId);
    if (updated) setCurrentGame(updated);
  }

  async function regenerateTheme() {
    if (themeBusyRef.current) return;
    const target = currentGameRef.current;
    if (themePaused) {
      setError("Recherche suspendue pendant une session de jeu.");
      return;
    }
    themeBusyRef.current = true;
    setRegenerating(true);
    setError(null);
    onThemeState(target.id, "search-start");
    try {
      // La piste existante disparaît avant la recherche : si aucun candidat ne
      // passe le seuil, aucune musique douteuse ne reste associée au jeu.
      const cleared = await invoke<Game[]>("clear_game_theme", {
        gameId: target.id,
      });
      applyList(cleared, target.id);
      const path = await invoke<string>("fetch_game_theme_auto", {
        gameId: target.id,
        gameTitle: target.title,
      });
      const list = await invoke<Game[]>("set_game_theme_audio", {
        gameId: target.id,
        themeAudioPath: path,
      });
      applyList(list, target.id);
      onThemeState(target.id, "search-validated");
      playConfirm();
    } catch (cause) {
      onThemeState(target.id, "blocked");
      playError();
      console.warn(`[thème] régénération de « ${target.title} »:`, cause);
      setError(
        isThemeCancellation(cause)
          ? "Recherche interrompue — réessayez hors session de jeu."
          : isThemeToolOutdated(cause)
            ? "yt-dlp ne lit plus YouTube — mettez PulsePS4 à jour."
            : "Aucune bande-son validée — thème PS4 par défaut.",
      );
      if (isThemeToolOutdated(cause)) {
        notify({
          icon: "info",
          title: "Musiques de thème indisponibles",
          subtitle: "Mettez PulsePS4 à jour (yt-dlp périmé)",
        });
      }
    } finally {
      themeBusyRef.current = false;
      setRegenerating(false);
    }
  }

  /** Supprime la piste validée et empêche la file de la retélécharger aussitôt. */
  async function deleteTheme() {
    if (themeBusyRef.current) return;
    const target = currentGameRef.current;
    themeBusyRef.current = true;
    setDeleting(true);
    setError(null);
    onThemeState(target.id, "delete-start");
    try {
      const list = await invoke<Game[]>("clear_game_theme", {
        gameId: target.id,
      });
      applyList(list, target.id);
      onThemeState(target.id, "blocked");
      playConfirm();
      // Le bouton Supprimer disparaît : le focus revient sur Régénérer.
      focusOptionItem(4);
    } catch (cause) {
      playError();
      setError(String(cause));
    } finally {
      themeBusyRef.current = false;
      setDeleting(false);
    }
  }

  function activateOptionItem() {
    const index = cursorRef.current;
    // Aucun élément du parcours actif (focus dans la case d'emplacement).
    if (index < 0) return;
    if (index === 0) {
      playConfirm();
      inputRef.current?.focus();
      return;
    }
    if (index === 1) {
      void copyGamePath();
      return;
    }
    if (index === 2) {
      void saveOptions();
      return;
    }
    if (index === 4) {
      void regenerateTheme();
      return;
    }
    if (index === 5) {
      void deleteTheme();
      return;
    }
    closeOptions();
  }

  closeRef.current = closeOptions;
  saveRef.current = () => void saveOptions();
  moveCursorRef.current = moveOptionsCursor;
  activateRef.current = activateOptionItem;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 px-[calc(24*var(--u))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="launch-options-title"
      onClick={(event) => {
        if (shouldIgnoreClick(event)) return;
        if (event.target === event.currentTarget) closeOptions();
      }}
    >
      <div className="w-full max-w-[calc(920*var(--u))] border-[calc(2*var(--u))] border-white/35 bg-gradient-to-b from-[#003078]/95 to-[#001233]/95 px-[calc(46*var(--u))] py-[calc(38*var(--u))] shadow-[0_0_calc(60*var(--u))_rgba(0,0,0,0.55)]">
        <p className="text-[calc(18*var(--u))] uppercase tracking-[0.35em] text-white/55">
          Jeu
        </p>
        <h2
          id="launch-options-title"
          className="mt-[calc(8*var(--u))] text-[calc(44*var(--u))] font-light leading-none tracking-wide"
        >
          Options de lancement et emplacement
        </h2>
        <p className="mt-[calc(10*var(--u))] truncate text-[calc(22*var(--u))] text-white/60">
          {currentGame.title}
        </p>
        <p className="mt-[calc(6*var(--u))] text-[calc(20*var(--u))] text-white/50">
          {currentGame.themeAudioPath
            ? "Bande-son : piste officielle validée"
            : "Aucune bande-son validée — thème PS4 par défaut"}
        </p>

        <div
          className="mt-[calc(26*var(--u))] h-[calc(2*var(--u))] bg-white/35"
          aria-hidden="true"
        />

        <label className="mt-[calc(24*var(--u))] block">
          <span className="text-[calc(20*var(--u))] uppercase tracking-[0.22em] text-white/55">
            Arguments passés à l'exécutable
          </span>
          <input
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onFocus={() => setCursor(0)}
            placeholder="Ex : -dx11 -novid -windowed"
            spellCheck={false}
            autoComplete="off"
            className={`mt-[calc(12*var(--u))] w-full border-[calc(3*var(--u))] bg-black/35 px-[calc(22*var(--u))] py-[calc(14*var(--u))] text-[calc(30*var(--u))] font-light tracking-wide outline-none transition placeholder:text-white/35 ${
              cursor === 0
                ? "border-white shadow-[0_0_calc(28*var(--u))_rgba(255,255,255,0.55)]"
                : "border-white/45"
            }`}
          />
        </label>

        <p className="mt-[calc(14*var(--u))] text-[calc(20*var(--u))] text-white/50">
          Séparez les arguments par des espaces. Utilisez des guillemets
          pour les valeurs qui en contiennent.
        </p>

        <div className="mt-[calc(24*var(--u))]">
          <span className="text-[calc(20*var(--u))] uppercase tracking-[0.22em] text-white/55">
            Emplacement du fichier
          </span>
          {/* Lecture seule : le champ est un input, donc les raccourcis
              ZQSD / A / B / Y / X de Ps4Home sont ignorés pendant la
              sélection (Ctrl+C / Cmd+C passent tels quels). */}
          <div className="mt-[calc(12*var(--u))] flex items-stretch gap-[calc(12*var(--u))]">
            <input
              ref={pathRef}
              type="text"
              readOnly
              tabIndex={-1}
              value={currentGame.exe_path}
              aria-label="Emplacement du fichier"
              spellCheck={false}
              autoComplete="off"
              onFocus={(event) => {
                // Le focus souris dans la case n'active aucun élément du
                // parcours : on retire l'encadré blanc des boutons.
                setCursor(-1);
                event.currentTarget.select();
              }}
              onClick={(event) => {
                if (shouldIgnoreClick(event)) return;
                event.currentTarget.select();
              }}
              onKeyDown={(event) => {
                // Champ en lecture seule : les flèches et ZQSD relancent
                // aussitôt la navigation au lieu d'y rester bloquées.
                const id = event.key.toLowerCase();
                const toArgs =
                  id === "arrowup" ||
                  id === "z" ||
                  id === "arrowleft" ||
                  id === "q";
                const toCopy =
                  id === "arrowdown" ||
                  id === "s" ||
                  id === "arrowright" ||
                  id === "d";
                if (!toArgs && !toCopy) return;
                event.preventDefault();
                event.stopPropagation();
                playNav();
                focusOptionItem(toArgs ? 0 : 1);
              }}
              className="min-w-0 flex-1 cursor-text select-all overflow-x-auto whitespace-nowrap border border-white/25 bg-black/35 px-[calc(18*var(--u))] py-[calc(12*var(--u))] text-[calc(20*var(--u))] text-white/90 outline-none transition [scrollbar-width:thin] focus:border-white"
            />
            <button
              ref={copyButtonRef}
              type="button"
              onClick={(event) => {
                if (shouldIgnoreClick(event)) return;
                void copyGamePath();
              }}
              onFocus={() => setCursor(1)}
              disabled={!currentGame.exe_path}
              className={`min-w-[calc(150*var(--u))] shrink-0 border-[calc(3*var(--u))] px-[calc(20*var(--u))] py-[calc(10*var(--u))] text-[calc(24*var(--u))] outline-none transition disabled:opacity-40 ${
                cursor === 1
                  ? "border-white bg-[#00439c]/70 shadow-[0_0_calc(26*var(--u))_rgba(255,255,255,0.5)]"
                  : "border-transparent bg-white/10 hover:border-white hover:bg-[#00439c]/60"
              }`}
            >
              {copiedAt !== null ? "Copié ✓" : "Copier"}
            </button>
          </div>
        </div>

        <div className="mt-[calc(14*var(--u))] min-h-[calc(26*var(--u))] text-[calc(20*var(--u))] text-red-200">
          {error}
        </div>

        <div className="mt-[calc(16*var(--u))] flex flex-wrap items-center gap-[calc(18*var(--u))]">
          <button
            ref={saveButtonRef}
            type="button"
            onClick={(event) => {
              if (shouldIgnoreClick(event)) return;
              void saveOptions();
            }}
            onFocus={() => setCursor(2)}
            disabled={saving}
            className={`flex items-center gap-[calc(12*var(--u))] border-[calc(3*var(--u))] px-[calc(28*var(--u))] py-[calc(12*var(--u))] text-[calc(26*var(--u))] outline-none transition disabled:opacity-50 ${
              cursor === 2
                ? "border-white bg-[#00439c]/70 shadow-[0_0_calc(26*var(--u))_rgba(255,255,255,0.5)]"
                : "border-transparent bg-white/10 hover:border-white hover:bg-[#00439c]/60"
            }`}
          >
            <img
              src="/buttons/PS4_Cross.png"
              alt=""
              className="h-[calc(30*var(--u))] w-[calc(30*var(--u))] shrink-0 object-contain"
            />
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>

          <button
            ref={cancelButtonRef}
            type="button"
            onClick={(event) => {
              if (shouldIgnoreClick(event)) return;
              closeOptions();
            }}
            onFocus={() => setCursor(3)}
            className={`flex items-center gap-[calc(12*var(--u))] border-[calc(3*var(--u))] px-[calc(28*var(--u))] py-[calc(12*var(--u))] text-[calc(26*var(--u))] outline-none transition ${
              cursor === 3
                ? "border-white bg-[#00439c]/70 shadow-[0_0_calc(26*var(--u))_rgba(255,255,255,0.5)]"
                : "border-transparent bg-white/10 hover:border-white hover:bg-[#00439c]/60"
            }`}
          >
            <img
              src="/buttons/PS4_Circle.png"
              alt=""
              className="h-[calc(30*var(--u))] w-[calc(30*var(--u))] shrink-0 object-contain"
            />
            Annuler
          </button>

          <button
            ref={regenButtonRef}
            type="button"
            onClick={(event) => {
              if (shouldIgnoreClick(event)) return;
              void regenerateTheme();
            }}
            onFocus={() => setCursor(4)}
            disabled={saving || regenerating || deleting}
            className={`ml-auto flex items-center border-[calc(3*var(--u))] px-[calc(22*var(--u))] py-[calc(10*var(--u))] text-[calc(22*var(--u))] outline-none transition disabled:opacity-40 ${
              cursor === 4
                ? "border-white bg-[#00439c]/70 shadow-[0_0_calc(26*var(--u))_rgba(255,255,255,0.5)]"
                : "border-transparent bg-white/10 hover:border-white hover:bg-[#00439c]/60"
            }`}
          >
            {regenerating
              ? "Recherche de la musique…"
              : "Régénérer la musique"}
          </button>

          {currentGame.themeAudioPath ? (
            <button
              ref={deleteButtonRef}
              type="button"
              onClick={(event) => {
                if (shouldIgnoreClick(event)) return;
                void deleteTheme();
              }}
              onFocus={() => setCursor(5)}
              disabled={saving || regenerating || deleting}
              className={`flex items-center border-[calc(3*var(--u))] px-[calc(22*var(--u))] py-[calc(10*var(--u))] text-[calc(22*var(--u))] outline-none transition disabled:opacity-40 ${
                cursor === 5
                  ? "border-white bg-red-900/60 shadow-[0_0_calc(26*var(--u))_rgba(255,255,255,0.4)]"
                  : "border-transparent bg-white/10 text-white/70 hover:border-white hover:bg-red-900/40 hover:text-white"
              }`}
            >
              {deleting ? "Suppression…" : "Supprimer la musique"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
