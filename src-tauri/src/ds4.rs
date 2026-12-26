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
/// veille ou revient au premier plan).
#[tauri::command]
pub fn native_gamepad_set_active(app: tauri::AppHandle, active: bool) -> bool {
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

#[cfg(any(target_os = "windows", test))]
mod protocol {
    use serde::Serialize;

    /// Boutons au format W3C standard (+ clic du pavé tactile en 17).
    const PAD_BUTTON_COUNT: usize = 18;
    const PAD_AXES_COUNT: usize = 4;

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
        parse_ds4_battery, parse_ds4_report, states_differ, NativePadState,
    };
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
        HidD_GetProductString, HIDD_ATTRIBUTES,
    };
    use winapi::shared::hidusage::{
        HID_USAGE_GENERIC_GAMEPAD, HID_USAGE_GENERIC_JOYSTICK, HID_USAGE_PAGE_GENERIC,
    };
    use winapi::shared::minwindef::{DWORD, FALSE, LPVOID, TRUE};
    use winapi::shared::winerror::{ERROR_IO_PENDING, ERROR_OPERATION_ABORTED, WAIT_TIMEOUT};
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
    /// Délai maximal d'attente d'un rapport : permet de vérifier l'arrêt et
    /// la présence de la manette même si une lecture Bluetooth reste bloquée.
    const READ_TIMEOUT_MS: u32 = 250;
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

    struct Ds4Device {
        handle: HANDLE,
        id: String,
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
            }
            return false;
        }
        if slot
            .as_ref()
            .is_some_and(|reader| !reader.join.is_finished())
        {
            return true;
        }
        if let Some(finished) = slot.take() {
            let _ = finished.join.join();
            unsafe { CloseHandle(finished.stop_event as HANDLE) };
        }
        let stop_event = unsafe { CreateEventW(ptr::null_mut(), TRUE, FALSE, ptr::null()) };
        if stop_event.is_null() {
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
                true
            }
            Err(cause) => {
                eprintln!("[manette] fil de lecture DS4 impossible: {cause}");
                unsafe { CloseHandle(stop_event) };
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
        loop {
            if stop_requested(stop) {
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
                        return;
                    }
                    emit(&app, &NativePadState::disconnected());
                }
                None => wait_stop(stop, SCAN_INTERVAL_MS),
            }
        }
    }

    /// Lit les rapports de la manette jusqu'à sa déconnexion (faux) ou la mise
    /// en veille du launcher (vrai). Attend les rapports sur l'événement HID et
    /// le réveil sur l'événement d'arrêt : aucun cycle de polling.
    fn read_reports(app: &AppHandle, stop: HANDLE, device: &Ds4Device) -> bool {
        let read_event = unsafe { CreateEventW(ptr::null_mut(), TRUE, FALSE, ptr::null()) };
        if read_event.is_null() {
            return false;
        }
        let mut buffer = vec![0u8; device.report_len.max(128)];
        let mut last_sent: Option<NativePadState> = None;
        let mut last_emit = Instant::now()
            .checked_sub(EMIT_EVERY)
            .unwrap_or_else(Instant::now);
        let stopped = loop {
            if stop_requested(stop) {
                break true;
            }
            unsafe { ResetEvent(read_event) };
            let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
            overlapped.hEvent = read_event;
            let mut read: DWORD = 0;
            let ok = unsafe {
                ReadFile(
                    device.handle,
                    buffer.as_mut_ptr() as LPVOID,
                    buffer.len() as DWORD,
                    &mut read,
                    &mut overlapped,
                )
            };
            let mut bytes = read;
            if ok == 0 {
                let error = unsafe { GetLastError() };
                if error != ERROR_IO_PENDING {
                    if error == ERROR_OPERATION_ABORTED && stop_requested(stop) {
                        break true;
                    }
                    break false;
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
                    unsafe {
                        CancelIoEx(device.handle, &mut overlapped);
                        let mut ignored: DWORD = 0;
                        GetOverlappedResult(device.handle, &mut overlapped, &mut ignored, TRUE);
                    }
                    break true;
                }
                if wait == WAIT_TIMEOUT {
                    // Lecture toujours en attente : on l'annule pour vérifier
                    // l'arrêt et la présence de la manette, puis on la relance.
                    // Une erreur autre qu'une annulation normale signale que
                    // la manette n'est plus là (souvent en Bluetooth).
                    let cancelled = unsafe {
                        CancelIoEx(device.handle, &mut overlapped);
                        let mut ignored: DWORD = 0;
                        GetOverlappedResult(device.handle, &mut overlapped, &mut ignored, TRUE)
                    };
                    if cancelled == 0 {
                        let error = unsafe { GetLastError() };
                        if error != ERROR_OPERATION_ABORTED && !stop_requested(stop) {
                            break false;
                        }
                    }
                    continue;
                }
                if wait != WAIT_OBJECT_0 {
                    break false;
                }
                if unsafe {
                    GetOverlappedResult(device.handle, &mut overlapped, &mut bytes, FALSE)
                } == 0
                {
                    if stop_requested(stop) {
                        break true;
                    }
                    break false;
                }
            }
            let length = bytes as usize;
            if length == 0 || length > buffer.len() {
                continue;
            }
            if let Some(level) = parse_ds4_battery(&buffer[..length]) {
                BATTERY.store(level, Ordering::Relaxed);
            }
            let Some(reading) = parse_ds4_report(&buffer[..length], device.adapter) else {
                continue;
            };
            let state = NativePadState::from_reading(device.id.clone(), reading);
            let changed = last_sent
                .as_ref()
                .is_none_or(|previous| states_differ(previous, &state));
            if changed && last_emit.elapsed() >= EMIT_EVERY {
                emit(app, &state);
                last_sent = Some(state);
                last_emit = Instant::now();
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
        input_report_len: usize,
        feature_report_len: usize,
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
                input_report_len: usize::from(caps.InputReportByteLength).max(64),
                feature_report_len: usize::from(caps.FeatureReportByteLength),
            })
        }
    }

    /// Demande le rapport de fonctionnalité 0x02 (calibrage) une fois la
    /// manette ouverte. En Bluetooth, la DualShock 4 n'envoie que le rapport
    /// court 0x01, sans batterie, tant que personne ne l'a demandé ; après
    /// cette lecture elle envoie le rapport complet 0x11 (78 octets), qui
    /// contient la batterie. En USB, la lecture est sans effet. Un échec est
    /// ignoré : le rapport court reste lu normalement.
    fn request_full_reports(handle: HANDLE, feature_report_len: usize) {
        if feature_report_len < 2 {
            return;
        }
        // Windows attend un tampon de la taille FeatureReportByteLength de la
        // collection, avec l'identifiant du rapport dans le premier octet.
        let mut report = vec![0u8; feature_report_len];
        report[0] = 0x02;
        unsafe {
            HidD_GetFeature(handle, report.as_mut_ptr() as LPVOID, report.len() as DWORD);
        }
    }

    fn product_name(handle: HANDLE) -> String {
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

    fn find_ds4() -> Option<Ds4Device> {
        let paths = hid_interface_paths();
        let mut ignored = match IGNORED_PATHS.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        // Une interface disparue (débranchement) pourra être relue si un
        // périphérique réapparaît au même chemin.
        ignored.retain(|path| paths.iter().any(|candidate| candidate == path));
        for path in paths {
            if ignored.iter().any(|known| known == &path) {
                continue;
            }
            let query = open_device(&path, GENERIC_READ, 0);
            if !valid_handle(query) {
                // Occupée ou pas encore prête : nouvel essai au prochain scan.
                continue;
            }
            let mut attributes: HIDD_ATTRIBUTES = unsafe { std::mem::zeroed() };
            attributes.Size = size_of::<HIDD_ATTRIBUTES>() as DWORD;
            let attributes_ok = unsafe { HidD_GetAttributes(query, &mut attributes) } != 0;
            if !attributes_ok {
                unsafe { CloseHandle(query) };
                continue;
            }
            let is_sony_ds4 = attributes.VendorID == SONY_VENDOR_ID
                && DS4_PRODUCT_IDS.contains(&attributes.ProductID);
            if !is_sony_ds4 {
                unsafe { CloseHandle(query) };
                ignored.push(path);
                continue;
            }
            let Some(caps) = device_caps(query) else {
                unsafe { CloseHandle(query) };
                continue;
            };
            if !caps.gamepad {
                // Autre collection HID de la manette : inutile de la rouvrir.
                unsafe { CloseHandle(query) };
                ignored.push(path);
                continue;
            }
            let name = product_name(query);
            let product_id = attributes.ProductID;
            unsafe { CloseHandle(query) };

            let mut handle = open_device(
                &path,
                GENERIC_READ | GENERIC_WRITE,
                FILE_FLAG_OVERLAPPED,
            );
            if !valid_handle(handle) {
                handle = open_device(&path, GENERIC_READ, FILE_FLAG_OVERLAPPED);
            }
            if !valid_handle(handle) {
                continue;
            }
            request_full_reports(handle, caps.feature_report_len);
            let id = format!(
                "{name} (STANDARD GAMEPAD Vendor: {SONY_VENDOR_ID:04x} Product: {product_id:04x})"
            );
            return Some(Ds4Device {
                handle,
                id,
                adapter: product_id == DS4_ADAPTER_PRODUCT_ID,
                report_len: caps.input_report_len,
            });
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::protocol::{
        parse_ds4_battery, parse_ds4_report, states_differ, NativePadState,
    };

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
