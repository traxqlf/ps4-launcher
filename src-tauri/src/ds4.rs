/* Manette DualShock 4 sous Windows : lecture HID directe.
   WebView2 n'expose pas toujours la manette PS4 dans l'API Gamepad tant que
   DS4Windows n'émule pas une manette Xbox. Ici, la manette Sony est lue
   directement (USB, Bluetooth ou adaptateur sans fil) et son état part au
   frontend au format W3C standard. La lecture ne tourne que lorsque le
   launcher est actif : le fil s'arrête dès la mise en veille. */

/// Vrai sur les plateformes où la manette PS4 est lue en HID natif (Windows).
#[tauri::command]
pub fn native_gamepad_supported() -> bool {
    cfg!(target_os = "windows")
}

/// Active ou arrête la lecture HID native (appelé quand le launcher passe en
/// veille ou revient au premier plan). Asynchrone : l'arrêt attend la fin du
/// fil de lecture sans bloquer le fil principal de l'interface.
#[tauri::command]
pub async fn native_gamepad_set_active(app: tauri::AppHandle, active: bool) -> bool {
    set_native_gamepad_active(&app, active)
}

#[cfg(not(target_os = "windows"))]
fn set_native_gamepad_active(_app: &tauri::AppHandle, _active: bool) -> bool {
    false
}

#[cfg(target_os = "windows")]
fn set_native_gamepad_active(app: &tauri::AppHandle, active: bool) -> bool {
    reader::set_active(app, active)
}

/// Batterie de la DualShock 4 lue en HID (0..100), si le lecteur est actif.
#[cfg(target_os = "windows")]
pub(crate) fn battery_level() -> Option<u8> {
    reader::battery_level()
}

/// Interface HID vue par Windows lors du dernier scan (diagnostic).
#[derive(Clone, Debug, Default, serde::Serialize)]
pub struct Ds4InterfaceInfo {
    pub path: String,
    pub vid: Option<u16>,
    pub pid: Option<u16>,
    pub product: String,
    pub usage_page: Option<u16>,
    pub usage: Option<u16>,
    pub input_report_len: Option<u16>,
    pub output_report_len: Option<u16>,
    pub feature_report_len: Option<u16>,
    pub bluetooth: bool,
    pub status: String,
}

/// Photographie complète de la lecture HID de la DualShock 4 (écran F8).
#[derive(Clone, Debug, Default, serde::Serialize)]
pub struct Ds4Diagnostic {
    pub supported: bool,
    pub active: bool,
    pub running: bool,
    pub phase: String,
    pub error: String,
    pub hid_interfaces: usize,
    pub scanning: bool,
    pub candidates: Vec<Ds4InterfaceInfo>,
    pub device_id: String,
    pub device_path: String,
    pub device_bluetooth: bool,
    pub input_report_len: usize,
    pub calibration_report: u8,
    pub calibration_ok: bool,
    pub calibration_attempts: u8,
    pub calibration_error: u32,
    pub reports_total: u64,
    pub reports_parsed: u64,
    pub reports_ignored: u64,
    pub last_report_len: usize,
    pub last_report_id: u8,
    pub last_report_hex: String,
    pub last_report_ok: bool,
    pub last_report_buttons: Vec<usize>,
    pub last_report_axes: Vec<f32>,
    pub last_report_age_ms: Option<u64>,
    pub emitted_states: u64,
    pub battery: Option<u8>,
    pub suspects: Vec<crate::blockers::BlockerProgram>,
    pub hidhide: Option<crate::hidhide::HidHideInfo>,
}

/// Diagnostic en direct de la lecture de la manette (écran F8).
#[tauri::command]
pub fn ds4_diagnostic() -> Ds4Diagnostic {
    diagnostic()
}

/// Bouton « Autoriser PulsePS4 dans HidHide » de l'écran F8 : ajoute
/// pulseps4.exe à la liste blanche du pilote via son API, puis renvoie
/// l'état HidHide relu.
#[tauri::command]
pub fn hidhide_allow_self() -> Result<crate::hidhide::HidHideInfo, String> {
    crate::hidhide::allow_self()
}

#[cfg(target_os = "windows")]
fn diagnostic() -> Ds4Diagnostic {
    reader::diagnostic()
}

#[cfg(not(target_os = "windows"))]
fn diagnostic() -> Ds4Diagnostic {
    Ds4Diagnostic {
        phase: "non pris en charge sur cet OS".to_string(),
        suspects: crate::blockers::running(),
        hidhide: crate::hidhide::status(),
        ..Ds4Diagnostic::default()
    }
}

/// Enregistre le rapport complet préparé par l'interface (diagnostic Rust +
/// état du pont natif) dans `manette-diagnostic.json`, dossier de données de
/// l'app, et renvoie le chemin du fichier.
#[tauri::command]
pub fn ds4_diagnostic_save(app: tauri::AppHandle, report: String) -> Result<String, String> {
    use tauri::Manager;
    let parsed: serde_json::Value =
        serde_json::from_str(&report).map_err(|cause| cause.to_string())?;
    let json = serde_json::to_string_pretty(&parsed).map_err(|cause| cause.to_string())?;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|cause| cause.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|cause| cause.to_string())?;
    let path = dir.join("manette-diagnostic.json");
    std::fs::write(&path, json).map_err(|cause| cause.to_string())?;
    Ok(path.display().to_string())
}

#[cfg(any(target_os = "windows", test))]
mod protocol {
    use serde::Serialize;

    /// Boutons au format W3C standard (+ clic du pavé tactile en 17).
    const PAD_BUTTON_COUNT: usize = 18;
    const PAD_AXES_COUNT: usize = 4;

    /// Chemin HID en texte minuscule (caractères non ASCII remplacés).
    pub fn path_text(path: &[u16]) -> String {
        path.iter()
            .map(|&unit| {
                if unit < 0x80 {
                    (unit as u8).to_ascii_lowercase() as char
                } else {
                    '?'
                }
            })
            .collect()
    }

    /// Vrai si le chemin d'interface HID désigne une connexion Bluetooth :
    /// soit l'énumérateur (BTHENUM / BTHLEDEVICE), soit le service HID
    /// Bluetooth présent dans le chemin (`\\?\hid#{00001124-...}_vid&...`),
    /// qui est la forme réelle d'une DualShock 4 appairée en Bluetooth.
    pub fn is_bluetooth_path(path: &[u16]) -> bool {
        let text = path_text(path);
        text.contains("bthenum")
            || text.contains("bthledevice")
            || text.contains("00001124-0000-1000-8000-00805f9b34fb")
            || text.contains("00001812-0000-1000-8000-00805f9b34fb")
    }

    /// Identifiants constructeur/produit lus dans un chemin HID Windows :
    /// `vid_054c&pid_09cc` (USB) ou `vid&0002054c_pid&09cc` (Bluetooth).
    /// Sert à repérer une interface Sony même quand Windows refuse de
    /// l'ouvrir (occupée, cachée par un pilote).
    pub fn vid_pid_in_path(path: &str) -> Option<(u16, u16)> {
        fn field(text: &str, key: &str) -> Option<u16> {
            let mut rest = text;
            while let Some(pos) = rest.find(key) {
                let after = &rest[pos + key.len()..];
                if let Some(after) = after
                    .strip_prefix('_')
                    .or_else(|| after.strip_prefix('&'))
                {
                    let digits: String = after
                        .chars()
                        .take_while(|unit| unit.is_ascii_hexdigit())
                        .take(8)
                        .collect();
                    let value = match digits.len() {
                        8 => u16::from_str_radix(&digits[4..], 16).ok(),
                        4 => u16::from_str_radix(&digits, 16).ok(),
                        _ => None,
                    };
                    if value.is_some() {
                        return value;
                    }
                }
                rest = &rest[pos + key.len()..];
            }
            None
        }
        let text = path.to_ascii_lowercase();
        Some((field(&text, "vid")?, field(&text, "pid")?))
    }

    /// Explication courte d'un code d'erreur Windows pour le diagnostic.
    pub fn describe_win_error(code: u32) -> &'static str {
        match code {
            2 | 1168 => "périphérique introuvable",
            3 => "chemin introuvable",
            5 => "accès refusé : HidHide ou un autre programme garde la manette",
            31 => "échec du pilote (liaison Bluetooth perdue)",
            32 => "déjà ouverte en exclusif par un autre programme",
            87 => "paramètre refusé par Windows (taille de rapport)",
            121 => "délai dépassé (Bluetooth muet)",
            1167 => "manette déconnectée",
            _ => "code Windows",
        }
    }

    /// Rapport de fonctionnalité de calibrage de la DualShock 4 : 0x05 en
    /// Bluetooth, 0x02 en USB, toujours dans un tampon de 41 octets (comme
    /// DS4Windows). En Bluetooth, sa lecture débloque les rapports complets
    /// 0x11 (78 octets), qui contiennent la batterie.
    pub fn calibration_feature_report(bluetooth: bool) -> (u8, usize) {
        (if bluetooth { 0x05 } else { 0x02 }, 41)
    }

    /// État d'une manette prêt pour le frontend (même forme que Gamepad).
    #[derive(Clone, Debug, PartialEq, Serialize)]
    pub struct NativePadState {
        pub connected: bool,
        pub id: String,
        pub buttons: Vec<f32>,
        pub axes: Vec<f32>,
    }

    /// État du protocole DS4, sans identité ni connexion.
    #[derive(Clone, Debug, PartialEq)]
    pub struct PadReading {
        pub buttons: Vec<f32>,
        pub axes: Vec<f32>,
    }

    impl NativePadState {
        pub fn from_reading(id: String, reading: PadReading) -> Self {
            Self {
                connected: true,
                id,
                buttons: reading.buttons,
                axes: reading.axes,
            }
        }

        pub fn disconnected() -> Self {
            Self {
                connected: false,
                id: String::new(),
                buttons: Vec::new(),
                axes: Vec::new(),
            }
        }
    }

    fn button(byte: u8, mask: u8) -> f32 {
        if byte & mask != 0 {
            1.0
        } else {
            0.0
        }
    }

    /// Stick DS4 : 0 = gauche/haut, 128 = centre, 255 = droite/bas.
    fn axis(value: u8) -> f32 {
        ((f32::from(value) - 128.0) / 127.0).clamp(-1.0, 1.0)
    }

    fn neutral_reading() -> PadReading {
        PadReading {
            buttons: vec![0.0; PAD_BUTTON_COUNT],
            axes: vec![0.0; PAD_AXES_COUNT],
        }
    }

    /// Traduit la partie commune d'un rapport DS4 (sticks, boutons, croix)
    /// dans la disposition W3C standard : 0 Croix, 1 Rond, 2 Carré,
    /// 3 Triangle, 4 L1, 5 R1, 6 L2, 7 R2, 8 Share, 9 Options, 10 L3, 11 R3,
    /// 12..15 croix directionnelle, 16 PS, 17 pavé tactile.
    fn reading_at(state: &[u8]) -> Option<PadReading> {
        if state.len() < 9 {
            return None;
        }
        let sticks = &state[0..4];
        let face_and_dpad = state[4];
        let shoulders = state[5];
        let system = state[6];
        let l2 = f32::from(state[7]) / 255.0;
        let r2 = f32::from(state[8]) / 255.0;
        let mut buttons = vec![0.0f32; PAD_BUTTON_COUNT];
        buttons[0] = button(face_and_dpad, 0x20); // Croix
        buttons[1] = button(face_and_dpad, 0x40); // Rond
        buttons[2] = button(face_and_dpad, 0x10); // Carré
        buttons[3] = button(face_and_dpad, 0x80); // Triangle
        buttons[4] = button(shoulders, 0x01); // L1
        buttons[5] = button(shoulders, 0x02); // R1
        buttons[6] = l2;
        buttons[7] = r2;
        buttons[8] = button(shoulders, 0x10); // Share
        buttons[9] = button(shoulders, 0x20); // Options
        buttons[10] = button(shoulders, 0x40); // L3
        buttons[11] = button(shoulders, 0x80); // R3
        let (up, down, left, right) = match face_and_dpad & 0x0f {
            0 => (true, false, false, false),
            1 => (true, false, false, true),
            2 => (false, false, false, true),
            3 => (false, true, false, true),
            4 => (false, true, false, false),
            5 => (false, true, true, false),
            6 => (false, false, true, false),
            7 => (true, false, true, false),
            _ => (false, false, false, false),
        };
        buttons[12] = if up { 1.0 } else { 0.0 };
        buttons[13] = if down { 1.0 } else { 0.0 };
        buttons[14] = if left { 1.0 } else { 0.0 };
        buttons[15] = if right { 1.0 } else { 0.0 };
        buttons[16] = button(system, 0x01); // PS
        buttons[17] = button(system, 0x02); // Pavé tactile
        let axes = sticks.iter().map(|&value| axis(value)).collect();
        Some(PadReading { buttons, axes })
    }

    /// Rapport d'entrée DualShock 4 : USB 0x01 (64 octets), Bluetooth court
    /// 0x01 (10 octets ou complété par Windows) et Bluetooth complet 0x11
    /// (78 octets, état décalé de 2 octets). `adapter` : adaptateur sans fil
    /// Sony, qui envoie un rapport neutre quand aucune manette n'est appairée.
    pub fn parse_ds4_report(report: &[u8], adapter: bool) -> Option<PadReading> {
        let start = match report.first().copied()? {
            0x01 if report.len() == 64 && adapter && report[31] & 0x04 != 0 => {
                return Some(neutral_reading());
            }
            0x01 if report.len() >= 10 => 1,
            0x11 if report.len() >= 78 => 3,
            _ => return None,
        };
        reading_at(report.get(start..start + 9)?)
    }

    /// Niveau de batterie (0..100) quand le rapport en contient un : octet 30
    /// du rapport USB 0x01 (64 octets) et octet 32 du rapport Bluetooth
    /// complet 0x11. Les 4 bits bas donnent le niveau 0..10, le bit 4 signale
    /// le câble USB branché (charge pleine, comme une manette filaire).
    pub fn parse_ds4_battery(report: &[u8]) -> Option<u8> {
        let offset = match report.first().copied()? {
            0x01 if report.len() == 64 => 30,
            0x11 if report.len() >= 78 => 32,
            _ => return None,
        };
        let value = report[offset];
        if value & 0x10 != 0 {
            return Some(100);
        }
        Some((value & 0x0f).min(10) * 10)
    }

    /// Vrai si l'état a assez changé pour valoir un envoi au frontend : les
    /// micro-variations au repos des sticks et des gâchettes sont ignorées.
    pub fn states_differ(a: &NativePadState, b: &NativePadState) -> bool {
        const EPSILON: f32 = 0.02;
        if a.connected != b.connected || a.id != b.id {
            return true;
        }
        if a.buttons.len() != b.buttons.len() || a.axes.len() != b.axes.len() {
            return true;
        }
        a.buttons
            .iter()
            .zip(&b.buttons)
            .any(|(x, y)| (x - y).abs() >= EPSILON)
            || a.axes
                .iter()
                .zip(&b.axes)
                .any(|(x, y)| (x - y).abs() >= EPSILON)
    }
}

#[cfg(target_os = "windows")]
mod reader {
    use super::protocol::{
        calibration_feature_report, describe_win_error, is_bluetooth_path, parse_ds4_battery,
        parse_ds4_report, path_text, states_differ, vid_pid_in_path, NativePadState,
    };
    use super::{Ds4Diagnostic, Ds4InterfaceInfo};
    use std::mem::size_of;
    use std::ptr;
    use std::sync::atomic::{AtomicU8, Ordering};
    use std::sync::Mutex;
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter};
    use winapi::shared::hidclass::GUID_DEVINTERFACE_HID;
    use winapi::shared::hidpi::{HidP_GetCaps, HIDP_CAPS, HIDP_STATUS_SUCCESS};
    use winapi::shared::hidsdi::{
        HidD_FreePreparsedData, HidD_GetAttributes, HidD_GetFeature, HidD_GetPreparsedData,
        HidD_GetProductString, HidD_SetNumInputBuffers, HIDD_ATTRIBUTES,
    };
    use winapi::shared::hidusage::{
        HID_USAGE_GENERIC_GAMEPAD, HID_USAGE_GENERIC_JOYSTICK, HID_USAGE_PAGE_GENERIC,
    };
    use winapi::shared::minwindef::{DWORD, FALSE, LPVOID, TRUE};
    use winapi::shared::winerror::{ERROR_IO_INCOMPLETE, ERROR_IO_PENDING, WAIT_TIMEOUT};
    use winapi::um::errhandlingapi::GetLastError;
    use winapi::um::fileapi::{CreateFileW, ReadFile, OPEN_EXISTING};
    use winapi::um::handleapi::{CloseHandle, INVALID_HANDLE_VALUE};
    use winapi::um::ioapiset::{CancelIoEx, GetOverlappedResult};
    use winapi::um::minwinbase::OVERLAPPED;
    use winapi::um::setupapi::{
        SetupDiDestroyDeviceInfoList, SetupDiEnumDeviceInterfaces, SetupDiGetClassDevsW,
        SetupDiGetDeviceInterfaceDetailW, DIGCF_DEVICEINTERFACE, DIGCF_PRESENT,
        SP_DEVICE_INTERFACE_DATA, SP_DEVICE_INTERFACE_DETAIL_DATA_W,
    };
    use winapi::um::synchapi::{
        CreateEventW, ResetEvent, SetEvent, WaitForMultipleObjects, WaitForSingleObject,
    };
    use winapi::um::winbase::{FILE_FLAG_OVERLAPPED, WAIT_OBJECT_0};
    use winapi::um::winnt::{
        FILE_SHARE_READ, FILE_SHARE_WRITE, GENERIC_READ, GENERIC_WRITE, HANDLE,
    };

    /// Identifiant Sony et produits DualShock 4 pris en charge.
    const SONY_VENDOR_ID: u16 = 0x054c;
    /// DualShock 4 v1, v2 et adaptateur USB sans fil.
    const DS4_PRODUCT_IDS: [u16; 3] = [0x05c4, 0x09cc, 0x0ba0];
    const DS4_ADAPTER_PRODUCT_ID: u16 = 0x0ba0;
    const NATIVE_PAD_EVENT: &str = "native-gamepad";
    /// Cadence maximale des envois au frontend (un rapport DS4 arrive à 250 Hz
    /// en USB) : les changements rapides sont regroupés, sans retard visible.
    const EMIT_EVERY: Duration = Duration::from_millis(8);
    const SCAN_INTERVAL_MS: u32 = 500;
    /// Tranche d'attente d'un rapport : réagit vite à l'arrêt du lecteur.
    const READ_TIMEOUT_MS: u32 = 250;
    /// Inactivité avant de vérifier que la manette est toujours là (au repos,
    /// une DualShock 4 n'envoie plus de rapport). La lecture en attente n'est
    /// annulée qu'à ce moment-là, jamais à chaque tranche d'attente.
    const IDLE_PROBE_AFTER: Duration = Duration::from_secs(2);
    /// Pause après une déconnexion avant de rescanner, pour ne jamais boucler
    /// à vide si Windows laisse l'interface un instant dans sa liste.
    const RECONNECT_DELAY_MS: u32 = 100;
    const DEFAULT_PRODUCT_NAME: &str = "Wireless Controller";
    const BATTERY_UNKNOWN: u8 = u8::MAX;

    struct ReaderHandle {
        stop_event: usize,
        join: JoinHandle<()>,
    }

    static READER: Mutex<Option<ReaderHandle>> = Mutex::new(None);
    /// Dernier niveau de batterie reçu de la manette lue en HID.
    static BATTERY: AtomicU8 = AtomicU8::new(BATTERY_UNKNOWN);
    /// Interfaces HID déjà reconnues comme n'étant pas la manette : elles ne
    /// sont plus rouvertes tant que Windows les liste.
    static IGNORED_PATHS: Mutex<Vec<Vec<u16>>> = Mutex::new(Vec::new());

    /// État du lecteur pour l'écran de diagnostic (mis à jour par le fil HID).
    struct DiagState {
        active: bool,
        running: bool,
        phase: &'static str,
        error: String,
        hid_interfaces: usize,
        scanning: bool,
        candidates: Vec<Ds4InterfaceInfo>,
        device_id: String,
        device_path: String,
        device_bluetooth: bool,
        input_report_len: usize,
        calibration_report: u8,
        calibration_ok: bool,
        calibration_attempts: u8,
        calibration_error: u32,
        reports_total: u64,
        reports_parsed: u64,
        reports_ignored: u64,
        last_report_len: usize,
        last_report_id: u8,
        last_report_hex: String,
        last_report_ok: bool,
        last_report_buttons: Vec<usize>,
        last_report_axes: Vec<f32>,
        last_report_at: Option<Instant>,
        emitted_states: u64,
    }

    const DIAG_IDLE: DiagState = DiagState {
        active: false,
        running: false,
        phase: "arrêté",
        error: String::new(),
        hid_interfaces: 0,
        scanning: false,
        candidates: Vec::new(),
        device_id: String::new(),
        device_path: String::new(),
        device_bluetooth: false,
        input_report_len: 0,
        calibration_report: 0,
        calibration_ok: false,
        calibration_attempts: 0,
        calibration_error: 0,
        reports_total: 0,
        reports_parsed: 0,
        reports_ignored: 0,
        last_report_len: 0,
        last_report_id: 0,
        last_report_hex: String::new(),
        last_report_ok: false,
        last_report_buttons: Vec::new(),
        last_report_axes: Vec::new(),
        last_report_at: None,
        emitted_states: 0,
    };
    static DIAG: Mutex<DiagState> = Mutex::new(DIAG_IDLE);

    fn with_diag<R>(update: impl FnOnce(&mut DiagState) -> R) -> R {
        match DIAG.lock() {
            Ok(mut guard) => update(&mut guard),
            Err(poisoned) => update(&mut poisoned.into_inner()),
        }
    }

    fn reset_connection_diag(diag: &mut DiagState) {
        diag.device_id.clear();
        diag.device_path.clear();
        diag.device_bluetooth = false;
        diag.input_report_len = 0;
        diag.calibration_report = 0;
        diag.calibration_ok = false;
        diag.calibration_attempts = 0;
        diag.calibration_error = 0;
        diag.reports_total = 0;
        diag.reports_parsed = 0;
        diag.reports_ignored = 0;
        diag.last_report_len = 0;
        diag.last_report_id = 0;
        diag.last_report_hex.clear();
        diag.last_report_ok = false;
        diag.last_report_buttons.clear();
        diag.last_report_axes.clear();
        diag.last_report_at = None;
        diag.emitted_states = 0;
    }

    pub(super) fn diagnostic() -> Ds4Diagnostic {
        fn build(
            guard: &mut DiagState,
            suspects: Vec<crate::blockers::BlockerProgram>,
            hidhide: Option<crate::hidhide::HidHideInfo>,
        ) -> Ds4Diagnostic {
            Ds4Diagnostic {
                supported: true,
                active: guard.active,
                running: guard.running,
                phase: guard.phase.to_string(),
                error: guard.error.clone(),
                hid_interfaces: guard.hid_interfaces,
                scanning: guard.scanning,
                candidates: guard.candidates.clone(),
                device_id: guard.device_id.clone(),
                device_path: guard.device_path.clone(),
                device_bluetooth: guard.device_bluetooth,
                input_report_len: guard.input_report_len,
                calibration_report: guard.calibration_report,
                calibration_ok: guard.calibration_ok,
                calibration_attempts: guard.calibration_attempts,
                calibration_error: guard.calibration_error,
                reports_total: guard.reports_total,
                reports_parsed: guard.reports_parsed,
                reports_ignored: guard.reports_ignored,
                last_report_len: guard.last_report_len,
                last_report_id: guard.last_report_id,
                last_report_hex: guard.last_report_hex.clone(),
                last_report_ok: guard.last_report_ok,
                last_report_buttons: guard.last_report_buttons.clone(),
                last_report_axes: guard.last_report_axes.clone(),
                last_report_age_ms: guard
                    .last_report_at
                    .map(|at| at.elapsed().as_millis() as u64),
                emitted_states: guard.emitted_states,
                battery: battery_level(),
                suspects,
                hidhide,
            }
        }
        // Lus avant de verrouiller DIAG : le fil de lecture n'attend jamais
        // une requête au pilote HidHide ni la table des processus.
        let suspects = crate::blockers::running();
        let hidhide = crate::hidhide::status();
        match DIAG.lock() {
            Ok(mut guard) => build(&mut guard, suspects, hidhide),
            Err(poisoned) => build(&mut poisoned.into_inner(), suspects, hidhide),
        }
    }

    struct Ds4Device {
        handle: HANDLE,
        path: Vec<u16>,
        id: String,
        product_id: u16,
        adapter: bool,
        report_len: usize,
    }

    pub(super) fn battery_level() -> Option<u8> {
        let value = BATTERY.load(Ordering::Relaxed);
        (value != BATTERY_UNKNOWN).then_some(value)
    }

    pub(super) fn set_active(app: &AppHandle, active: bool) -> bool {
        let mut slot = match READER.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        if !active {
            if let Some(reader) = slot.take() {
                unsafe { SetEvent(reader.stop_event as HANDLE) };
                let _ = reader.join.join();
                unsafe { CloseHandle(reader.stop_event as HANDLE) };
                BATTERY.store(BATTERY_UNKNOWN, Ordering::Relaxed);
            }
            with_diag(|diag| {
                diag.active = false;
                diag.running = false;
                diag.scanning = false;
                diag.phase = "arrêté";
            });
            return false;
        }
        if slot
            .as_ref()
            .is_some_and(|reader| !reader.join.is_finished())
        {
            with_diag(|diag| {
                diag.active = true;
                diag.running = true;
            });
            return true;
        }
        if let Some(finished) = slot.take() {
            let _ = finished.join.join();
            unsafe { CloseHandle(finished.stop_event as HANDLE) };
        }
        let stop_event = unsafe { CreateEventW(ptr::null_mut(), TRUE, FALSE, ptr::null()) };
        if stop_event.is_null() {
            with_diag(|diag| {
                diag.active = true;
                diag.running = false;
                diag.phase = "erreur";
                diag.error = "CreateEvent a échoué au démarrage du lecteur".to_string();
            });
            return false;
        }
        let stop_event_addr = stop_event as usize;
        let app_handle = app.clone();
        match thread::Builder::new()
            .name("pulseps4-ds4".to_string())
            .spawn(move || reader_loop(app_handle, stop_event_addr))
        {
            Ok(join) => {
                *slot = Some(ReaderHandle {
                    stop_event: stop_event_addr,
                    join,
                });
                with_diag(|diag| {
                    diag.active = true;
                    diag.running = true;
                    diag.phase = "recherche";
                    diag.error.clear();
                });
                true
            }
            Err(cause) => {
                eprintln!("[manette] fil de lecture DS4 impossible: {cause}");
                unsafe { CloseHandle(stop_event) };
                with_diag(|diag| {
                    diag.active = true;
                    diag.running = false;
                    diag.phase = "erreur";
                    diag.error = format!("fil de lecture impossible : {cause}");
                });
                false
            }
        }
    }

    fn stop_requested(stop: HANDLE) -> bool {
        unsafe { WaitForSingleObject(stop, 0) == WAIT_OBJECT_0 }
    }

    fn wait_stop(stop: HANDLE, millis: u32) {
        unsafe {
            WaitForSingleObject(stop, millis);
        }
    }

    fn emit(app: &AppHandle, state: &NativePadState) {
        let _ = app.emit(NATIVE_PAD_EVENT, state);
    }

    fn reader_loop(app: AppHandle, stop_event: usize) {
        let stop = stop_event as HANDLE;
        with_diag(|diag| {
            diag.running = true;
            diag.phase = "recherche";
            reset_connection_diag(diag);
        });
        loop {
            if stop_requested(stop) {
                with_diag(|diag| {
                    diag.running = false;
                    diag.phase = "arrêté";
                });
                return;
            }
            match find_ds4() {
                Some(device) => {
                    let stopped = read_reports(&app, stop, &device);
                    close_device(&device);
                    BATTERY.store(BATTERY_UNKNOWN, Ordering::Relaxed);
                    // À l'arrêt (veille du launcher), le frontend a déjà
                    // oublié la manette : aucun envoi, le fil sort aussitôt.
                    if stopped {
                        with_diag(|diag| {
                            diag.running = false;
                            diag.phase = "arrêté";
                        });
                        return;
                    }
                    emit(&app, &NativePadState::disconnected());
                    with_diag(|diag| {
                        reset_connection_diag(diag);
                        diag.phase = "recherche";
                    });
                    wait_stop(stop, RECONNECT_DELAY_MS);
                }
                None => {
                    with_diag(|diag| {
                        diag.phase = "recherche";
                    });
                    wait_stop(stop, SCAN_INTERVAL_MS);
                }
            }
        }
    }

    enum ReadStep {
        Report(usize),
        Continue,
        Disconnected,
        Stopped,
    }

    /// Annule la lecture en attente et attend sa fin réelle : le tampon et la
    /// structure OVERLAPPED ne doivent plus être touchés par le noyau après
    /// cette fonction. Renvoie le nombre d'octets si un rapport était déjà
    /// arrivé avant l'annulation.
    fn cancel_pending(handle: HANDLE, overlapped: &mut OVERLAPPED) -> Option<usize> {
        unsafe {
            CancelIoEx(handle, overlapped);
            let mut bytes: DWORD = 0;
            if GetOverlappedResult(handle, overlapped, &mut bytes, TRUE) != 0 {
                Some(bytes as usize)
            } else {
                None
            }
        }
    }

    /// Vérifie que la manette est toujours branchée en rouvrant son interface
    /// (VID/PID identiques). Une annulation de lecture n'est jamais prise pour
    /// une déconnexion : seule la disparition réelle de l'interface compte.
    fn device_alive(device: &Ds4Device) -> bool {
        let query = open_device(&device.path, GENERIC_READ, 0);
        if !valid_handle(query) {
            return false;
        }
        let mut attributes: HIDD_ATTRIBUTES = unsafe { std::mem::zeroed() };
        attributes.Size = size_of::<HIDD_ATTRIBUTES>() as DWORD;
        let ok = unsafe { HidD_GetAttributes(query, &mut attributes) } != 0;
        unsafe { CloseHandle(query) };
        ok && attributes.VendorID == SONY_VENDOR_ID && attributes.ProductID == device.product_id
    }

    /// Démarre une lecture HID. `Ok(None)` : lecture en attente ;
    /// `Ok(Some(n))` : terminée immédiatement avec `n` octets ; `Err(code)` :
    /// échec immédiat.
    fn begin_read(
        device: &Ds4Device,
        read_event: HANDLE,
        overlapped: &mut OVERLAPPED,
        buffer: &mut [u8],
    ) -> Result<Option<usize>, DWORD> {
        unsafe {
            ResetEvent(read_event);
            *overlapped = std::mem::zeroed();
            overlapped.hEvent = read_event;
        }
        let mut bytes: DWORD = 0;
        let ok = unsafe {
            ReadFile(
                device.handle,
                buffer.as_mut_ptr() as LPVOID,
                buffer.len() as DWORD,
                &mut bytes,
                overlapped,
            )
        };
        if ok != 0 {
            return Ok(Some(bytes as usize));
        }
        let error = unsafe { GetLastError() };
        if error == ERROR_IO_PENDING {
            Ok(None)
        } else {
            Err(error)
        }
    }

    /// Une étape de lecture : attend un rapport sur l'événement HID, et
    /// n'annule la lecture qu'après une longue inactivité pour vérifier que
    /// la manette est toujours là. Une lecture Bluetooth reste donc en attente
    /// sans être relancée sans cesse, et aucune annulation n'est prise pour
    /// une déconnexion.
    fn next_read(
        device: &Ds4Device,
        stop: HANDLE,
        read_event: HANDLE,
        overlapped: &mut OVERLAPPED,
        buffer: &mut [u8],
        pending: &mut bool,
        started: &mut Instant,
    ) -> ReadStep {
        if !*pending {
            match begin_read(device, read_event, overlapped, buffer) {
                Ok(Some(0)) => {
                    return if stop_requested(stop) {
                        ReadStep::Stopped
                    } else {
                        ReadStep::Disconnected
                    };
                }
                Ok(Some(bytes)) => return ReadStep::Report(bytes),
                Ok(None) => {
                    *pending = true;
                    *started = Instant::now();
                }
                // Échec immédiat de ReadFile (hors attente) : la manette n'est
                // plus joignable. Le scan suivant la retrouvera si elle revient.
                Err(code) => {
                    with_diag(|diag| {
                        diag.error = format!(
                            "ReadFile a échoué : code {code} ({})",
                            describe_win_error(code)
                        );
                    });
                    return if stop_requested(stop) {
                        ReadStep::Stopped
                    } else {
                        ReadStep::Disconnected
                    };
                }
            }
        }

        let events = [read_event, stop];
        let wait = unsafe {
            WaitForMultipleObjects(
                events.len() as DWORD,
                events.as_ptr(),
                FALSE,
                READ_TIMEOUT_MS,
            )
        };

        if wait == WAIT_OBJECT_0 + 1 {
            // Arrêt demandé : annuler et récolter la lecture en attente.
            cancel_pending(device.handle, overlapped);
            *pending = false;
            return ReadStep::Stopped;
        }

        if wait == WAIT_OBJECT_0 {
            let mut bytes: DWORD = 0;
            let ok = unsafe { GetOverlappedResult(device.handle, overlapped, &mut bytes, FALSE) };
            if ok == 0 {
                let error = unsafe { GetLastError() };
                if error == ERROR_IO_INCOMPLETE {
                    // Toujours en cours : continuer à attendre sans relancer.
                    *pending = true;
                    return ReadStep::Continue;
                }
                *pending = false;
                // Erreur de lecture (manette partie, pile Bluetooth, etc.).
                // La lecture n'a pas été annulée par nous : c'est une vraie
                // perte de la manette.
                with_diag(|diag| {
                    diag.error = format!(
                        "lecture interrompue : code {error} ({})",
                        describe_win_error(error)
                    );
                });
                return if stop_requested(stop) {
                    ReadStep::Stopped
                } else {
                    ReadStep::Disconnected
                };
            }
            *pending = false;
            if bytes == 0 {
                with_diag(|diag| {
                    diag.error = "lecture vide : la manette s'est déconnectée".to_string();
                });
                return if stop_requested(stop) {
                    ReadStep::Stopped
                } else {
                    ReadStep::Disconnected
                };
            }
            return ReadStep::Report(bytes as usize);
        }

        if wait == WAIT_TIMEOUT {
            if started.elapsed() < IDLE_PROBE_AFTER {
                return ReadStep::Continue;
            }
            // Manette silencieuse depuis longtemps : annuler la lecture pour
            // vérifier qu'elle est toujours là. Si un rapport est arrivé juste
            // avant l'annulation, il est récupéré et traité.
            if let Some(bytes) = cancel_pending(device.handle, overlapped) {
                *pending = false;
                if bytes > 0 {
                    return ReadStep::Report(bytes);
                }
                return if device_alive(device) {
                    ReadStep::Continue
                } else {
                    ReadStep::Disconnected
                };
            }
            *pending = false;
            if stop_requested(stop) {
                return ReadStep::Stopped;
            }
            return if device_alive(device) {
                ReadStep::Continue
            } else {
                ReadStep::Disconnected
            };
        }

        // WAIT_FAILED ou valeur inattendue : ne pas laisser une lecture
        // orpheline derrière soi.
        let code = unsafe { GetLastError() };
        with_diag(|diag| {
            diag.error = format!(
                "attente HID échouée : code {code} ({})",
                describe_win_error(code)
            );
        });
        cancel_pending(device.handle, overlapped);
        *pending = false;
        if stop_requested(stop) {
            ReadStep::Stopped
        } else if device_alive(device) {
            ReadStep::Continue
        } else {
            ReadStep::Disconnected
        }
    }

    /// Lit les rapports de la manette jusqu'à sa déconnexion (faux) ou la mise
    /// en veille du launcher (vrai). Attend les rapports sur l'événement HID et
    /// le réveil sur l'événement d'arrêt : aucun cycle de polling.
    fn read_reports(app: &AppHandle, stop: HANDLE, device: &Ds4Device) -> bool {
        let read_event = unsafe { CreateEventW(ptr::null_mut(), TRUE, FALSE, ptr::null()) };
        if read_event.is_null() {
            with_diag(|diag| {
                diag.error = "CreateEvent a échoué pour la lecture".to_string();
            });
            return false;
        }
        let mut buffer = vec![0u8; device.report_len.max(64)];
        let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
        let mut pending = false;
        let mut started = Instant::now();
        let mut last_sent: Option<NativePadState> = None;
        let mut last_emit = Instant::now()
            .checked_sub(EMIT_EVERY)
            .unwrap_or_else(Instant::now);
        let stopped = loop {
            if stop_requested(stop) {
                if pending {
                    cancel_pending(device.handle, &mut overlapped);
                }
                break true;
            }
            match next_read(
                device,
                stop,
                read_event,
                &mut overlapped,
                &mut buffer,
                &mut pending,
                &mut started,
            ) {
                ReadStep::Stopped => break true,
                ReadStep::Disconnected => {
                    if pending {
                        cancel_pending(device.handle, &mut overlapped);
                    }
                    break false;
                }
                ReadStep::Continue => continue,
                ReadStep::Report(bytes) => {
                    let length = bytes.min(buffer.len());
                    if length == 0 {
                        continue;
                    }
                    let report = &buffer[..length];
                    if let Some(level) = parse_ds4_battery(report) {
                        BATTERY.store(level, Ordering::Relaxed);
                    }
                    let reading = parse_ds4_report(report, device.adapter);
                    let mut hex = String::new();
                    for byte in &report[..length.min(12)] {
                        if !hex.is_empty() {
                            hex.push(' ');
                        }
                        hex.push_str(&format!("{byte:02x}"));
                    }
                    with_diag(|diag| {
                        diag.reports_total += 1;
                        diag.last_report_len = bytes;
                        diag.last_report_id = report[0];
                        diag.last_report_hex = hex;
                        diag.last_report_ok = reading.is_some();
                        diag.last_report_at = Some(Instant::now());
                        if let Some(reading) = &reading {
                            diag.reports_parsed += 1;
                            diag.last_report_buttons = reading
                                .buttons
                                .iter()
                                .enumerate()
                                .filter(|(_, value)| **value > 0.5)
                                .map(|(index, _)| index)
                                .collect();
                            diag.last_report_axes = reading.axes.clone();
                        } else {
                            diag.reports_ignored += 1;
                            diag.last_report_buttons.clear();
                            diag.last_report_axes.clear();
                        }
                    });
                    let Some(reading) = reading else {
                        continue;
                    };
                    let state = NativePadState::from_reading(device.id.clone(), reading);
                    let changed = last_sent
                        .as_ref()
                        .is_none_or(|previous| states_differ(previous, &state));
                    if changed && last_emit.elapsed() >= EMIT_EVERY {
                        emit(app, &state);
                        with_diag(|diag| diag.emitted_states += 1);
                        last_sent = Some(state);
                        last_emit = Instant::now();
                    }
                }
            }
        };
        unsafe { CloseHandle(read_event) };
        stopped
    }

    fn close_device(device: &Ds4Device) {
        unsafe { CloseHandle(device.handle) };
    }

    fn wide_to_string(wide: &[u16]) -> String {
        let end = wide.iter().position(|&c| c == 0).unwrap_or(wide.len());
        String::from_utf16_lossy(&wide[..end]).trim().to_string()
    }

    fn open_device(path: &[u16], desired_access: DWORD, flags: DWORD) -> HANDLE {
        unsafe {
            CreateFileW(
                path.as_ptr(),
                desired_access,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                ptr::null_mut(),
                OPEN_EXISTING,
                flags,
                ptr::null_mut(),
            )
        }
    }

    fn valid_handle(handle: HANDLE) -> bool {
        !handle.is_null() && handle != INVALID_HANDLE_VALUE
    }

    struct DeviceCaps {
        /// Collection « Game Pad » (ou « Joystick ») de la manette : écarte
        /// les autres interfaces HID du contrôleur (audio, micro, etc.).
        gamepad: bool,
        usage_page: u16,
        usage: u16,
        input_report_len: usize,
        output_report_len: u16,
        feature_report_len: u16,
    }

    fn device_caps(handle: HANDLE) -> Option<DeviceCaps> {
        unsafe {
            let mut preparsed = ptr::null_mut();
            if HidD_GetPreparsedData(handle, &mut preparsed) == 0 {
                return None;
            }
            let mut caps: HIDP_CAPS = std::mem::zeroed();
            let status = HidP_GetCaps(preparsed, &mut caps);
            HidD_FreePreparsedData(preparsed);
            if status != HIDP_STATUS_SUCCESS {
                return None;
            }
            let gamepad = caps.UsagePage == HID_USAGE_PAGE_GENERIC
                && (caps.Usage == HID_USAGE_GENERIC_GAMEPAD
                    || caps.Usage == HID_USAGE_GENERIC_JOYSTICK);
            Some(DeviceCaps {
                gamepad,
                usage_page: caps.UsagePage,
                usage: caps.Usage,
                input_report_len: usize::from(caps.InputReportByteLength),
                output_report_len: caps.OutputReportByteLength,
                feature_report_len: caps.FeatureReportByteLength,
            })
        }
    }

    /// Résultat de la demande de rapport de calibrage (visible au diagnostic).
    struct CalibrationOutcome {
        id: u8,
        attempts: u8,
        ok: bool,
        error: u32,
    }

    /// Demande le rapport de fonctionnalité de calibrage une fois la manette
    /// ouverte : 0x05 en Bluetooth, 0x02 en USB (tampon de 41 octets). En
    /// Bluetooth, la DualShock 4 n'envoie que le rapport court 0x01, sans
    /// batterie, tant que personne ne l'a demandé ; après cette lecture elle
    /// envoie le rapport complet 0x11 (78 octets), qui contient la batterie.
    /// En USB, la lecture est sans effet. Un échec est ignoré : le rapport
    /// court reste lu normalement.
    fn request_full_reports(handle: HANDLE, bluetooth: bool) -> CalibrationOutcome {
        let (id, len) = calibration_feature_report(bluetooth);
        // En Bluetooth, la manette peut refuser la première lecture (radio
        // occupée) : quelques essais, comme DS4Windows, avant d'abandonner.
        let attempts: u8 = if bluetooth { 5 } else { 1 };
        let mut error: u32 = 0;
        for attempt in 1..=attempts {
            let mut report = vec![0u8; len];
            report[0] = id;
            let ok = unsafe {
                HidD_GetFeature(handle, report.as_mut_ptr() as LPVOID, report.len() as DWORD)
            } != 0;
            if ok {
                return CalibrationOutcome {
                    id,
                    attempts: attempt,
                    ok: true,
                    error: 0,
                };
            }
            error = unsafe { GetLastError() };
            if attempt < attempts {
                thread::sleep(Duration::from_millis(20));
            }
        }
        eprintln!(
            "[manette] rapport de calibrage 0x{id:02x} refusé : lecture en mode rapport court"
        );
        CalibrationOutcome {
            id,
            attempts,
            ok: false,
            error,
        }
    }

    fn product_name(handle: HANDLE) -> String {
        // Tampon large (128 caractères UTF-16), comme hidapi : le nom est
        // purement cosmétique, un échec retombe sur le nom par défaut.
        let mut buffer = [0u16; 128];
        let ok = unsafe {
            HidD_GetProductString(
                handle,
                buffer.as_mut_ptr() as LPVOID,
                (buffer.len() * size_of::<u16>()) as DWORD,
            ) != 0
        };
        if ok {
            let name = wide_to_string(&buffer);
            if !name.is_empty() {
                return name;
            }
        }
        DEFAULT_PRODUCT_NAME.to_string()
    }

    fn hid_interface_paths() -> Vec<Vec<u16>> {
        let mut paths = Vec::new();
        unsafe {
            let info = SetupDiGetClassDevsW(
                &GUID_DEVINTERFACE_HID,
                ptr::null(),
                ptr::null_mut(),
                DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
            );
            if !valid_handle(info) {
                return paths;
            }
            let mut index: DWORD = 0;
            loop {
                let mut interface: SP_DEVICE_INTERFACE_DATA = std::mem::zeroed();
                interface.cbSize = size_of::<SP_DEVICE_INTERFACE_DATA>() as DWORD;
                if SetupDiEnumDeviceInterfaces(
                    info,
                    ptr::null_mut(),
                    &GUID_DEVINTERFACE_HID,
                    index,
                    &mut interface,
                ) == 0
                {
                    break;
                }
                index += 1;
                let mut required: DWORD = 0;
                SetupDiGetDeviceInterfaceDetailW(
                    info,
                    &mut interface,
                    ptr::null_mut(),
                    0,
                    &mut required,
                    ptr::null_mut(),
                );
                if required == 0 {
                    continue;
                }
                // Tampon aligné pour SP_DEVICE_INTERFACE_DETAIL_DATA_W : le
                // chemin commence après le DWORD cbSize (4 octets), aussi bien
                // en 32 bits (structure compactée) qu'en 64 bits.
                let words = (required as usize).div_ceil(size_of::<u64>()) + 1;
                let mut storage: Vec<u64> = vec![0; words];
                let detail = storage.as_mut_ptr() as *mut SP_DEVICE_INTERFACE_DETAIL_DATA_W;
                ptr::write(
                    &mut (*detail).cbSize,
                    size_of::<SP_DEVICE_INTERFACE_DETAIL_DATA_W>() as DWORD,
                );
                if SetupDiGetDeviceInterfaceDetailW(
                    info,
                    &mut interface,
                    detail,
                    required,
                    ptr::null_mut(),
                    ptr::null_mut(),
                ) == 0
                {
                    continue;
                }
                let path_ptr = (detail as *const u16).add(2);
                let mut length = 0usize;
                while *path_ptr.add(length) != 0 {
                    length += 1;
                }
                paths.push(std::slice::from_raw_parts(path_ptr, length + 1).to_vec());
            }
            SetupDiDestroyDeviceInfoList(info);
        }
        paths
    }

    fn path_string(path: &[u16]) -> String {
        String::from_utf16_lossy(path)
            .trim_end_matches('\0')
            .to_string()
    }

    fn find_ds4() -> Option<Ds4Device> {
        let paths = hid_interface_paths();
        let total = paths.len();
        let mut candidates: Vec<Ds4InterfaceInfo> = Vec::new();
        with_diag(|diag| {
            diag.hid_interfaces = total;
            // Le scan est marqué en cours sans effacer la liste précédente :
            // un calibrage Bluetooth lent ne fait jamais clignoter un écran
            // vide ni le message « aucune interface Sony ».
            diag.scanning = true;
        });
        let mut ignored = match IGNORED_PATHS.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        // Une interface disparue (débranchement) pourra être relue si un
        // périphérique réapparaît au même chemin.
        ignored.retain(|path| paths.iter().any(|candidate| candidate == path));
        for path in paths {
            let text = path_text(&path);
            let path_vid_pid = vid_pid_in_path(&text);
            let sony_path = path_vid_pid.is_some_and(|(vid, _)| vid == SONY_VENDOR_ID);
            let base_info = || Ds4InterfaceInfo {
                path: path_string(&path),
                vid: path_vid_pid.map(|(vid, _)| vid),
                pid: path_vid_pid.map(|(_, pid)| pid),
                bluetooth: is_bluetooth_path(&path),
                ..Ds4InterfaceInfo::default()
            };
            if ignored.iter().any(|known| known == &path) {
                continue;
            }
            let query = open_device(&path, GENERIC_READ, 0);
            if !valid_handle(query) {
                let code = unsafe { GetLastError() };
                if sony_path {
                    // Interface Sony repérée par son chemin mais impossible à
                    // ouvrir : cachée (HidHide), tenue par un autre programme
                    // ou pas encore prête. Visible dans le diagnostic.
                    let mut info = base_info();
                    info.status = format!(
                        "ouverture impossible : code {code} ({})",
                        describe_win_error(code)
                    );
                    candidates.push(info);
                }
                continue;
            }
            let mut attributes: HIDD_ATTRIBUTES = unsafe { std::mem::zeroed() };
            attributes.Size = size_of::<HIDD_ATTRIBUTES>() as DWORD;
            let attributes_ok = unsafe { HidD_GetAttributes(query, &mut attributes) } != 0;
            if !attributes_ok {
                unsafe { CloseHandle(query) };
                if sony_path {
                    let mut info = base_info();
                    info.status = "attributs HID illisibles".to_string();
                    candidates.push(info);
                }
                continue;
            }
            let is_sony_ds4 = attributes.VendorID == SONY_VENDOR_ID
                && DS4_PRODUCT_IDS.contains(&attributes.ProductID);
            if !is_sony_ds4 {
                if attributes.VendorID == SONY_VENDOR_ID {
                    // Autre produit Sony (DualSense, accessoire) : listé pour
                    // le diagnostic, sans être lu. Le nom se lit avant de
                    // fermer la poignée.
                    let mut info = base_info();
                    info.product = product_name(query);
                    unsafe { CloseHandle(query) };
                    info.status =
                        "produit Sony hors DualShock 4 (PID non pris en charge)".to_string();
                    candidates.push(info);
                } else {
                    unsafe { CloseHandle(query) };
                    ignored.push(path);
                }
                continue;
            }
            let Some(caps) = device_caps(query) else {
                unsafe { CloseHandle(query) };
                let mut info = base_info();
                info.status = "description HID illisible".to_string();
                candidates.push(info);
                continue;
            };
            let mut info = base_info();
            info.vid = Some(attributes.VendorID);
            info.pid = Some(attributes.ProductID);
            info.product = product_name(query);
            info.usage_page = Some(caps.usage_page);
            info.usage = Some(caps.usage);
            info.input_report_len = Some(caps.input_report_len.min(usize::from(u16::MAX)) as u16);
            info.output_report_len = Some(caps.output_report_len);
            info.feature_report_len = Some(caps.feature_report_len);
            if !caps.gamepad {
                // Autre collection HID de la manette (audio, micro, pavé) :
                // listée pour le diagnostic, jamais lue.
                unsafe { CloseHandle(query) };
                info.status = format!(
                    "collection ignorée (usage page 0x{:02x} / usage 0x{:02x})",
                    caps.usage_page, caps.usage
                );
                candidates.push(info);
                continue;
            }
            let product_id = attributes.ProductID;
            unsafe { CloseHandle(query) };

            let mut handle = open_device(
                &path,
                GENERIC_READ | GENERIC_WRITE,
                FILE_FLAG_OVERLAPPED,
            );
            let mut open_error: u32 = 0;
            let mut fallback_error: u32 = 0;
            if !valid_handle(handle) {
                open_error = unsafe { GetLastError() };
                handle = open_device(&path, GENERIC_READ, FILE_FLAG_OVERLAPPED);
                if !valid_handle(handle) {
                    fallback_error = unsafe { GetLastError() };
                }
            }
            if !valid_handle(handle) {
                info.status = format!(
                    "ouverture en lecture impossible : code {open_error} ({}), code {fallback_error} ({})",
                    describe_win_error(open_error),
                    describe_win_error(fallback_error)
                );
                candidates.push(info);
                continue;
            }
            // 64 rapports d'entrée en attente : la manette Bluetooth peut en
            // envoyer plusieurs d'affilée sans en perdre.
            unsafe { HidD_SetNumInputBuffers(handle, 64) };
            let bluetooth = is_bluetooth_path(&path);
            let id = format!(
                "{} (STANDARD GAMEPAD Vendor: {SONY_VENDOR_ID:04x} Product: {product_id:04x})",
                info.product
            );
            let device_path = info.path.clone();
            // Publie l'interface avant le calibrage : si la lecture du rapport
            // de fonctionnalité Bluetooth traîne, le diagnostic montre la
            // manette et l'étape en cours au lieu d'un écran vide.
            info.status = "calibrage en cours…".to_string();
            candidates.push(info);
            with_diag(|diag| {
                diag.candidates = candidates.clone();
                diag.scanning = false;
                diag.error.clear();
                reset_connection_diag(diag);
                diag.device_id = id.clone();
                diag.device_path = device_path;
                diag.device_bluetooth = bluetooth;
                diag.input_report_len = caps.input_report_len;
                diag.phase = "lecture";
            });
            let calibration = request_full_reports(handle, bluetooth);
            with_diag(|diag| {
                diag.calibration_report = calibration.id;
                diag.calibration_ok = calibration.ok;
                diag.calibration_attempts = calibration.attempts;
                diag.calibration_error = calibration.error;
                if let Some(entry) = diag.candidates.last_mut() {
                    entry.status = if calibration.ok {
                        "sélectionnée pour la lecture".to_string()
                    } else {
                        "sélectionnée (calibrage refusé, rapport court)".to_string()
                    };
                }
            });
            return Some(Ds4Device {
                handle,
                path,
                id,
                product_id,
                adapter: product_id == DS4_ADAPTER_PRODUCT_ID,
                report_len: caps.input_report_len,
            });
        }
        // Le refus d'ouvrir la manette devient l'erreur du résumé : il dit
        // pourquoi aucune manette n'est lue.
        let access_error = candidates
            .iter()
            .find(|info| info.status.starts_with("ouverture"))
            .map(|info| info.status.clone());
        with_diag(|diag| {
            diag.candidates = candidates;
            diag.scanning = false;
            diag.phase = "recherche";
            diag.error = access_error.unwrap_or_default();
        });
        None
    }
}

#[cfg(test)]
mod tests {
    use super::protocol::{
        calibration_feature_report, describe_win_error, is_bluetooth_path, parse_ds4_battery,
        parse_ds4_report, path_text, states_differ, vid_pid_in_path, NativePadState,
    };

    #[test]
    fn bluetooth_paths_and_calibration_reports_are_recognized() {
        // Chemin réel d'une DualShock 4 Bluetooth : le service HID 0x1124 y
        // figure, sans « BTHENUM » (qui n'est que dans le nœud parent).
        let bluetooth: Vec<u16> = r"\\?\hid#{00001124-0000-1000-8000-00805f9b34fb}_vid&0002054c_pid&09cc&col01#7&1a2b3c4d&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}"
            .encode_utf16()
            .collect();
        let bluetooth_le: Vec<u16> = r"\\?\hid#bthledevice#{1812}#7&2b3c4d5e&0&0001#{4d1e55b2-f16f-11cf-88cb-001111000030}"
            .encode_utf16()
            .collect();
        let usb: Vec<u16> = r"\\?\hid#vid_054c&pid_09cc&mi_03#7&2b3c4d5e&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}"
            .encode_utf16()
            .collect();
        assert!(is_bluetooth_path(&bluetooth));
        assert!(is_bluetooth_path(&bluetooth_le));
        assert!(!is_bluetooth_path(&usb));
        assert!(!is_bluetooth_path(&[]));
        // 0x05 en Bluetooth, 0x02 en USB, tampon de 41 octets dans les deux cas.
        assert_eq!(calibration_feature_report(true), (0x05, 41));
        assert_eq!(calibration_feature_report(false), (0x02, 41));
    }

    #[test]
    fn interface_paths_expose_vendor_product_and_bluetooth() {
        let usb = r"\\?\hid#vid_054c&pid_09cc&mi_03#7&2b3c4d5e&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}";
        assert_eq!(vid_pid_in_path(usb), Some((0x054c, 0x09cc)));
        // Chemin réel d'une DualShock 4 Bluetooth : VID sur 8 chiffres
        // (0002 signale la source Bluetooth), sans l'étiquette « col01 ».
        let bt = r"\\?\hid#{00001124-0000-1000-8000-00805f9b34fb}_vid&0002054c_pid&09cc#8&12e42c53&4&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}";
        assert_eq!(vid_pid_in_path(bt), Some((0x054c, 0x09cc)));
        assert_eq!(
            vid_pid_in_path(r"\\?\hid#bthledevice#{1812}#7&2b3c4d5e&0&0001#{4d1e55b2-f16f-11cf-88cb-001111000030}"),
            None
        );
        let wide: Vec<u16> = r"\\?\HID#VID_054C&PID_09CC#X".encode_utf16().collect();
        assert_eq!(path_text(&wide), r"\\?\hid#vid_054c&pid_09cc#x");
    }

    #[test]
    fn windows_error_codes_are_explained() {
        assert!(describe_win_error(5).contains("accès refusé"));
        assert!(describe_win_error(32).contains("exclusif"));
        assert!(describe_win_error(1167).contains("déconnectée"));
        assert!(!describe_win_error(4321).is_empty());
    }

    /// Rapport DS4 : USB 0x01 (64 octets) ou Bluetooth complet 0x11 (78),
    /// l'état commence après l'identifiant (et les 2 octets Bluetooth).
    fn report(id: u8, state: [u8; 9]) -> Vec<u8> {
        let (len, start) = if id == 0x11 { (78, 3) } else { (64, 1) };
        let mut bytes = vec![0u8; len];
        bytes[0] = id;
        bytes[start..start + 9].copy_from_slice(&state);
        bytes
    }

    fn pressed(buttons: &[f32]) -> Vec<usize> {
        buttons
            .iter()
            .enumerate()
            .filter(|(_, value)| **value > 0.5)
            .map(|(index, _)| index)
            .collect()
    }

    #[test]
    fn a_ds4_report_maps_to_the_w3c_standard_layout() {
        // Croix + rond + triangle, croix directionnelle bas-droite, Options,
        // L1, R3, PS et pavé tactile ; stick gauche à fond à gauche ; L2 à fond.
        let state = [0, 128, 128, 128, 0x20 | 0x40 | 0x80 | 3, 0x01 | 0x80 | 0x20, 0x01 | 0x02, 255, 0];
        for id in [0x01, 0x11] {
            let reading = parse_ds4_report(&report(id, state), false).expect("rapport valide");
            assert_eq!(reading.buttons.len(), 18);
            assert_eq!(reading.axes.len(), 4);
            assert_eq!(pressed(&reading.buttons), vec![0, 1, 3, 4, 6, 9, 11, 13, 15, 16, 17]);
            assert_eq!(reading.buttons[6], 1.0);
            assert_eq!(reading.buttons[7], 0.0);
            assert_eq!(reading.axes[0], -1.0);
            assert_eq!(reading.axes[1], 0.0);
        }
    }

    #[test]
    fn all_buttons_and_axes_are_decoded() {
        // Carré seul (bit 4), croix directionnelle haute, R1, R2 à moitié.
        let state = [255, 0, 128, 255, 0x10, 0x02, 0, 0, 127];
        let reading = parse_ds4_report(&report(0x01, state), false).unwrap();
        assert_eq!(pressed(&reading.buttons), vec![2, 5, 12]);
        assert!((reading.buttons[7] - 127.0 / 255.0).abs() < 1e-6);
        assert_eq!(reading.axes, vec![1.0, -1.0, 0.0, 1.0]);
    }

    #[test]
    fn the_dpad_hat_covers_the_eight_directions() {
        let expected: [Vec<usize>; 9] = [
            vec![12],
            vec![12, 15],
            vec![15],
            vec![13, 15],
            vec![13],
            vec![13, 14],
            vec![14],
            vec![12, 14],
            vec![],
        ];
        for (hat, buttons) in expected.into_iter().enumerate() {
            let state = [128, 128, 128, 128, hat as u8, 0, 0, 0, 0];
            let reading = parse_ds4_report(&report(0x01, state), false).unwrap();
            assert_eq!(pressed(&reading.buttons), buttons, "chapeau {hat}");
        }
    }

    #[test]
    fn bluetooth_short_reports_and_padded_reads_are_supported() {
        // Rapport Bluetooth court : 10 octets, état juste après l'identifiant.
        let short = [0x01, 128, 128, 128, 128, 8, 0x20, 0x01, 0, 0];
        for length in [10usize, 78, 547] {
            let mut padded = short.to_vec();
            padded.resize(length, 0);
            let reading = parse_ds4_report(&padded, false).expect("rapport court");
            assert_eq!(pressed(&reading.buttons), vec![9, 16]);
            assert_eq!(reading.axes, vec![0.0, 0.0, 0.0, 0.0]);
        }
    }

    #[test]
    fn the_wireless_adapter_reports_nothing_when_unpaired() {
        let mut unpaired = report(0x01, [0, 0, 0, 0, 0x30, 0x0f, 0x03, 255, 255]);
        unpaired[31] = 0x04;
        let reading = parse_ds4_report(&unpaired, true).expect("rapport adaptateur");
        assert!(pressed(&reading.buttons).is_empty());
        assert_eq!(reading.axes, vec![0.0, 0.0, 0.0, 0.0]);
        // Même rapport avec une manette appairée : l'état est bien lu.
        let paired = parse_ds4_report(&unpaired, false).unwrap();
        assert!(!pressed(&paired.buttons).is_empty());
    }

    #[test]
    fn battery_level_comes_from_usb_and_bluetooth_reports() {
        let mut usb = report(0x01, [0; 9]);
        usb[30] = 8;
        assert_eq!(parse_ds4_battery(&usb), Some(80));
        // Câble USB branché : charge pleine, comme une manette filaire.
        usb[30] = 0x10 | 3;
        assert_eq!(parse_ds4_battery(&usb), Some(100));
        usb[30] = 0x0f;
        assert_eq!(parse_ds4_battery(&usb), Some(100));

        let mut bluetooth = report(0x11, [0; 9]);
        bluetooth[32] = 3;
        assert_eq!(parse_ds4_battery(&bluetooth), Some(30));

        // Rapport Bluetooth court (ou complété par Windows) : pas de batterie.
        let short = [0x01, 128, 128, 128, 128, 8, 0, 0, 0, 0];
        assert_eq!(parse_ds4_battery(&short), None);
        let mut padded = short.to_vec();
        padded.resize(78, 0);
        assert_eq!(parse_ds4_battery(&padded), None);
        assert_eq!(parse_ds4_battery(&[]), None);
    }

    #[test]
    fn invalid_or_too_short_reports_are_ignored() {
        assert!(parse_ds4_report(&[], false).is_none());
        assert!(parse_ds4_report(&[0x01, 0, 0], false).is_none());
        assert!(parse_ds4_report(&[0x31; 78], false).is_none());
        assert!(parse_ds4_report(&report(0x01, [0; 9]), false).is_some());
        assert!(parse_ds4_report(&[0x05; 64], false).is_none());
    }

    #[test]
    fn tiny_resting_jitter_is_ignored_but_real_changes_pass() {
        let base = NativePadState::from_reading(
            "Wireless Controller".to_string(),
            parse_ds4_report(&report(0x01, [128, 128, 128, 128, 8, 0, 0, 0, 0]), false).unwrap(),
        );
        let mut jitter = base.clone();
        jitter.axes[0] += 0.015;
        assert!(!states_differ(&base, &jitter));
        let mut moved = base.clone();
        moved.axes[0] += 0.3;
        assert!(states_differ(&base, &moved));
        let mut pressed = base.clone();
        pressed.buttons[0] = 1.0;
        assert!(states_differ(&base, &pressed));
        assert!(states_differ(&base, &NativePadState::disconnected()));
    }
}
