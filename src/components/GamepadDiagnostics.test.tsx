import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { GamepadDiagnostics } from "./GamepadDiagnostics";
import { setGlobalGamepadLock } from "../hooks/useGamepad";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));

const DEVICE_ID =
  "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)";
const BT_PATH =
  "\\\\?\\hid#{00001124-0000-1000-8000-00805f9b34fb}_vid&0002054c_pid&09cc#8&12e42c53&4&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}";
const SAVED_PATH = "C:\\Users\\test\\manette-diagnostic.json";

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
};

beforeEach(() => {
  mocks.invoke.mockReset();
  mocks.invoke.mockImplementation((command: string) => {
    if (command === "ds4_diagnostic") return Promise.resolve(DIAGNOSTIC);
    if (command === "ds4_diagnostic_save") return Promise.resolve(SAVED_PATH);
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

    // Focus initial sur Fermer : Tab revient au premier bouton, Copier.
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
    };
    expect(saved.diagnostic.device_id).toBe(DEVICE_ID);
    expect(typeof saved.version).toBe("string");
    expect(saved.interface.suspended).toBe(false);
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
