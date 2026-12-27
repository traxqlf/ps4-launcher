/* HidHide : état du pilote de masquage livré avec DS4Windows, lu pour
   l'écran de diagnostic. Le registre de configuration n'est pas lisible
   (ACL restrictive voulue) : on interroge le pilote par son périphérique de
   contrôle \\.\HidHide, ouvert le moins longtemps possible (il est exclusif :
   le client de configuration et PulsePS4 ne peuvent pas le tenir ensemble). */

/// État de HidHide vu par PulsePS4 (écran F8).
#[derive(Clone, Debug, Default, serde::Serialize)]
pub struct HidHideInfo {
    /// Le pilote répond : HidHide est installé et chargé.
    pub loaded: bool,
    /// Les réglages (masquage, listes) ont pu être lus.
    pub readable: bool,
    /// Le périphérique de contrôle est déjà ouvert par un autre programme
    /// (HidHide Configuration Client, généralement) : réglages illisibles.
    pub busy: bool,
    /// Masquage activé (case « Enable device hiding »).
    pub active: bool,
    /// Liste inversée : le masquage ne s'applique qu'aux applications listées.
    pub inverse: bool,
    /// Applications autorisées (nom de fichier seulement).
    pub whitelisted_apps: Vec<String>,
    /// PulsePS4 figure dans la liste des applications autorisées.
    pub self_whitelisted: bool,
    /// Nombre d'appareils masqués.
    pub hidden_devices: usize,
    /// Un appareil Sony figure dans les appareils masqués.
    pub hides_ds4: bool,
    /// Chemin de l'exécutable PulsePS4, à autoriser dans HidHide si besoin.
    pub exe_path: String,
    /// HidHide refuse l'accès de PulsePS4 à la manette (cause du code 5).
    pub blocking: bool,
}

/// État de HidHide, ou `None` si le pilote ne répond pas (HidHide absent ou
/// arrêté). Lecture mise en cache 3 s ; l'écran F8 seul l'appelle.
#[cfg(target_os = "windows")]
pub fn status() -> Option<HidHideInfo> {
    imp::status()
}

#[cfg(not(target_os = "windows"))]
pub fn status() -> Option<HidHideInfo> {
    None
}

/// Découpe une liste MULTI_SZ (chaînes UTF-16 terminées par deux zéros).
/// `count` limite le nombre d'unités UTF-16 valides du tampon lu.
#[cfg(any(target_os = "windows", test))]
pub fn parse_multi_string(words: &[u16], count: usize) -> Vec<String> {
    let end = count.min(words.len());
    let mut entries = Vec::new();
    let mut start = 0;
    while start < end && words[start] != 0 {
        let mut stop = start;
        while stop < end && words[stop] != 0 {
            stop += 1;
        }
        let text = String::from_utf16_lossy(&words[start..stop]);
        let text = text.trim();
        if !text.is_empty() {
            entries.push(text.to_string());
        }
        start = stop + 1;
    }
    entries
}

/// Convertit un chemin DOS (`C:\Dossier\app.exe`) en nom d'image NT
/// (`\Device\HarddiskVolume3\Dossier\app.exe`) avec la cible du lecteur
/// renvoyée par `QueryDosDeviceW`. `None` hors chemin de lecteur local.
#[cfg(any(target_os = "windows", test))]
pub fn nt_path_from_dos(dos_path: &str, device_target: &str) -> Option<String> {
    let clean = dos_path.trim().trim_matches('"');
    let clean = clean.strip_prefix("\\\\?\\").unwrap_or(clean);
    let bytes = clean.as_bytes();
    if bytes.len() < 3 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' || bytes[2] != b'\\' {
        return None;
    }
    let device = device_target.trim().trim_end_matches('\\');
    if !device.starts_with("\\Device\\") {
        return None;
    }
    let rest = clean[2..].replace('/', "\\");
    Some(format!("{device}{rest}"))
}

#[cfg(any(target_os = "windows", test))]
fn normalized_image_name(path: &str) -> String {
    let trimmed = path.trim().trim_matches('"');
    let trimmed = trimmed.strip_prefix("\\\\?\\").unwrap_or(trimmed);
    trimmed.replace('/', "\\").to_ascii_lowercase()
}

/// Vrai si une entrée de la liste des applications autorisées désigne
/// l'exécutable donné : HidHide y range des noms d'image NT, mais un chemin
/// DOS est accepté par tolérance.
#[cfg(any(target_os = "windows", test))]
pub fn image_name_matches(entry: &str, exe_dos: &str, exe_nt: Option<&str>) -> bool {
    let entry = normalized_image_name(entry);
    if entry.is_empty() {
        return false;
    }
    if exe_nt.is_some_and(|nt| entry == normalized_image_name(nt)) {
        return true;
    }
    !exe_dos.trim().is_empty() && entry == normalized_image_name(exe_dos)
}

/// Vrai si un chemin d'instance de périphérique (liste des appareils masqués
/// par HidHide) désigne un appareil Sony : `VID_054C` en USB, `VID&0002054C`
/// en Bluetooth.
#[cfg(any(target_os = "windows", test))]
pub fn instance_is_sony(instance: &str) -> bool {
    let lower = instance.to_ascii_lowercase();
    lower.contains("vid_054c") || lower.contains("vid&0002054c")
}

/// Vrai si HidHide refuse l'accès de PulsePS4 à la manette : masquage actif,
/// appareil Sony masqué, et PulsePS4 du mauvais côté de la liste (non
/// autorisé en mode normal, autorisé en mode inversé).
#[cfg(any(target_os = "windows", test))]
pub fn is_blocking(active: bool, inverse: bool, self_whitelisted: bool, hides_ds4: bool) -> bool {
    active && hides_ds4 && (if inverse { self_whitelisted } else { !self_whitelisted })
}

/// Nom de fichier seul d'une entrée de liste (pour l'affichage).
#[cfg(any(target_os = "windows", test))]
pub fn file_label(path: &str) -> String {
    path.trim()
        .trim_matches('"')
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(path)
        .to_string()
}

#[cfg(target_os = "windows")]
mod imp {
    use super::{
        file_label, image_name_matches, instance_is_sony, is_blocking, nt_path_from_dos,
        parse_multi_string, HidHideInfo,
    };
    use std::ptr;
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use winapi::um::errhandlingapi::GetLastError;
    use winapi::um::fileapi::{CreateFileW, QueryDosDeviceW, OPEN_EXISTING};
    use winapi::um::handleapi::{CloseHandle, INVALID_HANDLE_VALUE};
    use winapi::um::ioapiset::DeviceIoControl;
    use winapi::um::winnt::{
        FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, GENERIC_READ, HANDLE,
    };

    /// Périphérique de contrôle de HidHide (accès WORLD autorisé par le pilote).
    const CONTROL_DEVICE: &str = "\\\\.\\HidHide";
    // CTL_CODE(0x8001, fonction, METHOD_BUFFERED, FILE_READ_DATA).
    const IOCTL_GET_WHITELIST: u32 = 0x8001_6000;
    const IOCTL_GET_BLACKLIST: u32 = 0x8001_6008;
    const IOCTL_GET_ACTIVE: u32 = 0x8001_6010;
    const IOCTL_GET_WLINVERSE: u32 = 0x8001_6018;
    const ERROR_ACCESS_DENIED: u32 = 5;
    const ERROR_INSUFFICIENT_BUFFER: u32 = 122;
    const ERROR_MORE_DATA: u32 = 234;
    /// Taille de départ du tampon des listes (caractères UTF-16) : le pilote
    /// signale la taille exacte, mais une sonde à tampon vide échoue sur
    /// certains pilotes ; un grand tampon évite cette sonde.
    const LIST_START_CHARS: usize = 16 * 1024;
    const LIST_MAX_CHARS: usize = 512 * 1024;
    const CACHE_TTL: Duration = Duration::from_secs(3);

    static CACHE: Mutex<Option<(Instant, Option<HidHideInfo>)>> = Mutex::new(None);

    pub(super) fn status() -> Option<HidHideInfo> {
        {
            let guard = match CACHE.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            if let Some((at, cached)) = guard.as_ref() {
                if at.elapsed() < CACHE_TTL {
                    return cached.clone();
                }
            }
        }
        let fresh = read_status();
        let mut guard = match CACHE.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        *guard = Some((Instant::now(), fresh.clone()));
        fresh
    }

    fn read_status() -> Option<HidHideInfo> {
        let exe_path = std::env::current_exe()
            .map(|path| path.display().to_string())
            .unwrap_or_default();
        let path: Vec<u16> = CONTROL_DEVICE.encode_utf16().chain(Some(0)).collect();
        // Ouverture brève : le périphérique de contrôle est exclusif.
        let handle = unsafe {
            CreateFileW(
                path.as_ptr(),
                GENERIC_READ,
                FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                ptr::null_mut(),
                OPEN_EXISTING,
                0,
                ptr::null_mut(),
            )
        };
        if handle == INVALID_HANDLE_VALUE || handle.is_null() {
            let error = unsafe { GetLastError() };
            // Périphérique absent ou pilote arrêté : HidHide ne filtre rien.
            if error != ERROR_ACCESS_DENIED {
                return None;
            }
            // Périphérique exclusif déjà tenu par un autre programme
            // (HidHide Configuration Client) : le pilote est là, réglages
            // momentanément illisibles.
            return Some(HidHideInfo {
                loaded: true,
                busy: true,
                exe_path,
                ..HidHideInfo::default()
            });
        }
        let active = ioctl_bool(handle, IOCTL_GET_ACTIVE);
        // IOCTL_GET_WLINVERSE n'existe que sur les versions récentes : son
        // absence signifie « liste normale ».
        let inverse = ioctl_bool(handle, IOCTL_GET_WLINVERSE).unwrap_or(false);
        let whitelist = ioctl_list(handle, IOCTL_GET_WHITELIST);
        let blacklist = ioctl_list(handle, IOCTL_GET_BLACKLIST);
        unsafe { CloseHandle(handle) };
        let (Some(active), Some(whitelist), Some(blacklist)) = (active, whitelist, blacklist)
        else {
            return Some(HidHideInfo {
                loaded: true,
                exe_path,
                ..HidHideInfo::default()
            });
        };
        let nt_exe = nt_image_name(&exe_path);
        let self_whitelisted = whitelist
            .iter()
            .any(|entry| image_name_matches(entry, &exe_path, nt_exe.as_deref()));
        let hides_ds4 = blacklist.iter().any(|entry| instance_is_sony(entry));
        let blocking = is_blocking(active, inverse, self_whitelisted, hides_ds4);
        Some(HidHideInfo {
            loaded: true,
            readable: true,
            busy: false,
            active,
            inverse,
            whitelisted_apps: whitelist.iter().map(|entry| file_label(entry)).collect(),
            self_whitelisted,
            hidden_devices: blacklist.len(),
            hides_ds4,
            exe_path,
            blocking,
        })
    }

    fn ioctl_bool(handle: HANDLE, code: u32) -> Option<bool> {
        let mut value: u8 = 0;
        let mut returned: u32 = 0;
        let ok = unsafe {
            DeviceIoControl(
                handle,
                code,
                ptr::null_mut(),
                0,
                &mut value as *mut u8 as *mut _,
                1,
                &mut returned,
                ptr::null_mut(),
            )
        };
        (ok != 0 && returned == 1).then_some(value != 0)
    }

    /// Liste MULTI_SZ renvoyée par le pilote. Un tampon réel est fourni dès
    /// le premier appel (la sonde à taille nulle échoue sur certains
    /// pilotes) ; s'il est trop petit, il est doublé jusqu'à la taille
    /// réclamée par le pilote.
    fn ioctl_list(handle: HANDLE, code: u32) -> Option<Vec<String>> {
        let mut chars = LIST_START_CHARS;
        while chars <= LIST_MAX_CHARS {
            let bytes = u32::try_from(chars * 2).ok()?;
            let mut buffer: Vec<u16> = vec![0; chars];
            let mut returned: u32 = 0;
            let ok = unsafe {
                DeviceIoControl(
                    handle,
                    code,
                    ptr::null_mut(),
                    0,
                    buffer.as_mut_ptr() as *mut _,
                    bytes,
                    &mut returned,
                    ptr::null_mut(),
                )
            };
            if ok != 0 {
                let count = (returned as usize / 2).min(chars);
                return Some(parse_multi_string(&buffer, count));
            }
            let error = unsafe { GetLastError() };
            if error != ERROR_INSUFFICIENT_BUFFER && error != ERROR_MORE_DATA {
                return None;
            }
            if let Some(needed) = ioctl_list_size(handle, code) {
                chars = needed.div_ceil(2).max(chars * 2);
            } else {
                chars *= 2;
            }
        }
        None
    }

    /// Sonde à taille nulle : le pilote renvoie la taille exacte en octets.
    fn ioctl_list_size(handle: HANDLE, code: u32) -> Option<usize> {
        let mut needed: u32 = 0;
        let ok = unsafe {
            DeviceIoControl(
                handle,
                code,
                ptr::null_mut(),
                0,
                ptr::null_mut(),
                0,
                &mut needed,
                ptr::null_mut(),
            )
        };
        (ok != 0 && needed > 0).then_some(needed as usize)
    }

    /// Nom d'image NT de l'exécutable courant (`\Device\HarddiskVolumeN\…`),
    /// la forme sous laquelle HidHide enregistre les applications autorisées.
    fn nt_image_name(dos_path: &str) -> Option<String> {
        let clean = dos_path.trim().trim_matches('"');
        let clean = clean.strip_prefix("\\\\?\\").unwrap_or(clean);
        let bytes = clean.as_bytes();
        if bytes.len() < 3 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' {
            return None;
        }
        let drive: Vec<u16> = format!("{}:", (bytes[0] as char).to_ascii_uppercase())
            .encode_utf16()
            .chain(Some(0))
            .collect();
        let mut target = [0u16; 512];
        let len =
            unsafe { QueryDosDeviceW(drive.as_ptr(), target.as_mut_ptr(), target.len() as u32) };
        if len == 0 {
            return None;
        }
        let device = String::from_utf16_lossy(&target[..len.saturating_sub(1) as usize]);
        nt_path_from_dos(clean, &device)
    }
}

#[cfg(test)]
mod tests {
    use super::{
        file_label, image_name_matches, instance_is_sony, is_blocking, nt_path_from_dos,
        parse_multi_string,
    };

    #[test]
    fn multi_string_lists_are_parsed() {
        let mut words: Vec<u16> = Vec::new();
        for entry in [
            r"\Device\HarddiskVolume3\DS4Windows\DS4Windows.exe",
            r"\Device\HarddiskVolume3\PulsePS4\pulseps4.exe",
        ] {
            words.extend(entry.encode_utf16());
            words.push(0);
        }
        words.push(0);
        let entries = parse_multi_string(&words, words.len());
        assert_eq!(entries.len(), 2);
        assert_eq!(
            entries[1],
            r"\Device\HarddiskVolume3\PulsePS4\pulseps4.exe"
        );
        // Liste vide (double zéro) et tampon plus court que la taille annoncée.
        assert!(parse_multi_string(&[0, 0], 2).is_empty());
        assert!(parse_multi_string(&[], 0).is_empty());
        let partial = parse_multi_string(&words, 10);
        assert_eq!(partial.len(), 1);
        assert!(partial[0].starts_with(r"\Device\"));
    }

    #[test]
    fn nt_image_names_are_built_and_matched() {
        let dos = r"C:\Program Files\PulsePS4\pulseps4.exe";
        let nt = nt_path_from_dos(dos, r"\Device\HarddiskVolume3").expect("nom NT");
        assert_eq!(
            nt,
            r"\Device\HarddiskVolume3\Program Files\PulsePS4\pulseps4.exe"
        );
        // HidHide enregistre le nom d'image NT, sans tenir compte de la casse.
        assert!(image_name_matches(
            r"\Device\HarddiskVolume3\Program Files\PulsePS4\pulseps4.exe",
            dos,
            Some(&nt)
        ));
        assert!(image_name_matches(
            r"\DEVICE\harddiskvolume3\program files\pulseps4\PULSEPS4.EXE",
            dos,
            Some(&nt)
        ));
        // Un chemin DOS dans la liste reste accepté par tolérance.
        assert!(image_name_matches(dos, dos, Some(&nt)));
        assert!(!image_name_matches(
            r"\Device\HarddiskVolume4\Program Files\PulsePS4\pulseps4.exe",
            dos,
            Some(&nt)
        ));
        assert!(!image_name_matches(
            r"\Device\HarddiskVolume3\Tools\pulseps4.exe",
            dos,
            Some(&nt)
        ));
        assert!(!image_name_matches("", dos, Some(&nt)));
        assert!(nt_path_from_dos(r"\\?\C:\PulsePS4\pulseps4.exe", r"\Device\HarddiskVolume2")
            .is_some());
        assert_eq!(
            nt_path_from_dos(r"\\server\share\pulseps4.exe", r"\Device\HarddiskVolume2"),
            None
        );
        assert_eq!(nt_path_from_dos(dos, "not-a-device"), None);
        assert_eq!(
            file_label(r"\Device\HarddiskVolume3\Program Files\PulsePS4\pulseps4.exe"),
            "pulseps4.exe"
        );
    }

    #[test]
    fn hidhide_entries_and_blocking_are_understood() {
        // Chemins d'instance réels d'une DualShock 4 (USB et Bluetooth) et
        // d'une manette Xbox.
        assert!(instance_is_sony(
            r"HID\VID_054C&PID_09CC&MI_03\7&2b3c4d5e&0&0000"
        ));
        assert!(instance_is_sony(
            r"HID\{00001124-0000-1000-8000-00805f9b34fb}_VID&0002054C_PID&09CC\8&12e42c53&4&0000"
        ));
        assert!(!instance_is_sony(
            r"HID\VID_045E&PID_02EA&MI_01\7&1a2b3c4d&0&0000"
        ));
        assert!(!instance_is_sony(""));
        // Masquage actif, manette Sony masquée, PulsePS4 non autorisé.
        assert!(is_blocking(true, false, false, true));
        // PulsePS4 autorisé : plus de blocage.
        assert!(!is_blocking(true, false, true, true));
        // Masquage inactif ou aucun appareil Sony masqué : pas de blocage.
        assert!(!is_blocking(false, false, false, true));
        assert!(!is_blocking(true, false, false, false));
        // Liste inversée : seules les applications listées sont bloquées.
        assert!(is_blocking(true, true, true, true));
        assert!(!is_blocking(true, true, false, true));
    }
}
