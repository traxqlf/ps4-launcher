import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { GamepadDiagnostics } from "./GamepadDiagnostics";
import { setGlobalGamepadLock } from "../hooks/useGamepad";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  openDialog: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: mocks.openDialog }));

const DEVICE_ID =
  "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)";
const BT_PATH =
  "\\\\?\\hid#{00001124-0000-1000-8000-00805f9b34fb}_vid&0002054c_pid&09cc#8&12e42c53&4&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}";
const SAVED_PATH = "C:\\Users\\test\\manette-diagnostic.json";

const BLOCKING_HIDHIDE = {
  loaded: true,
  readable: true,
  busy: false,
  active: true,
  inverse: false,
  self_whitelisted: false,
  invalid_entries: 0,
  whitelisted_apps: ["DS4Windows.exe"],
  hidden_devices: 1,
  hides_ds4: true,
  exe_path: "C:\\Program Files\\PulsePS4\\pulseps4.exe",
  blocking: true,
};

// Diagnostic d'une manette vue par Windows mais refusée (code 5).
function blockedDiagnostic(hidhide: Record<string, unknown>) {
  return {
    ...DIAGNOSTIC,
    phase: "recherche",
    error:
      "ouverture impossible : code 5 (accès refusé : HidHide ou un autre programme garde la manette)",
    candidates: [
      {
        ...DIAGNOSTIC.candidates[0],
        status: "ouverture impossible : code 5 (accès refusé)",
      },
    ],
    device_id: "",
    device_path: "",
    device_bluetooth: false,
    last_report_buttons: [],
    battery: null,
    emitted_states: 0,
    hidhide,
  };
}

const DIAGNOSTIC = {
  supported: true,
  active: true,
  running: true,
  phase: "lecture",
  error: "",
  hid_interfaces: 42,
  scanning: false,
  candidates: [
    {
      path: BT_PATH,
      vid: 0x054c,
      pid: 0x09cc,
      product: "Wireless Controller",
      usage_page: 1,
      usage: 5,
      input_report_len: 547,
      output_report_len: 334,
      feature_report_len: 41,
      bluetooth: true,
      status: "sélectionnée pour la lecture",
    },
  ],
  device_id: DEVICE_ID,
  device_path: BT_PATH,
  device_bluetooth: true,
  input_report_len: 547,
  calibration_report: 5,
  calibration_ok: true,
  calibration_attempts: 1,
  calibration_error: 0,
  reports_total: 120,
  reports_parsed: 120,
  reports_ignored: 0,
  last_report_len: 547,
  last_report_id: 0x11,
  last_report_hex: "11 c0 00 80 80 80 80 08",
  last_report_ok: true,
  last_report_buttons: [9, 16],
  last_report_axes: [0, 0, 0, 0],
  last_report_age_ms: 45,
  emitted_states: 7,
  battery: 70,
  suspects: [],
  hidhide: null,
};

// DS4Windows installé (C:\DS4Windows\DS4Windows.exe), arrêté et désactivé.
const DS4WINDOWS = {
  supported: true,
  installed: true,
  path: "C:\\DS4Windows\\DS4Windows.exe",
  custom_path: false,
  running: false,
  owned: false,
  enabled: false,
  error: "",
};

beforeEach(() => {
  mocks.invoke.mockReset();
  mocks.openDialog.mockReset();
  mocks.invoke.mockImplementation((command: string) => {
    if (command === "ds4_diagnostic") return Promise.resolve(DIAGNOSTIC);
    if (command === "ds4_diagnostic_save") return Promise.resolve(SAVED_PATH);
    if (command === "ds4windows_status") return Promise.resolve(DS4WINDOWS);
    return Promise.reject(new Error(`commande inattendue : ${command}`));
  });
});

afterEach(() => {
  setGlobalGamepadLock(false);
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("GamepadDiagnostics", () => {
  it("s'ouvre avec F8 et affiche le lecteur, les interfaces et le pont", async () => {
    render(<GamepadDiagnostics />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "F8" });

    expect(
      screen.getByRole("dialog", { name: "Diagnostic manette" }),
    ).toBeInTheDocument();
    const names = await screen.findAllByText(DEVICE_ID);
    expect(names.length).toBeGreaterThan(0);
    expect(
      await screen.findByText(/sélectionnée pour la lecture/),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Bluetooth").length).toBeGreaterThan(0);
    expect(await screen.findByText("Options, PS")).toBeInTheDocument();
    expect(screen.getByText("70 %")).toBeInTheDocument();
    expect(screen.getByText(/120 \(analysés 120/)).toBeInTheDocument();
    expect(screen.getByText(/Pont natif/)).toBeInTheDocument();
    expect(screen.getByText(/42 interface\(s\) HID/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fermer" })).toHaveFocus();
  });

  it("affiche l'aide quand aucune interface Sony n'est visible", async () => {
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve({
          ...DIAGNOSTIC,
          phase: "recherche",
          candidates: [],
          device_id: "",
          device_path: "",
          device_bluetooth: false,
          last_report_buttons: [],
          battery: null,
          emitted_states: 0,
        });
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });
    expect(
      await screen.findByText(/Aucune interface Sony n’est visible/),
    ).toBeInTheDocument();
  });

  it("montre le scan en cours au lieu du message « aucune interface »", async () => {
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve({
          ...DIAGNOSTIC,
          phase: "recherche",
          scanning: true,
          candidates: [],
          device_id: "",
          device_path: "",
          device_bluetooth: false,
          last_report_buttons: [],
          battery: null,
          emitted_states: 0,
        });
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });
    expect(
      await screen.findByText("Scan des interfaces Windows en cours…"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Aucune interface Sony n’est visible/),
    ).not.toBeInTheDocument();
  });

  it("navigue au clavier jusqu'à « Copier le rapport » et copie avec Entrée", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });
    await screen.findAllByText(DEVICE_ID);

    // Focus initial sur Fermer : Tab passe par les boutons DS4Windows
    // (activer, choisir), puis atteint Copier.
    fireEvent.keyDown(window, { key: "Tab" });
    expect(
      screen.getByRole("button", { name: "Activer le lancement automatique" }),
    ).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(
      screen.getByRole("button", { name: "Choisir DS4Windows.exe…" }),
    ).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(
      screen.getByRole("button", { name: "Copier le rapport" }),
    ).toHaveFocus();
    fireEvent.keyDown(window, { key: "Enter" });

    expect(await screen.findByText("Rapport copié.")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = JSON.parse(writeText.mock.calls[0][0] as string);
    expect(copied.diagnostic.device_id).toBe(DEVICE_ID);
    expect(copied.interface.bridgeInstalled).toBe(false);
    expect(copied.ds4windows.enabled).toBe(false);
    expect(copied.ds4windows.path).toBe("C:\\DS4Windows\\DS4Windows.exe");
  });

  it("enregistre le rapport complet (diagnostic + pont) avec le bouton Enregistrer", async () => {
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });
    await screen.findAllByText(DEVICE_ID);

    // Focus initial sur Fermer : Maj+Tab passe à Enregistrer.
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "Enregistrer" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Enter" });

    expect(
      await screen.findByText(`Enregistré : ${SAVED_PATH}`),
    ).toBeInTheDocument();
    const saveCall = mocks.invoke.mock.calls.find(
      ([command]) => command === "ds4_diagnostic_save",
    );
    expect(saveCall).toBeDefined();
    const saved = JSON.parse(
      (saveCall?.[1] as { report: string }).report,
    ) as {
      version: string;
      diagnostic: { device_id: string };
      interface: { suspended: boolean };
      ds4windows: { installed: boolean };
    };
    expect(saved.diagnostic.device_id).toBe(DEVICE_ID);
    expect(typeof saved.version).toBe("string");
    expect(saved.interface.suspended).toBe(false);
    expect(saved.ds4windows.installed).toBe(true);
  });

  it("active puis désactive le lancement automatique de DS4Windows, au clavier", async () => {
    let state = { ...DS4WINDOWS };
    mocks.invoke.mockImplementation((command: string, args?: unknown) => {
      if (command === "ds4_diagnostic") return Promise.resolve(DIAGNOSTIC);
      if (command === "ds4windows_status") return Promise.resolve(state);
      if (command === "ds4windows_set_enabled") {
        const enabled = (args as { enabled: boolean }).enabled;
        state = {
          ...state,
          enabled,
          running: enabled,
          owned: enabled,
        };
        return Promise.resolve(state);
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    const toggle = await screen.findByRole("button", {
      name: "Activer le lancement automatique",
    });
    expect(
      screen.getByText("C:\\DS4Windows\\DS4Windows.exe"),
    ).toBeInTheDocument();
    // Focus initial sur Fermer : Tab atteint le bouton d'activation.
    fireEvent.keyDown(window, { key: "Tab" });
    expect(toggle).toHaveFocus();
    fireEvent.keyDown(window, { key: "Enter" });

    expect(
      await screen.findByText(
        "DS4Windows est lancé avec PulsePS4. Il s’arrêtera à la fermeture de PulsePS4, sauf si un jeu tourne encore.",
      ),
    ).toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledWith("ds4windows_set_enabled", {
      enabled: true,
    });
    expect(screen.getByText("en cours · lancé par PulsePS4")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Ouvrir DS4Windows maintenant" }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Désactiver le lancement automatique" }),
    );
    expect(
      await screen.findByText("DS4Windows ne sera plus lancé automatiquement."),
    ).toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledWith("ds4windows_set_enabled", {
      enabled: false,
    });
    expect(screen.getByText("arrêté")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Activer le lancement automatique" }),
    ).toBeInTheDocument();
  });

  it("choisit DS4Windows.exe à la main quand il est introuvable, puis rétablit la détection", async () => {
    let state = {
      ...DS4WINDOWS,
      installed: false,
      path: "",
    };
    mocks.invoke.mockImplementation((command: string, args?: unknown) => {
      if (command === "ds4_diagnostic") return Promise.resolve(DIAGNOSTIC);
      if (command === "ds4windows_status") return Promise.resolve(state);
      if (command === "ds4windows_set_path") {
        const path = (args as { path: string }).path;
        state = path
          ? { ...state, installed: true, path, custom_path: true }
          : { ...DS4WINDOWS, installed: false, path: "" };
        return Promise.resolve(state);
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    mocks.openDialog.mockResolvedValue("C:\\DS4Windows\\DS4Windows.exe");
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    expect(
      await screen.findByText(/DS4Windows est introuvable : installe-le/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Activer le lancement automatique" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Choisir DS4Windows.exe…" }),
    );

    expect(
      await screen.findByText("Chemin de DS4Windows enregistré."),
    ).toBeInTheDocument();
    expect(mocks.openDialog).toHaveBeenCalledWith({
      multiple: false,
      directory: false,
      filters: [{ name: "DS4Windows", extensions: ["exe"] }],
    });
    expect(mocks.invoke).toHaveBeenCalledWith("ds4windows_set_path", {
      path: "C:\\DS4Windows\\DS4Windows.exe",
    });
    expect(
      screen.getByRole("button", { name: "Activer le lancement automatique" }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Détection automatique" }),
    );
    expect(
      await screen.findByText(
        "Détection automatique rétablie, mais DS4Windows reste introuvable.",
      ),
    ).toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledWith("ds4windows_set_path", {
      path: "",
    });
  });

  it("n'enregistre pas le choix quand le sélecteur de fichiers est annulé", async () => {
    const state = { ...DS4WINDOWS, installed: false, path: "" };
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") return Promise.resolve(DIAGNOSTIC);
      if (command === "ds4windows_status") return Promise.resolve(state);
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    mocks.openDialog.mockResolvedValue(null);
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    fireEvent.click(
      await screen.findByRole("button", { name: "Choisir DS4Windows.exe…" }),
    );
    await screen.findByText(/DS4Windows est introuvable : installe-le/);
    expect(
      mocks.invoke.mock.calls.filter(
        ([command]) => command === "ds4windows_set_path",
      ),
    ).toHaveLength(0);
  });

  it("explique l'échec d'activation de DS4Windows et garde le réglage désactivé", async () => {
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") return Promise.resolve(DIAGNOSTIC);
      if (command === "ds4windows_status") return Promise.resolve(DS4WINDOWS);
      if (command === "ds4windows_set_enabled") {
        return Promise.reject(
          "DS4Windows n’a pas pu être lancé : accès refusé",
        );
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Activer le lancement automatique",
      }),
    );
    expect(
      await screen.findByText(
        /Réglage impossible : DS4Windows n’a pas pu être lancé : accès refusé/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Activer le lancement automatique" }),
    ).toBeInTheDocument();
    expect(screen.getByText("désactivé")).toBeInTheDocument();
  });

  it("explique que DS4Windows n'est disponible que sous Windows", async () => {
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") return Promise.resolve(DIAGNOSTIC);
      if (command === "ds4windows_status") {
        return Promise.resolve({
          supported: false,
          installed: false,
          path: "",
          custom_path: false,
          running: false,
          owned: false,
          enabled: false,
          error: "",
        });
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    expect(
      await screen.findByText(/Disponible uniquement sous Windows/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Choisir DS4Windows.exe…" }),
    ).not.toBeInTheDocument();
  });

  it("montre HidHide et les programmes qui gardent la manette quand l'ouverture est refusée", async () => {
    const failure =
      "ouverture impossible : code 5 (accès refusé : HidHide ou un autre programme garde la manette)";
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve({
          ...DIAGNOSTIC,
          active: false,
          running: false,
          phase: "arrêté",
          error: failure,
          candidates: [
            {
              ...DIAGNOSTIC.candidates[0],
              product: "",
              usage_page: null,
              usage: null,
              input_report_len: null,
              output_report_len: null,
              feature_report_len: null,
              status: failure,
            },
          ],
          device_id: "",
          device_path: "",
          device_bluetooth: false,
          last_report_buttons: [],
          battery: null,
          emitted_states: 0,
          suspects: [
            {
              name: "DS4Windows.exe",
              pid: 4321,
              label: "DS4Windows",
              hint: "Garde la manette en exclusif.",
              priority: 0,
            },
          ],
          hidhide: {
            loaded: true,
            readable: true,
            busy: false,
            active: true,
            inverse: false,
            self_whitelisted: false,
            invalid_entries: 0,
            whitelisted_apps: ["DS4Windows.exe"],
            hidden_devices: 1,
            hides_ds4: true,
            exe_path: "C:\\Program Files\\PulsePS4\\pulseps4.exe",
            blocking: true,
          },
        });
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    expect(
      await screen.findByText(/HidHide masque la manette à PulsePS4/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Windows voit la manette mais refuse de l’ouvrir \(code 5/),
    ).toBeInTheDocument();
    expect(screen.getByText(/dont un appareil Sony/)).toBeInTheDocument();
    expect(
      screen.getByText("C:\\Program Files\\PulsePS4\\pulseps4.exe"),
    ).toBeInTheDocument();
    expect(screen.getByText(/DS4Windows\.exe · PID 4321/)).toBeInTheDocument();
    expect(screen.getByText(/Garde la manette en exclusif\./)).toBeInTheDocument();
    expect(
      screen.getByText(/Tant que HidHide masque la manette/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Autoriser PulsePS4 dans HidHide" }),
    ).toBeInTheDocument();
  });

  it("ajoute PulsePS4 à la liste blanche HidHide avec le bouton, au clavier", async () => {
    let allowed = false;
    const allowedHidhide = {
      ...BLOCKING_HIDHIDE,
      self_whitelisted: true,
      whitelisted_apps: ["DS4Windows.exe", "pulseps4.exe"],
      blocking: false,
    };
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve(
          blockedDiagnostic(allowed ? allowedHidhide : BLOCKING_HIDHIDE),
        );
      }
      if (command === "hidhide_allow_self") {
        allowed = true;
        return Promise.resolve(allowedHidhide);
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    const allow = await screen.findByRole("button", {
      name: "Autoriser PulsePS4 dans HidHide",
    });
    // Focus initial sur Fermer : Tab atteint le bouton d'autorisation.
    expect(screen.getByRole("button", { name: "Fermer" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(allow).toHaveFocus();
    fireEvent.keyDown(window, { key: "Enter" });

    expect(
      await screen.findByText(/PulsePS4 est autorisé dans HidHide/),
    ).toBeInTheDocument();
    expect(
      mocks.invoke.mock.calls.filter(
        ([command]) => command === "hidhide_allow_self",
      ),
    ).toHaveLength(1);
    expect(
      await screen.findByText("HidHide ne bloque pas PulsePS4."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: "Autoriser PulsePS4 dans HidHide",
      }),
    ).not.toBeInTheDocument();
  });

  it("explique l'échec du bouton HidHide et garde les instructions manuelles", async () => {
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve(blockedDiagnostic(BLOCKING_HIDHIDE));
      }
      if (command === "hidhide_allow_self") {
        return Promise.reject(
          "HidHide Configuration Client est ouvert : ferme-le, puis réessaie.",
        );
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Autoriser PulsePS4 dans HidHide",
      }),
    );
    expect(
      await screen.findByText(
        /Autorisation impossible : HidHide Configuration Client est ouvert/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Autoriser PulsePS4 dans HidHide" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Ouvre HidHide Configuration Client|ouvre ce programme/),
    ).toBeInTheDocument();
  });

  it("ne propose pas le bouton quand la liste HidHide est inversée", async () => {
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve(
          blockedDiagnostic({
            ...BLOCKING_HIDHIDE,
            inverse: true,
            self_whitelisted: true,
          }),
        );
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    expect(
      await screen.findByText(/La liste HidHide est inversée/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: "Autoriser PulsePS4 dans HidHide",
      }),
    ).not.toBeInTheDocument();
  });

  it("signale HidHide Configuration Client ouvert sans affirmer que HidHide ne bloque pas", async () => {
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve({
          ...DIAGNOSTIC,
          phase: "recherche",
          error: "ouverture impossible : code 5 (accès refusé)",
          candidates: [
            {
              ...DIAGNOSTIC.candidates[0],
              status: "ouverture impossible : code 5 (accès refusé)",
            },
          ],
          device_id: "",
          device_path: "",
          device_bluetooth: false,
          last_report_buttons: [],
          battery: null,
          emitted_states: 0,
          hidhide: {
            loaded: true,
            readable: false,
            busy: true,
            active: false,
            inverse: false,
            self_whitelisted: false,
            invalid_entries: 0,
            whitelisted_apps: [],
            hidden_devices: 0,
            hides_ds4: false,
            exe_path: "C:\\Program Files\\PulsePS4\\pulseps4.exe",
            blocking: false,
          },
        });
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    expect(
      await screen.findByText(/HidHide Configuration Client est ouvert/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/HidHide ne bloque pas PulsePS4/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/HidHide masque la manette à PulsePS4/),
    ).not.toBeInTheDocument();
  });

  it("explique l'accès refusé sans HidHide quand aucun logiciel connu ne tourne", async () => {
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve({
          ...DIAGNOSTIC,
          phase: "recherche",
          error: "ouverture impossible : code 5 (accès refusé)",
          candidates: [
            {
              ...DIAGNOSTIC.candidates[0],
              status: "ouverture impossible : code 5 (accès refusé)",
            },
          ],
          device_id: "",
          device_path: "",
          device_bluetooth: false,
          last_report_buttons: [],
          battery: null,
          emitted_states: 0,
        });
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    expect(
      await screen.findByText(/Un autre programme la garde/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Aucun logiciel de manette connu n’est lancé\. Ferme les jeux/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/HidHide masque la manette/),
    ).not.toBeInTheDocument();
  });

  it("signale les entrées invalides de HidHide quand PulsePS4 est bloqué", async () => {
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve(
          blockedDiagnostic({ ...BLOCKING_HIDHIDE, invalid_entries: 1 }),
        );
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    expect(
      await screen.findByText(/Le bouton ci-dessous les retire aussi/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Autoriser PulsePS4 dans HidHide" }),
    ).toBeInTheDocument();
  });

  it("propose de réparer la liste HidHide qui contient des entrées invalides", async () => {
    const invalid = {
      ...BLOCKING_HIDHIDE,
      self_whitelisted: true,
      blocking: false,
      invalid_entries: 1,
      whitelisted_apps: ["HidHideClient.exe", "DS4Windows.exe", "pulseps4.exe"],
    };
    const repaired = { ...invalid, invalid_entries: 0 };
    let fixed = false;
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve({
          ...DIAGNOSTIC,
          hidhide: fixed ? repaired : invalid,
        });
      }
      if (command === "hidhide_allow_self") {
        fixed = true;
        return Promise.resolve(repaired);
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    expect(
      await screen.findByText(/entrée\(s\) invalide\(s\) ou en double/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/empêcher HidHide Configuration Client de s’ouvrir/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Réparer la liste HidHide" }),
    );

    expect(
      await screen.findByText(/PulsePS4 est autorisé dans HidHide/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Réparer la liste HidHide" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("HidHide ne bloque pas PulsePS4."),
    ).toBeInTheDocument();
    expect(
      mocks.invoke.mock.calls.filter(
        ([command]) => command === "hidhide_allow_self",
      ),
    ).toHaveLength(1);
  });

  it("répare la liste HidHide en mode inversé sans débloquer PulsePS4", async () => {
    const inverse = {
      ...BLOCKING_HIDHIDE,
      inverse: true,
      self_whitelisted: true,
      invalid_entries: 2,
    };
    const repaired = { ...inverse, invalid_entries: 0 };
    let fixed = false;
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "ds4_diagnostic") {
        return Promise.resolve(blockedDiagnostic(fixed ? repaired : inverse));
      }
      if (command === "hidhide_allow_self") {
        fixed = true;
        return Promise.resolve(repaired);
      }
      return Promise.reject(new Error(`commande inattendue : ${command}`));
    });
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });

    fireEvent.click(
      await screen.findByRole("button", { name: "Réparer la liste HidHide" }),
    );
    expect(
      await screen.findByText(/Liste HidHide réparée\. PulsePS4 reste masqué/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/La liste HidHide est inversée/),
    ).toBeInTheDocument();
  });

  it("se ferme avec Échap puis avec le bouton Fermer", async () => {
    render(<GamepadDiagnostics />);
    fireEvent.keyDown(window, { key: "F8" });
    await screen.findByText(/sélectionnée pour la lecture/);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "F8" });
    await screen.findByText(/sélectionnée pour la lecture/);
    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
