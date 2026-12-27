/* Diagnostic manette en direct (touche F8) : montre ce que Windows expose à
   PulsePS4, l'état du lecteur HID natif et ce que l'interface reçoit.
   Ouvert uniquement à la demande : aucune boucle ne tourne quand il est fermé.
   Clavier : F8 / Échap ferment, Tab change de bouton, Entrée valide.
   Manette : croix directionnelle pour changer de bouton, Croix valide,
   Rond ferme. */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { isGamepadSuspended, setGlobalGamepadLock } from "../hooks/useGamepad";
import {
  getNativeGamepadDiagnostics,
  readAllGamepads,
  type NativeBridgeDiagnostics,
} from "../utils/nativeGamepad";
import { APP_VERSION } from "../utils/releaseNotes";

interface Ds4InterfaceInfo {
  path: string;
  vid: number | null;
  pid: number | null;
  product: string;
  usage_page: number | null;
  usage: number | null;
  input_report_len: number | null;
  output_report_len: number | null;
  feature_report_len: number | null;
  bluetooth: boolean;
  status: string;
}

interface BlockerProgram {
  name: string;
  pid: number;
  label: string;
  hint: string;
  priority: number;
}

interface HidHideInfo {
  loaded: boolean;
  readable: boolean;
  busy: boolean;
  active: boolean;
  inverse: boolean;
  self_whitelisted: boolean;
  invalid_entries: number;
  whitelisted_apps: string[];
  hidden_devices: number;
  hides_ds4: boolean;
  exe_path: string;
  blocking: boolean;
}

interface Ds4WindowsInfo {
  supported: boolean;
  installed: boolean;
  path: string;
  custom_path: boolean;
  running: boolean;
  owned: boolean;
  enabled: boolean;
  error: string;
}

interface Ds4Diagnostic {
  supported: boolean;
  active: boolean;
  running: boolean;
  phase: string;
  error: string;
  hid_interfaces: number;
  scanning: boolean;
  candidates: Ds4InterfaceInfo[];
  device_id: string;
  device_path: string;
  device_bluetooth: boolean;
  input_report_len: number;
  calibration_report: number;
  calibration_ok: boolean;
  calibration_attempts: number;
  calibration_error: number;
  reports_total: number;
  reports_parsed: number;
  reports_ignored: number;
  last_report_len: number;
  last_report_id: number;
  last_report_hex: string;
  last_report_ok: boolean;
  last_report_buttons: number[];
  last_report_axes: number[];
  last_report_age_ms: number | null;
  emitted_states: number;
  battery: number | null;
  suspects: BlockerProgram[];
  hidhide: HidHideInfo | null;
}

const BUTTON_NAMES = [
  "Croix",
  "Rond",
  "Carré",
  "Triangle",
  "L1",
  "R1",
  "L2",
  "R2",
  "Share",
  "Options",
  "L3",
  "R3",
  "Haut",
  "Bas",
  "Gauche",
  "Droite",
  "PS",
  "Pavé tactile",
];

// Seuls les boutons d'action du panneau portent cet attribut : Tab et la
// croix directionnelle passent de l'un à l'autre, Croix/Entrée valident.
const ACTION_ATTRIBUTE = "data-diag-action";

function actionElements(): HTMLButtonElement[] {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>(`[${ACTION_ATTRIBUTE}]`),
  );
}

function focusAction(index: number): void {
  const buttons = actionElements();
  if (buttons.length === 0) return;
  const next = ((index % buttons.length) + buttons.length) % buttons.length;
  // Sans preventScroll : un bouton placé plus bas dans la zone défilante
  // (bouton HidHide) revient à l'écran quand Tab ou la croix l'atteint.
  buttons[next]?.focus();
}

function hex(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined) return "—";
  return `0x${value.toString(16).padStart(digits, "0")}`;
}

function yesNo(value: boolean): string {
  return value ? "oui" : "non";
}

function triState(value: boolean | null): string {
  if (value === null) return "—";
  return value ? "oui" : "non";
}

function age(ms: number | null): string {
  if (ms === null) return "aucun";
  if (ms < 1000) return `il y a ${ms} ms`;
  return `il y a ${(ms / 1000).toFixed(1)} s`;
}

function candidateTone(status: string): "ok" | "warn" | "bad" | "neutral" {
  if (status.includes("sélectionnée")) return "ok";
  if (status.includes("impossible") || status.includes("illisible")) {
    return "bad";
  }
  if (status.includes("ignorée") || status.includes("hors")) return "neutral";
  return "warn";
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-[calc(10*var(--u))] gap-y-[calc(2*var(--u))]">
      <span className="w-[calc(215*var(--u))] shrink-0 text-white/45">
        {label}
      </span>
      <span className="min-w-0 flex-1 break-words text-white/90">
        {children}
      </span>
    </div>
  );
}

function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "ok" | "warn" | "bad" | "neutral";
  children: ReactNode;
}) {
  const tones = {
    ok: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
    warn: "border-amber-400/40 bg-amber-400/10 text-amber-200",
    bad: "border-rose-400/40 bg-rose-400/10 text-rose-200",
    neutral: "border-white/20 bg-white/5 text-white/70",
  } as const;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-[calc(10*var(--u))] py-[calc(3*var(--u))] text-[max(10px,calc(11*var(--u)))] tracking-wide ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-[calc(10*var(--u))] border border-white/10 bg-white/[0.035] px-[calc(18*var(--u))] py-[calc(14*var(--u))]">
      <h3 className="mb-[calc(8*var(--u))] text-[max(11px,calc(12*var(--u)))] uppercase tracking-[0.25em] text-white/40">
        {title}
      </h3>
      <div className="space-y-[calc(6*var(--u))]">{children}</div>
    </section>
  );
}

const ACTION_BUTTON =
  "rounded-[calc(6*var(--u))] border border-white/25 bg-white/5 px-[calc(16*var(--u))] py-[calc(8*var(--u))] font-medium text-white outline-none transition hover:border-white/70 hover:bg-white/10 focus-visible:border-white focus-visible:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/60";

export function GamepadDiagnostics() {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<Ds4Diagnostic | null>(null);
  const [bridge, setBridge] = useState<NativeBridgeDiagnostics | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [allowing, setAllowing] = useState(false);
  const [allowNotice, setAllowNotice] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [ds4, setDs4] = useState<Ds4WindowsInfo | null>(null);
  const [ds4Busy, setDs4Busy] = useState(false);
  const [ds4Notice, setDs4Notice] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  // F8 ouvre et ferme. Ouvert, le panneau garde le clavier pour lui : F8 et
  // Échap ferment, Tab change de bouton, Entrée / Espace valident le bouton
  // choisi, tout le reste est bloqué pour ne pas piloter l'accueil derrière.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F8" && !event.repeat) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen((value) => !value);
        return;
      }
      if (!openRef.current) return;
      if (event.key === "Escape" && !event.repeat) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
        return;
      }
      event.stopImmediatePropagation();
      if (event.key === "Tab") {
        event.preventDefault();
        if (event.repeat) return;
        const buttons = actionElements();
        const current = buttons.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        focusAction(current + (event.shiftKey ? -1 : 1));
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (event.repeat) return;
        const active = document.activeElement as HTMLElement | null;
        if (active?.hasAttribute(ACTION_ATTRIBUTE)) active.click();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setMessage(null);
    setSavedPath(null);
    setAllowing(false);
    setAllowNotice(null);
    setDs4Busy(false);
    setDs4Notice(null);
    closeButtonRef.current?.focus({ preventScroll: true });
  }, [open]);

  // Tant que le panneau est ouvert : lecture toutes les 250 ms et navigation
  // manette (croix directionnelle, Croix, Rond). Rien ne tourne fermé.
  useEffect(() => {
    if (!open) return;
    let disposed = false;
    let lastConfirm = true;
    let lastBack = true;
    let lastLeft = false;
    let lastRight = false;
    const refresh = async () => {
      try {
        const [next, ds4Status] = await Promise.all([
          invoke<Ds4Diagnostic>("ds4_diagnostic"),
          invoke<Ds4WindowsInfo>("ds4windows_status").catch(() => null),
        ]);
        if (!disposed) {
          setReport(next);
          setReadError(null);
          if (ds4Status) setDs4(ds4Status);
        }
      } catch (cause) {
        if (!disposed) setReadError(String(cause));
      }
      if (!disposed) setBridge(getNativeGamepadDiagnostics());
    };
    void refresh();
    const timer = window.setInterval(() => {
      // Fenêtre en arrière-plan : rien ne tourne, ni lecture ni navigation.
      if (isGamepadSuspended()) return;
      void refresh();
      let confirm = false;
      let back = false;
      let left = false;
      let right = false;
      for (const pad of readAllGamepads()) {
        if (!pad?.connected) continue;
        const pressed = (index: number) => pad.buttons[index]?.pressed === true;
        confirm = confirm || pressed(0);
        back = back || pressed(1);
        left = left || pressed(14) || (pad.axes[0] ?? 0) < -0.6;
        right = right || pressed(15) || (pad.axes[0] ?? 0) > 0.6;
      }
      if (back && !lastBack) {
        setOpen(false);
        return;
      }
      const buttons = actionElements();
      const current = buttons.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      if (right && !lastRight) focusAction(current + 1);
      else if (left && !lastLeft) {
        focusAction(current < 0 ? buttons.length - 1 : current - 1);
      }
      if (confirm && !lastConfirm) {
        const active = document.activeElement as HTMLElement | null;
        if (active?.hasAttribute(ACTION_ATTRIBUTE)) active.click();
      }
      lastConfirm = confirm;
      lastBack = back;
      lastLeft = left;
      lastRight = right;
    }, 250);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [open]);

  // Verrou global des entrées pendant l'ouverture ; au démontage, on rend
  // toujours la main.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      setGlobalGamepadLock(true);
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    // Après fermeture, attendre le relâchement des boutons (Rond / Croix)
    // avant de rendre la main à l'accueil.
    const startedAt = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const pressed = readAllGamepads().some(
        (pad) => pad?.connected && pad.buttons.some((button) => button.pressed),
      );
      if (now - startedAt < 200 || pressed) {
        frame = requestAnimationFrame(tick);
        return;
      }
      setGlobalGamepadLock(false);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      setGlobalGamepadLock(false);
    };
  }, [open]);

  useEffect(
    () => () => {
      setGlobalGamepadLock(false);
    },
    [],
  );

  const reportJson = report
    ? JSON.stringify(
        {
          version: APP_VERSION,
          diagnostic: report,
          interface: bridge,
          ds4windows: ds4,
        },
        null,
        2,
      )
    : "";

  const copyReport = async () => {
    if (!reportJson) return;
    setMessage(null);
    setSavedPath(null);
    try {
      await navigator.clipboard.writeText(reportJson);
      setMessage("Rapport copié.");
      return;
    } catch {
      // WebView2 peut refuser le presse-papiers : repli par zone de texte.
    }
    try {
      const area = document.createElement("textarea");
      area.value = reportJson;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.focus();
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      setMessage(ok ? "Rapport copié." : "Copie impossible.");
    } catch {
      setMessage("Copie impossible.");
    }
  };

  const saveReport = async () => {
    if (!reportJson) return;
    setMessage(null);
    setSavedPath(null);
    try {
      const path = await invoke<string>("ds4_diagnostic_save", {
        report: reportJson,
      });
      setSavedPath(path);
    } catch (cause) {
      setMessage(`Enregistrement impossible : ${String(cause)}`);
    }
  };

  // Bouton « Autoriser PulsePS4 dans HidHide » : le backend ajoute
  // pulseps4.exe à la liste blanche du pilote via son API.
  const allowHidHide = async () => {
    if (allowing) return;
    setAllowing(true);
    setAllowNotice(null);
    try {
      const info = await invoke<HidHideInfo>("hidhide_allow_self");
      setReport((previous) =>
        previous ? { ...previous, hidhide: info } : previous,
      );
      setAllowNotice({
        tone: "ok",
        text: info.blocking
          ? "Liste HidHide réparée. PulsePS4 reste masqué : la liste est inversée ; retire PulsePS4 de la liste des applications autorisées dans HidHide pour te laisser l’accès."
          : info.inverse
            ? "Liste HidHide réparée."
            : "PulsePS4 est autorisé dans HidHide. La manette devrait être lue dans quelques secondes. Sinon, éteins-la et rallume-la, ferme DS4Windows, puis relance PulsePS4.",
      });
    } catch (cause) {
      setAllowNotice({
        tone: "error",
        text: `Autorisation impossible : ${String(cause)}`,
      });
    } finally {
      setAllowing(false);
    }
  };

  const refreshDs4 = async () => {
    try {
      setDs4(await invoke<Ds4WindowsInfo>("ds4windows_status"));
    } catch {
      // Le panneau garde le dernier état connu.
    }
  };

  // Bouton « Activer / Désactiver le lancement automatique » : le backend
  // enregistre le réglage et lance ou arrête DS4Windows aussitôt.
  const toggleDs4Windows = async () => {
    if (!ds4 || ds4Busy) return;
    setDs4Busy(true);
    setDs4Notice(null);
    try {
      const info = await invoke<Ds4WindowsInfo>("ds4windows_set_enabled", {
        enabled: !ds4.enabled,
      });
      setDs4(info);
      setDs4Notice({
        tone: "ok",
        text: info.enabled
          ? info.running && info.owned
            ? "DS4Windows est lancé avec PulsePS4. Il s’arrêtera à la fermeture de PulsePS4, sauf si un jeu tourne encore."
            : info.running
              ? "Lancement automatique activé. DS4Windows tourne déjà : PulsePS4 le laisse tel quel."
              : "Lancement automatique activé."
          : "DS4Windows ne sera plus lancé automatiquement.",
      });
    } catch (cause) {
      setDs4Notice({
        tone: "error",
        text: `Réglage impossible : ${String(cause)}`,
      });
      await refreshDs4();
    } finally {
      setDs4Busy(false);
    }
  };

  // Bouton « Choisir DS4Windows.exe… » : sélecteur natif puis validation par
  // le backend (fichier existant et nom d'exécutable DS4Windows).
  const chooseDs4Windows = async () => {
    if (ds4Busy) return;
    setDs4Busy(true);
    setDs4Notice(null);
    try {
      const selected = await openFileDialog({
        multiple: false,
        directory: false,
        filters: [{ name: "DS4Windows", extensions: ["exe"] }],
      });
      if (typeof selected !== "string") return;
      const info = await invoke<Ds4WindowsInfo>("ds4windows_set_path", {
        path: selected,
      });
      setDs4(info);
      setDs4Notice({
        tone: "ok",
        text: "Chemin de DS4Windows enregistré.",
      });
    } catch (cause) {
      setDs4Notice({
        tone: "error",
        text: `Choix impossible : ${String(cause)}`,
      });
    } finally {
      setDs4Busy(false);
    }
  };

  // Bouton « Détection automatique » : oublie le chemin choisi à la main.
  const resetDs4Path = async () => {
    if (ds4Busy) return;
    setDs4Busy(true);
    setDs4Notice(null);
    try {
      const info = await invoke<Ds4WindowsInfo>("ds4windows_set_path", {
        path: "",
      });
      setDs4(info);
      setDs4Notice({
        tone: "ok",
        text: info.installed
          ? "Détection automatique rétablie."
          : "Détection automatique rétablie, mais DS4Windows reste introuvable.",
      });
    } catch (cause) {
      setDs4Notice({
        tone: "error",
        text: `Détection impossible : ${String(cause)}`,
      });
    } finally {
      setDs4Busy(false);
    }
  };

  // Bouton « Ouvrir DS4Windows maintenant » : relance DS4Windows sans attendre
  // le prochain lancement de PulsePS4.
  const openDs4Windows = async () => {
    if (ds4Busy) return;
    setDs4Busy(true);
    setDs4Notice(null);
    try {
      const info = await invoke<Ds4WindowsInfo>("ds4windows_open");
      setDs4(info);
      setDs4Notice({ tone: "ok", text: "DS4Windows est lancé." });
    } catch (cause) {
      setDs4Notice({
        tone: "error",
        text: `Lancement impossible : ${String(cause)}`,
      });
      await refreshDs4();
    } finally {
      setDs4Busy(false);
    }
  };

  if (!open) return null;

  const candidates = report?.candidates ?? [];
  const selected = report?.device_id ? report : null;
  const suspects = report?.suspects ?? [];
  const hidhide = report?.hidhide ?? null;
  const hidhideBlocks = hidhide?.readable === true && hidhide.blocking === true;
  const openFailure = candidates.find((info) => info.status.startsWith("ouverture")) ?? null;
  const openFailureDetail = openFailure
    ? openFailure.status.replace(/^ouverture (?:en lecture )?impossible\s*:\s*/, "")
    : "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gamepad-diag-title"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-[calc(20*var(--u))] text-white backdrop-blur-sm"
      style={{ fontFamily: "'SST', sans-serif" }}
    >
      <div className="flex max-h-full w-full max-w-[calc(1180*var(--u))] flex-col overflow-hidden rounded-[calc(14*var(--u))] border border-white/15 bg-[#0b1626]/95 shadow-[0_calc(30*var(--u))_calc(80*var(--u))_rgba(0,0,0,0.6)]">
        <header className="flex shrink-0 items-center justify-between gap-[calc(16*var(--u))] border-b border-white/10 px-[calc(28*var(--u))] py-[calc(16*var(--u))]">
          <div>
            <p className="text-[max(11px,calc(12*var(--u)))] uppercase tracking-[0.35em] text-white/45">
              PulsePS4 {APP_VERSION}
            </p>
            <h2
              id="gamepad-diag-title"
              className="text-[max(18px,calc(24*var(--u)))] font-light tracking-wide"
            >
              Diagnostic manette
            </h2>
          </div>
          <div className="flex flex-col items-end gap-[calc(4*var(--u))] text-[max(10px,calc(11*var(--u)))] text-white/55">
            <span className="rounded-full border border-white/20 bg-white/5 px-[calc(14*var(--u))] py-[calc(5*var(--u))] text-white/70">
              F8 ou Échap : fermer · Tab puis Entrée : boutons
            </span>
            <span>
              Manette : croix directionnelle pour choisir · Croix valider ·
              Rond fermer
            </span>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-[calc(16*var(--u))] overflow-y-auto px-[calc(28*var(--u))] py-[calc(18*var(--u))] text-[max(12px,calc(14*var(--u)))] leading-relaxed">
          {readError ? (
            <p className="text-rose-200" role="alert">
              Lecture du diagnostic impossible : {readError}
            </p>
          ) : null}

          <Section title="Résumé">
            {report ? (
              <>
                <Row label="Version">
                  PulsePS4 {APP_VERSION} · lecture native{" "}
                  {report.supported ? "disponible" : "indisponible sur cet OS"}
                </Row>
                <Row label="Lecteur HID">
                  {report.active ? "activé" : "désactivé"} ·{" "}
                  {report.running ? "fil en cours" : "fil arrêté"} · phase :{" "}
                  {report.phase}
                </Row>
                <Row label="Manette lue">
                  {selected ? (
                    <span className="inline-flex flex-wrap items-center gap-[calc(8*var(--u))]">
                      <span>{selected.device_id}</span>
                      <Badge tone={selected.device_bluetooth ? "ok" : "neutral"}>
                        {selected.device_bluetooth ? "Bluetooth" : "USB"}
                      </Badge>
                    </span>
                  ) : (
                    "aucune"
                  )}
                </Row>
                <Row label="Dernière erreur">
                  {report.error ? (
                    <span className="text-amber-200">{report.error}</span>
                  ) : (
                    "aucune"
                  )}
                </Row>
              </>
            ) : (
              <p className="text-white/60">Lecture en cours…</p>
            )}
          </Section>

          {report?.supported ? (
            <Section title="Interfaces vues par Windows">
              <p className="text-white/70">
                {report.hid_interfaces} interface(s) HID · {candidates.length}{" "}
                interface(s) Sony (VID 054c)
                {report.scanning ? " · scan en cours…" : ""}
              </p>
              {openFailure ? (
                <p
                  role="alert"
                  className="rounded-[calc(8*var(--u))] border border-rose-400/35 bg-rose-400/[0.08] px-[calc(14*var(--u))] py-[calc(10*var(--u))] text-rose-100"
                >
                  Windows voit la manette mais refuse de l’ouvrir ({openFailureDetail}).{" "}
                  {hidhideBlocks
                    ? "HidHide la masque à PulsePS4 : utilise le bouton « Autoriser PulsePS4 dans HidHide » dans la section HidHide."
                    : hidhide
                      ? "Voir les sections HidHide et « Programmes » ci-dessous."
                      : "Un autre programme la garde : voir la section suivante."}
                </p>
              ) : null}
              {candidates.length === 0 ? (
                report.scanning ? (
                  <p className="rounded-[calc(8*var(--u))] border border-white/15 bg-white/5 px-[calc(14*var(--u))] py-[calc(10*var(--u))] text-white/70">
                    Scan des interfaces Windows en cours…
                  </p>
                ) : (
                  <p className="rounded-[calc(8*var(--u))] border border-amber-400/25 bg-amber-400/[0.07] px-[calc(14*var(--u))] py-[calc(10*var(--u))] text-amber-100/90">
                    Aucune interface Sony n’est visible par Windows. Vérifie que
                    la manette est allumée et appairée, que DS4Windows est
                    complètement fermé (icône de notification comprise) et que
                    HidHide ne cache pas la manette.
                  </p>
                )
              ) : (
                candidates.map((info, index) => (
                  <div
                    key={`${info.path}-${index}`}
                    className="rounded-[calc(8*var(--u))] border border-white/10 bg-black/20 px-[calc(14*var(--u))] py-[calc(10*var(--u))]"
                  >
                    <div className="flex flex-wrap items-center gap-[calc(8*var(--u))]">
                      <span className="font-medium">
                        #{index + 1} {info.product || "Sans nom"}
                      </span>
                      <Badge>
                        VID {hex(info.vid, 4).slice(2)} · PID{" "}
                        {hex(info.pid, 4).slice(2)}
                      </Badge>
                      <Badge tone={info.bluetooth ? "ok" : "neutral"}>
                        {info.bluetooth ? "Bluetooth" : "USB"}
                      </Badge>
                      {info.usage_page !== null ? (
                        <Badge>
                          usage page {info.usage_page} / usage {info.usage}
                        </Badge>
                      ) : null}
                      {info.input_report_len !== null ? (
                        <Badge>
                          entrée {info.input_report_len} o · sortie{" "}
                          {info.output_report_len} o · feature{" "}
                          {info.feature_report_len} o
                        </Badge>
                      ) : null}
                      <Badge tone={candidateTone(info.status)}>
                        {info.status}
                      </Badge>
                    </div>
                    <p className="mt-[calc(4*var(--u))] break-all text-[max(10px,calc(11*var(--u)))] text-white/45">
                      {info.path}
                    </p>
                  </div>
                ))
              )}
            </Section>
          ) : null}

          {hidhide ? (
            <Section title="HidHide (masquage de la manette)">
              {hidhide.readable ? (
                <>
                  <Row label="Pilote">
                    installé · {hidhide.active ? "masquage actif" : "masquage désactivé"}
                    {hidhide.inverse ? " · liste inversée" : ""}
                  </Row>
                  <Row label="Appareils masqués">
                    {hidhide.hidden_devices}
                    {hidhide.hides_ds4
                      ? " · dont un appareil Sony (DualShock 4)"
                      : ""}
                  </Row>
                  <Row label="Applications autorisées">
                    {hidhide.whitelisted_apps.length}
                    {hidhide.whitelisted_apps.length > 0
                      ? ` · ${hidhide.whitelisted_apps.join(", ")}`
                      : ""}
                  </Row>
                  <Row label="PulsePS4 autorisé">
                    {yesNo(hidhide.self_whitelisted)}
                    <span className="block break-all text-[max(10px,calc(11*var(--u)))] text-white/55">
                      {hidhide.exe_path}
                    </span>
                  </Row>
                  {hidhide.blocking ? (
                    <div
                      role="alert"
                      className="space-y-[calc(8*var(--u))] rounded-[calc(8*var(--u))] border border-rose-400/35 bg-rose-400/[0.08] px-[calc(14*var(--u))] py-[calc(10*var(--u))] text-rose-100"
                    >
                      <p>
                        HidHide masque la manette à PulsePS4 : c’est pour cela
                        que Windows refuse l’accès.
                      </p>
                      {hidhide.invalid_entries > 0 ? (
                        <p>
                          La liste des applications autorisées contient{" "}
                          {hidhide.invalid_entries} entrée(s) invalide(s) ou en
                          double : elles peuvent empêcher HidHide Configuration
                          Client de s’ouvrir. Le bouton ci-dessous les retire
                          aussi.
                        </p>
                      ) : null}
                      {hidhide.inverse ? (
                        <>
                          <p>
                            La liste HidHide est inversée : retire PulsePS4 de la
                            liste des applications autorisées dans HidHide
                            Configuration Client (onglet Applications), puis
                            éteins et rallume la manette.
                          </p>
                          {hidhide.invalid_entries > 0 ? (
                            <div className="flex flex-wrap items-center gap-[calc(10*var(--u))]">
                              <button
                                type="button"
                                data-diag-action="hidhide-allow"
                                onClick={() => void allowHidHide()}
                                disabled={allowing}
                                className={`${ACTION_BUTTON} disabled:cursor-wait disabled:opacity-60`}
                              >
                                Réparer la liste HidHide
                              </button>
                              {allowing ? (
                                <span className="text-rose-100/80">
                                  Réparation en cours…
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </>
                      ) : (
                        <>
                          <p>
                            Clique sur « Autoriser PulsePS4 dans HidHide » :
                            PulsePS4 s’ajoute tout seul à la liste des
                            applications autorisées, sans ouvrir HidHide
                            Configuration Client. Sinon, ouvre ce programme,
                            onglet Applications, clique sur « + », puis choisis
                            le fichier pulseps4.exe indiqué ci-dessus (ou, dans
                            l’onglet Devices, décoche « Enable device hiding »),
                            puis referme-le. Éteins et rallume la manette : la
                            lecture reprend ensuite toute seule.
                          </p>
                          <div className="flex flex-wrap items-center gap-[calc(10*var(--u))]">
                            <button
                              type="button"
                              data-diag-action="hidhide-allow"
                              onClick={() => void allowHidHide()}
                              disabled={allowing}
                              className={`${ACTION_BUTTON} disabled:cursor-wait disabled:opacity-60`}
                            >
                              Autoriser PulsePS4 dans HidHide
                            </button>
                            {allowing ? (
                              <span className="text-rose-100/80">
                                Autorisation en cours…
                              </span>
                            ) : null}
                          </div>
                        </>
                      )}
                    </div>
                  ) : hidhide.invalid_entries > 0 ? (
                    <div
                      role="alert"
                      className="space-y-[calc(8*var(--u))] rounded-[calc(8*var(--u))] border border-amber-400/35 bg-amber-400/[0.08] px-[calc(14*var(--u))] py-[calc(10*var(--u))] text-amber-100"
                    >
                      <p>
                        La liste des applications autorisées de HidHide contient{" "}
                        {hidhide.invalid_entries} entrée(s) invalide(s) ou en
                        double : elles peuvent empêcher HidHide Configuration
                        Client de s’ouvrir. PulsePS4 peut les retirer sans
                        ouvrir ce programme.
                      </p>
                      <div className="flex flex-wrap items-center gap-[calc(10*var(--u))]">
                        <button
                          type="button"
                          data-diag-action="hidhide-allow"
                          onClick={() => void allowHidHide()}
                          disabled={allowing}
                          className={`${ACTION_BUTTON} disabled:cursor-wait disabled:opacity-60`}
                        >
                          Réparer la liste HidHide
                        </button>
                        {allowing ? (
                          <span className="text-amber-100/80">
                            Réparation en cours…
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <p className="text-white/55">
                      HidHide ne bloque pas PulsePS4.
                    </p>
                  )}
                  {allowNotice ? (
                    <p
                      role={allowNotice.tone === "error" ? "alert" : "status"}
                      className={
                        allowNotice.tone === "error"
                          ? "text-rose-200"
                          : "text-emerald-200"
                      }
                    >
                      {allowNotice.text}
                    </p>
                  ) : null}
                </>
              ) : (
                <>
                  <p className="rounded-[calc(8*var(--u))] border border-amber-400/25 bg-amber-400/[0.07] px-[calc(14*var(--u))] py-[calc(10*var(--u))] text-amber-100/90">
                    {hidhide.busy
                      ? "HidHide Configuration Client est ouvert : le pilote est occupé et ses réglages ne peuvent pas être lus pour l’instant. Ferme HidHide Configuration Client : ce panneau se met à jour tout seul."
                      : "Les réglages de HidHide n’ont pas pu être lus pour l’instant. Le panneau réessaie dans quelques secondes."}
                  </p>
                  <Row label="PulsePS4">
                    <span className="block break-all text-[max(10px,calc(11*var(--u)))] text-white/55">
                      {hidhide.exe_path}
                    </span>
                  </Row>
                </>
              )}
            </Section>
          ) : null}

          {ds4 ? (
            <Section title="DS4Windows (manette Xbox pour les jeux)">
              {!ds4.supported ? (
                <p className="text-white/55">
                  Disponible uniquement sous Windows : DS4Windows émule une
                  manette Xbox 360 pour les jeux qui ne lisent pas la
                  DualShock 4.
                </p>
              ) : (
                <>
                  <Row label="Programme">
                    {ds4.installed ? (
                      <>
                        trouvé
                        <span className="block break-all text-[max(10px,calc(11*var(--u)))] text-white/55">
                          {ds4.path}
                        </span>
                      </>
                    ) : (
                      "introuvable"
                    )}
                  </Row>
                  <Row label="Lancement automatique">
                    {ds4.enabled ? "activé" : "désactivé"}
                  </Row>
                  <Row label="État">
                    {ds4.running
                      ? ds4.owned
                        ? "en cours · lancé par PulsePS4"
                        : "en cours · déjà lancé avant PulsePS4"
                      : "arrêté"}
                  </Row>
                  {ds4.error ? (
                    <p role="alert" className="text-rose-200">
                      {ds4.error}
                    </p>
                  ) : null}
                  <p className="text-white/60">
                    DS4Windows émule une manette Xbox 360 pour les jeux qui ne
                    lisent pas la DualShock 4. Activé, PulsePS4 ouvre
                    DS4Windows en même temps que lui (réduit dans la zone de
                    notification) et l’arrête proprement quand il se ferme,
                    sauf si DS4Windows tournait déjà avant ou qu’un jeu tourne
                    encore.
                  </p>
                  {!ds4.installed ? (
                    <p className="rounded-[calc(8*var(--u))] border border-amber-400/25 bg-amber-400/[0.07] px-[calc(14*var(--u))] py-[calc(10*var(--u))] text-amber-100/90">
                      DS4Windows est introuvable : installe-le, ou choisis
                      DS4Windows.exe dans son dossier d’installation.
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-[calc(10*var(--u))]">
                    {ds4.installed ? (
                      <button
                        type="button"
                        data-diag-action="ds4windows-toggle"
                        onClick={() => void toggleDs4Windows()}
                        disabled={ds4Busy}
                        className={`${ACTION_BUTTON} disabled:cursor-wait disabled:opacity-60`}
                      >
                        {ds4.enabled
                          ? "Désactiver le lancement automatique"
                          : "Activer le lancement automatique"}
                      </button>
                    ) : null}
                    {ds4.installed && ds4.enabled && !ds4.running ? (
                      <button
                        type="button"
                        data-diag-action="ds4windows-open"
                        onClick={() => void openDs4Windows()}
                        disabled={ds4Busy}
                        className={`${ACTION_BUTTON} disabled:cursor-wait disabled:opacity-60`}
                      >
                        Ouvrir DS4Windows maintenant
                      </button>
                    ) : null}
                    <button
                      type="button"
                      data-diag-action="ds4windows-choose"
                      onClick={() => void chooseDs4Windows()}
                      disabled={ds4Busy}
                      className={`${ACTION_BUTTON} disabled:cursor-wait disabled:opacity-60`}
                    >
                      Choisir DS4Windows.exe…
                    </button>
                    {ds4.custom_path ? (
                      <button
                        type="button"
                        data-diag-action="ds4windows-auto"
                        onClick={() => void resetDs4Path()}
                        disabled={ds4Busy}
                        className={`${ACTION_BUTTON} disabled:cursor-wait disabled:opacity-60`}
                      >
                        Détection automatique
                      </button>
                    ) : null}
                    {ds4Busy ? (
                      <span className="text-white/70">
                        Opération en cours…
                      </span>
                    ) : null}
                  </div>
                  {ds4Notice ? (
                    <p
                      role={ds4Notice.tone === "error" ? "alert" : "status"}
                      className={
                        ds4Notice.tone === "error"
                          ? "text-rose-200"
                          : "text-emerald-200"
                      }
                    >
                      {ds4Notice.text}
                    </p>
                  ) : null}
                </>
              )}
            </Section>
          ) : null}

          {report?.supported && (openFailure || suspects.length > 0) ? (
            <Section title="Programmes qui peuvent garder la manette">
              {suspects.length > 0 ? (
                <>
                  <p className="text-white/70">
                    {hidhideBlocks
                      ? "Tant que HidHide masque la manette, ces programmes ne sont pas la cause. Ferme-les quand même s’ils tournent :"
                      : ds4?.owned
                        ? "DS4Windows a été lancé par PulsePS4 (section DS4Windows ci-dessus). Ferme les autres programmes listés (icône de notification, clic droit puis Quitter) s’il y en a :"
                        : "Ferme ces programmes (icône de notification, clic droit puis Quitter) : la lecture reprend seule dès que la manette est libre."}
                  </p>
                  {suspects.map((program) => (
                    <div
                      key={`${program.label}-${program.pid}`}
                      className="rounded-[calc(8*var(--u))] border border-white/10 bg-black/20 px-[calc(14*var(--u))] py-[calc(10*var(--u))]"
                    >
                      <div className="flex flex-wrap items-center gap-[calc(8*var(--u))]">
                        <span className="font-medium">{program.label}</span>
                        <Badge tone={program.priority === 0 ? "warn" : "neutral"}>
                          {program.name} · PID {program.pid}
                        </Badge>
                      </div>
                      <p className="mt-[calc(4*var(--u))] text-white/70">
                        {program.hint}
                      </p>
                    </div>
                  ))}
                </>
              ) : (
                <p className="rounded-[calc(8*var(--u))] border border-white/15 bg-white/5 px-[calc(14*var(--u))] py-[calc(10*var(--u))] text-white/70">
                  {hidhideBlocks
                    ? "Aucun logiciel de manette connu n’est lancé. La cause est HidHide, ci-dessus."
                    : "Aucun logiciel de manette connu n’est lancé. Ferme les jeux et les applications qui lisent la manette, redémarre le PC, puis ouvre PulsePS4 avant tout autre logiciel."}
                </p>
              )}
            </Section>
          ) : null}

          {selected ? (
            <Section title="Manette sélectionnée">
              <Row label="Nom">{selected.device_id}</Row>
              <Row label="Liaison">
                {selected.device_bluetooth ? "Bluetooth" : "USB"}
              </Row>
              <Row label="Chemin">
                <span className="break-all text-[max(10px,calc(11*var(--u)))] text-white/60">
                  {selected.device_path}
                </span>
              </Row>
              <Row label="Entrée déclarée par Windows">
                {selected.input_report_len} octets
              </Row>
              <Row label="Rapport de calibrage">
                {hex(selected.calibration_report)} ·{" "}
                {selected.calibration_ok ? "réussi" : "refusé"} ·{" "}
                {selected.calibration_attempts} essai(s)
                {!selected.calibration_ok
                  ? ` · code ${selected.calibration_error}`
                  : ""}
              </Row>
              <Row label="Rapports reçus">
                {selected.reports_total} (analysés {selected.reports_parsed},
                ignorés {selected.reports_ignored}) · dernier{" "}
                {age(selected.last_report_age_ms)}
              </Row>
              <Row label="Dernier rapport">
                {selected.last_report_len} octets · id{" "}
                {hex(selected.last_report_id)} · analysé :{" "}
                {yesNo(selected.last_report_ok)}
              </Row>
              <Row label="Début du rapport">
                <span className="break-all tracking-wide text-white/70">
                  {selected.last_report_hex || "—"}
                </span>
              </Row>
              <Row label="Boutons pressés">
                {selected.last_report_buttons.length > 0
                  ? selected.last_report_buttons
                      .map((index) => BUTTON_NAMES[index] ?? `#${index}`)
                      .join(", ")
                  : "aucun"}
              </Row>
              <Row label="Sticks">
                {selected.last_report_axes.length > 0
                  ? selected.last_report_axes
                      .map((value) => value.toFixed(2))
                      .join(" · ")
                  : "—"}
              </Row>
              <Row label="Batterie">
                {selected.battery === null ? "—" : `${selected.battery} %`}
              </Row>
              <Row label="États envoyés à l’interface">
                {selected.emitted_states}
              </Row>
            </Section>
          ) : null}

          <Section title="Côté interface">
            {bridge ? (
              <>
                <Row label="Pont natif">
                  {bridge.bridgeInstalled ? "installé" : "non installé"} · écoute{" "}
                  {bridge.listening ? "active" : "inactive"}
                </Row>
                <Row label="Support natif">
                  {triState(bridge.supported)} · erreur d’initialisation :{" "}
                  {bridge.initError ?? "aucune"}
                </Row>
                <Row label="Activation du lecteur">
                  demandée : {triState(bridge.activeRequested)} · confirmée :{" "}
                  {triState(bridge.activeSent)} · erreur :{" "}
                  {bridge.activeError ?? "aucune"}
                </Row>
                <Row label="Manette native">
                  connectée : {yesNo(bridge.nativeConnected)} · veille :{" "}
                  {yesNo(bridge.suspended)}
                  {bridge.suspended ? " (fenêtre en arrière-plan)" : ""}
                </Row>
                <Row label="Événements natifs">
                  {bridge.eventsReceived} reçu(s) · dernier :{" "}
                  {bridge.lastEventAt
                    ? age(Date.now() - bridge.lastEventAt)
                    : "aucun"}
                </Row>
                <Row label="Manettes vues par la WebView">
                  {bridge.browserPads.length > 0
                    ? bridge.browserPads.map((pad) => pad.id).join(" | ")
                    : "aucune"}
                </Row>
                <Row label="Manettes lues par l’app">
                  {bridge.exportedPads.length > 0
                    ? bridge.exportedPads.map((pad) => pad.id).join(" | ")
                    : "aucune"}
                </Row>
              </>
            ) : (
              <p className="text-white/60">Lecture en cours…</p>
            )}
          </Section>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-[calc(12*var(--u))] border-t border-white/10 px-[calc(28*var(--u))] py-[calc(12*var(--u))] text-[max(12px,calc(13*var(--u)))]">
          <div className="min-w-0 flex-1 break-all text-white/60">
            {message ?? (savedPath ? `Enregistré : ${savedPath}` : "")}
          </div>
          <div className="flex items-center gap-[calc(10*var(--u))]">
            <button
              type="button"
              data-diag-action="copy"
              onClick={() => void copyReport()}
              className={ACTION_BUTTON}
            >
              Copier le rapport
            </button>
            <button
              type="button"
              data-diag-action="save"
              onClick={() => void saveReport()}
              className={ACTION_BUTTON}
            >
              Enregistrer
            </button>
            <button
              ref={closeButtonRef}
              type="button"
              data-diag-action="close"
              onClick={() => setOpen(false)}
              className={`${ACTION_BUTTON} border-white bg-[#00439c]/70`}
            >
              Fermer
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
