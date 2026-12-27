/* HidHide : état du pilote de masquage livré avec DS4Windows, lu pour
   l'écran de diagnostic, et ajout de PulsePS4 à la liste blanche. Le registre
   de configuration n'est pas lisible (ACL restrictive voulue) : on interroge
   le pilote par son périphérique de contrôle \\.\HidHide, ouvert le moins
   longtemps possible (il est exclusif : le client de configuration et
   PulsePS4 ne peuvent pas le tenir ensemble). */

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
    /// Entrées de la liste blanche qui n'ont pas la forme d'un chemin
    /// d'application valide, ou qui sont en double : elles empêchent HidHide
    /// Configuration Client de s'ouvrir et sont retirées à la prochaine
    /// écriture de PulsePS4.
    pub invalid_entries: usize,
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

/// Ajoute PulsePS4 à la liste des applications autorisées de HidHide via
/// l'API du pilote (IOCTL_SET_WHITELIST), sans passer par HidHide
/// Configuration Client. Renvoie l'état HidHide relu après l'ajout.
#[cfg(target_os = "windows")]
pub fn allow_self() -> Result<HidHideInfo, String> {
    imp::allow_self()
}

#[cfg(not(target_os = "windows"))]
pub fn allow_self() -> Result<HidHideInfo, String> {
    Err("HidHide n’est pas disponible sur cet OS.".to_string())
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

/// Première chaîne d'une liste MULTI_SZ UTF-16. `QueryDosDeviceW` renvoie la
/// ou les cibles du lecteur sous cette forme : chaque chaîne suivie d'un zéro,
/// puis un zéro final. Seul le premier zéro termine la cible courante ; un zéro
/// gardé dans un nom d'image couperait l'entrée de la liste blanche en deux.
#[cfg(any(target_os = "windows", test))]
pub fn first_utf16_string(words: &[u16]) -> Option<String> {
    let end = words.iter().position(|&word| word == 0)?;
    if end == 0 {
        return None;
    }
    Some(String::from_utf16_lossy(&words[..end]))
}

/// Convertit un chemin DOS (`C:\Dossier\app.exe`) en nom d'image NT
/// (`\Device\HarddiskVolume3\Dossier\app.exe`) avec la cible du lecteur
/// renvoyée par `QueryDosDeviceW`. `None` hors chemin de lecteur local.
#[cfg(any(target_os = "windows", test))]
pub fn nt_path_from_dos(dos_path: &str, device_target: &str) -> Option<String> {
    let clean = dos_path.trim().trim_matches('"');
    let clean = clean.strip_prefix("\\\\?\\").unwrap_or(clean);
    let bytes = clean.as_bytes();
    if clean.contains('\0')
        || bytes.len() < 3
        || !bytes[0].is_ascii_alphabetic()
        || bytes[1] != b':'
        || bytes[2] != b'\\'
    {
        return None;
    }
    // Cible brute acceptée (zéros finaux retirés), mais jamais un zéro au
    // milieu du nom d'image.
    let device = device_target.trim().trim_matches('\0').trim_end_matches('\\');
    if device.contains('\0') || !device.starts_with("\\Device\\") {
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

/// Vrai si une entrée de la liste blanche est exactement le nom d'image NT
/// donné, sans tenir compte de la casse : c'est la seule forme que le pilote
/// HidHide compare au nom d'image du processus.
#[cfg(any(target_os = "windows", test))]
pub fn nt_image_matches(entry: &str, exe_nt: &str) -> bool {
    let entry = normalized_image_name(entry);
    !entry.is_empty() && entry == normalized_image_name(exe_nt)
}

/// Vrai si l'entrée peut figurer dans la liste blanche de HidHide : nom
/// d'image NT (`\Device\Volume\…\app.exe`) ou chemin DOS (`C:\…\app.exe`),
/// terminé par un exécutable. Une entrée tronquée comme
/// `\Device\HarddiskVolume3` ne désigne aucun processus et fait planter
/// HidHide Configuration Client quand il affiche la liste.
#[cfg(any(target_os = "windows", test))]
pub fn is_valid_whitelist_entry(entry: &str) -> bool {
    let entry = entry.trim().trim_matches('"');
    if entry.is_empty() || entry.contains('\0') {
        return false;
    }
    let normalized = entry.replace('/', "\\");
    let parts: Vec<&str> = normalized
        .split('\\')
        .filter(|part| !part.is_empty())
        .collect();
    let rooted = match parts.first() {
        // \Device\<volume>\<fichier>
        Some(first) if first.eq_ignore_ascii_case("device") => parts.len() >= 3,
        // X:\<fichier>
        Some(first) => {
            let bytes = first.as_bytes();
            bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && parts.len() >= 2
        }
        None => false,
    };
    if !rooted {
        return false;
    }
    let Some(name) = parts.last() else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".exe") || lower.ends_with(".com") || lower.ends_with(".bin")
}

/// Liste blanche nettoyée : entrées valides seulement, espaces et guillemets
/// retirés, sans doublon (casse ignorée), dans l'ordre d'origine.
#[cfg(any(target_os = "windows", test))]
pub fn sanitize_whitelist(entries: &[String]) -> Vec<String> {
    let mut kept: Vec<String> = Vec::new();
    for entry in entries {
        let clean = entry.trim().trim_matches('"').trim();
        if !is_valid_whitelist_entry(clean) {
            continue;
        }
        let key = normalized_image_name(clean);
        if kept
            .iter()
            .any(|existing| normalized_image_name(existing) == key)
        {
            continue;
        }
        kept.push(clean.to_string());
    }
    kept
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

/// Liste d'applications autorisées nettoyée et complétée avec PulsePS4 : les
/// entrées valides sont conservées dans l'ordre, les entrées invalides ou en
/// double sont retirées, et PulsePS4 est ajouté en nom d'image NT s'il n'y
/// figure pas déjà sous cette forme. Une entrée DOS qui désignerait PulsePS4
/// ne suffit pas : le pilote ne compare que le nom NT.
#[cfg(any(target_os = "windows", test))]
pub fn whitelist_with_self(existing: &[String], exe_nt: &str) -> Vec<String> {
    let mut entries = sanitize_whitelist(existing);
    if !entries.iter().any(|entry| nt_image_matches(entry, exe_nt)) {
        entries.push(exe_nt.to_string());
    }
    entries
}

/// Encode une liste de chaînes en MULTI_SZ UTF-16 : chaque entrée suivie d'un
/// zéro, puis un zéro final (liste vide : deux zéros).
#[cfg(any(target_os = "windows", test))]
pub fn build_multi_string(entries: &[String]) -> Vec<u16> {
    if entries.is_empty() {
        return vec![0, 0];
    }
    let mut words = Vec::new();
    for entry in entries {
        words.extend(entry.encode_utf16());
        words.push(0);
    }
    words.push(0);
    words
}

/// Message affiché quand le pilote refuse la nouvelle liste blanche : c'est un
/// refus du pilote, pas un client de configuration ouvert.
#[cfg(any(target_os = "windows", test))]
pub fn set_whitelist_error(code: u32) -> String {
    let reason = if code == 5 {
        "accès refusé".to_string()
    } else {
        format!("code {code}")
    };
    format!(
        "HidHide a refusé la modification ({reason}) : ajoute pulseps4.exe à la main dans HidHide Configuration Client."
    )
}

#[cfg(target_os = "windows")]
mod imp {
    use super::{
        build_multi_string, file_label, first_utf16_string, image_name_matches, instance_is_sony,
        is_blocking, is_valid_whitelist_entry, nt_image_matches, nt_path_from_dos,
        parse_multi_string, sanitize_whitelist, set_whitelist_error, whitelist_with_self,
        HidHideInfo,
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
    const IOCTL_SET_WHITELIST: u32 = 0x8001_6004;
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
    /// Sérialise les ouvertures du périphérique de contrôle (exclusif) entre
    /// le fil de diagnostic et le bouton d'autorisation de PulsePS4.
    static DEVICE_LOCK: Mutex<()> = Mutex::new(());

    const BUSY_MESSAGE: &str =
        "HidHide Configuration Client est ouvert : ferme-le, puis réessaie.";

    pub(super) fn status() -> Option<HidHideInfo> {
        {
            let guard = lock_cache();
            if let Some((at, cached)) = guard.as_ref() {
                if at.elapsed() < CACHE_TTL {
                    return cached.clone();
                }
            }
        }
        fresh_status()
    }

    /// Relit l'état du pilote et remplace le cache (le bouton « Autoriser
    /// PulsePS4 dans HidHide » s'en sert pour que l'écran voie la suite tout
    /// de suite).
    fn fresh_status() -> Option<HidHideInfo> {
        let fresh = read_status();
        *lock_cache() = Some((Instant::now(), fresh.clone()));
        fresh
    }

    fn lock_cache() -> std::sync::MutexGuard<'static, Option<(Instant, Option<HidHideInfo>)>> {
        match CACHE.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    fn lock_device() -> std::sync::MutexGuard<'static, ()> {
        match DEVICE_LOCK.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    /// Périphérique de contrôle refermé à la sortie de portée.
    struct ControlHandle(HANDLE);

    impl Drop for ControlHandle {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.0) };
        }
    }

    enum OpenFailure {
        /// Périphérique déjà tenu par un autre programme (HidHide
        /// Configuration Client, généralement).
        Busy,
        /// Périphérique absent ou pilote arrêté.
        Missing,
    }

    /// Ouvre brièvement le périphérique de contrôle (exclusif). Un refus
    /// d'accès (code 5) signifie qu'un autre programme le tient.
    fn open_control() -> Result<HANDLE, OpenFailure> {
        let path: Vec<u16> = CONTROL_DEVICE.encode_utf16().chain(Some(0)).collect();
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
            return Err(if error == ERROR_ACCESS_DENIED {
                OpenFailure::Busy
            } else {
                OpenFailure::Missing
            });
        }
        Ok(handle)
    }

    fn read_status() -> Option<HidHideInfo> {
        let exe_path = std::env::current_exe()
            .map(|path| path.display().to_string())
            .unwrap_or_default();
        let _serial = lock_device();
        let control = match open_control() {
            Ok(handle) => ControlHandle(handle),
            // Périphérique exclusif déjà tenu par un autre programme
            // (HidHide Configuration Client) : le pilote est là, réglages
            // momentanément illisibles.
            Err(OpenFailure::Busy) => {
                return Some(HidHideInfo {
                    loaded: true,
                    busy: true,
                    exe_path,
                    ..HidHideInfo::default()
                });
            }
            // Périphérique absent ou pilote arrêté : HidHide ne filtre rien.
            Err(OpenFailure::Missing) => return None,
        };
        let handle = control.0;
        let active = ioctl_bool(handle, IOCTL_GET_ACTIVE);
        // IOCTL_GET_WLINVERSE n'existe que sur les versions récentes : son
        // absence signifie « liste normale ».
        let inverse = ioctl_bool(handle, IOCTL_GET_WLINVERSE).unwrap_or(false);
        let whitelist = ioctl_list(handle, IOCTL_GET_WHITELIST);
        let blacklist = ioctl_list(handle, IOCTL_GET_BLACKLIST);
        let (Some(active), Some(whitelist), Some(blacklist)) = (active, whitelist, blacklist)
        else {
            return Some(HidHideInfo {
                loaded: true,
                exe_path,
                ..HidHideInfo::default()
            });
        };
        // Entrées saines seulement : celles que PulsePS4 écrirait à nouveau.
        let clean = sanitize_whitelist(&whitelist);
        let invalid_entries = whitelist.len().saturating_sub(clean.len());
        let nt_exe = nt_image_name(&exe_path).filter(|nt| is_valid_whitelist_entry(nt));
        // Le pilote compare le nom d'image NT du processus : une entrée DOS ne
        // l'autorise pas. Le chemin DOS n'est accepté que si le nom NT n'a pas
        // pu être calculé.
        let self_whitelisted = match nt_exe.as_deref() {
            Some(nt) => clean.iter().any(|entry| nt_image_matches(entry, nt)),
            None => clean
                .iter()
                .any(|entry| image_name_matches(entry, &exe_path, None)),
        };
        let hides_ds4 = blacklist.iter().any(|entry| instance_is_sony(entry));
        let blocking = is_blocking(active, inverse, self_whitelisted, hides_ds4);
        Some(HidHideInfo {
            loaded: true,
            readable: true,
            busy: false,
            active,
            inverse,
            whitelisted_apps: clean.iter().map(|entry| file_label(entry)).collect(),
            self_whitelisted,
            invalid_entries,
            hidden_devices: blacklist.len(),
            hides_ds4,
            exe_path,
            blocking,
        })
    }

    /// Ajoute PulsePS4 à la liste blanche du pilote (et retire les entrées
    /// invalides), puis relit l'état pour confirmer que HidHide ne bloque plus
    /// la manette.
    pub(super) fn allow_self() -> Result<HidHideInfo, String> {
        write_allow_self()?;
        let fresh = fresh_status();
        match fresh {
            Some(info) if info.busy => Err(BUSY_MESSAGE.to_string()),
            Some(info) if info.readable && info.invalid_entries > 0 => Err(
                "HidHide a gardé des entrées invalides dans la liste des applications autorisées : ajoute PulsePS4 à la main dans HidHide Configuration Client."
                    .to_string(),
            ),
            Some(info) if info.readable && !info.blocking => Ok(info),
            // Liste inversée : la réparation seule est un succès, même si
            // PulsePS4 y reste (c'est la règle du mode inversé).
            Some(info) if info.readable && info.inverse => Ok(info),
            Some(info) if info.readable => Err("HidHide n’a pas pris en compte l’autorisation : ajoute PulsePS4 à la main dans HidHide Configuration Client.".to_string()),
            _ => Err("HidHide n’a pas répondu après l’autorisation.".to_string()),
        }
    }

    /// Lit la liste blanche, retire les entrées invalides ou en double, y
    /// ajoute le nom d'image NT de PulsePS4 (sauf liste inversée, où l'ajouter
    /// le masquerait), puis écrit la nouvelle liste dans le pilote.
    fn write_allow_self() -> Result<(), String> {
        let exe_path = std::env::current_exe()
            .map(|path| path.display().to_string())
            .unwrap_or_default();
        let Some(nt_exe) = nt_image_name(&exe_path).filter(|nt| is_valid_whitelist_entry(nt))
        else {
            return Err("PulsePS4 n’est pas installé sur un disque local : ajoute-le à la main dans HidHide Configuration Client.".to_string());
        };
        let _serial = lock_device();
        let raw = match open_control() {
            Ok(handle) => handle,
            Err(OpenFailure::Busy) => return Err(BUSY_MESSAGE.to_string()),
            Err(OpenFailure::Missing) => {
                return Err("HidHide n’est pas installé ou ne répond pas.".to_string())
            }
        };
        let handle = ControlHandle(raw);
        let inverse = ioctl_bool(raw, IOCTL_GET_WLINVERSE).unwrap_or(false);
        let Some(current) = ioctl_list(raw, IOCTL_GET_WHITELIST) else {
            return Err(
                "Impossible de lire la liste des applications autorisées de HidHide."
                    .to_string(),
            );
        };
        let next = if inverse {
            sanitize_whitelist(&current)
        } else {
            whitelist_with_self(&current, &nt_exe)
        };
        if next == current {
            return Ok(());
        }
        let words = build_multi_string(&next);
        let bytes = u32::try_from(words.len() * 2)
            .map_err(|_| "Liste des applications autorisées de HidHide trop grande.".to_string())?;
        let mut returned: u32 = 0;
        let ok = unsafe {
            DeviceIoControl(
                raw,
                IOCTL_SET_WHITELIST,
                words.as_ptr() as *mut _,
                bytes,
                ptr::null_mut(),
                0,
                &mut returned,
                ptr::null_mut(),
            )
        };
        if ok == 0 {
            let error = unsafe { GetLastError() };
            return Err(set_whitelist_error(error));
        }
        // Referme le périphérique avant la relecture de l'état.
        drop(handle);
        Ok(())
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
        // QueryDosDeviceW renvoie une liste MULTI_SZ : la cible, un zéro, puis
        // un zéro final. Garder le premier zéro comme terminaison (jamais dans
        // le nom d'image : la liste blanche serait coupée en deux entrées).
        let stored = (len as usize).min(target.len());
        let device = first_utf16_string(&target[..stored])?;
        nt_path_from_dos(clean, &device)
    }
}

#[cfg(test)]
mod tests {
    use super::{
        build_multi_string, file_label, first_utf16_string, image_name_matches, instance_is_sony,
        is_blocking, is_valid_whitelist_entry, nt_image_matches, nt_path_from_dos,
        parse_multi_string, sanitize_whitelist, set_whitelist_error, whitelist_with_self,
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

    #[test]
    fn whitelist_keeps_entries_and_adds_pulseps4_once() {
        let dos = r"C:\Program Files\PulsePS4\pulseps4.exe";
        let nt = r"\Device\HarddiskVolume3\Program Files\PulsePS4\pulseps4.exe";
        let existing = vec![r"\Device\HarddiskVolume3\DS4Windows\DS4Windows.exe".to_string()];
        // PulsePS4 est ajouté en nom d'image NT, après les entrées existantes.
        let next = whitelist_with_self(&existing, nt);
        assert_eq!(next.len(), 2);
        assert_eq!(next[0], existing[0]);
        assert_eq!(next[1], nt);
        // Déjà autorisé en nom NT (casse différente) : aucun doublon.
        let already = vec![
            existing[0].clone(),
            r"\DEVICE\HARDDISKVOLUME3\PROGRAM FILES\PULSEPS4\PULSEPS4.EXE".to_string(),
        ];
        assert!(nt_image_matches(
            r"\DEVICE\HARDDISKVOLUME3\PROGRAM FILES\PULSEPS4\PULSEPS4.EXE",
            nt
        ));
        assert_eq!(whitelist_with_self(&already, nt), already);
        // Une entrée DOS ne suffit pas : le pilote ne compare que le nom NT.
        assert!(!nt_image_matches(dos, nt));
        let dos_entry = vec![dos.to_string()];
        assert_eq!(
            whitelist_with_self(&dos_entry, nt),
            vec![dos.to_string(), nt.to_string()]
        );
        // Liste vide : PulsePS4 seul.
        assert_eq!(whitelist_with_self(&[], nt), vec![nt.to_string()]);
        // Encodage MULTI_SZ : chaque entrée suivie d'un zéro, puis un zéro final.
        let words = build_multi_string(&next);
        assert_eq!(&words[words.len() - 2..], &[0, 0]);
        assert_eq!(parse_multi_string(&words, words.len()), next);
        assert_eq!(build_multi_string(&[]), vec![0, 0]);
        // Chemin non ASCII (dossier utilisateur accentué) : aller-retour intact.
        let accented =
            vec![r"\Device\HarddiskVolume3\Utilisateurs\Élodie\pulseps4.exe".to_string()];
        let words = build_multi_string(&accented);
        assert_eq!(parse_multi_string(&words, words.len()), accented);
        // Un refus du pilote n'est jamais annoncé comme un client ouvert.
        assert!(set_whitelist_error(5).contains("accès refusé"));
        assert!(set_whitelist_error(5).contains("HidHide Configuration Client"));
        assert!(set_whitelist_error(87).contains("code 87"));
    }

    #[test]
    fn dos_device_target_keeps_only_first_multi_string_entry() {
        // Ce que QueryDosDeviceW écrit pour "C:" : la cible, un zéro, puis un
        // zéro final. Sans découpe au premier zéro, le nom d'image NT
        // contenait un zéro et la liste blanche était coupée en deux.
        let mut words: Vec<u16> = r"\Device\HarddiskVolume3".encode_utf16().collect();
        words.extend([0, 0]);
        let device = first_utf16_string(&words).expect("cible du lecteur");
        assert_eq!(device, r"\Device\HarddiskVolume3");
        // Plusieurs cibles (anciennes lettres) : la première compte.
        let mut stacked = words.clone();
        stacked.extend(r"\Device\HarddiskVolume9".encode_utf16());
        stacked.extend([0, 0]);
        assert_eq!(
            first_utf16_string(&stacked).expect("première cible"),
            r"\Device\HarddiskVolume3"
        );
        assert_eq!(first_utf16_string(&[0, 0]), None);
        // Tolérance : une cible brute avec ses zéros finaux donne le même nom.
        let dos = r"C:\Users\Admin\AppData\Local\PulsePS4\pulseps4.exe";
        let nt = nt_path_from_dos(dos, &format!("{device}\0\0")).expect("nom NT");
        assert_eq!(
            nt,
            r"\Device\HarddiskVolume3\Users\Admin\AppData\Local\PulsePS4\pulseps4.exe"
        );
        assert!(!nt.contains('\0'));
        // Un zéro au milieu d'une cible est refusé.
        assert_eq!(nt_path_from_dos(dos, "\\Device\\HarddiskVolume3\0\\x"), None);
    }

    #[test]
    fn broken_split_entries_are_repaired_on_write() {
        let nt = r"\Device\HarddiskVolume3\Users\Admin\AppData\Local\PulsePS4\pulseps4.exe";
        // Ancien bug : un zéro dans l'entrée du bouton la coupait en deux.
        let broken = format!(
            "{}{}",
            r"\Device\HarddiskVolume3",
            "\0\\Users\\Admin\\AppData\\Local\\PulsePS4\\pulseps4.exe"
        );
        let words = build_multi_string(&[broken]);
        let split = parse_multi_string(&words, words.len());
        assert_eq!(split.len(), 2);
        assert_eq!(split[0], r"\Device\HarddiskVolume3");
        assert_eq!(
            split[1],
            r"\Users\Admin\AppData\Local\PulsePS4\pulseps4.exe"
        );
        assert!(!is_valid_whitelist_entry(&split[0]));
        assert!(!is_valid_whitelist_entry(&split[1]));
        // La liste réelle de l'écran F8 : deux entrées saines, les deux
        // restes coupés, puis PulsePS4 ajouté proprement.
        let existing = vec![
            r"\Device\HarddiskVolume3\Program Files\Nefarius Software Solutions\HidHide\x64\HidHideClient.exe".to_string(),
            r"\Device\HarddiskVolume3\DS4Windows\DS4Windows.exe".to_string(),
            split[0].clone(),
            split[1].clone(),
        ];
        let next = whitelist_with_self(&existing, nt);
        assert_eq!(next.len(), 3);
        assert_eq!(next[0], existing[0]);
        assert_eq!(next[1], existing[1]);
        assert_eq!(next[2], nt);
        // Le MULTI_SZ écrit contient des entrées complètes, sans coupure.
        let words = build_multi_string(&next);
        assert_eq!(parse_multi_string(&words, words.len()), next);
    }

    #[test]
    fn whitelist_entries_are_validated_and_deduplicated() {
        // Entrées valides : nom d'image NT ou chemin DOS, avec un exécutable.
        assert!(is_valid_whitelist_entry(
            r"\Device\HarddiskVolume3\DS4Windows\DS4Windows.exe"
        ));
        assert!(is_valid_whitelist_entry(r"\DEVICE\HarddiskVolume3\Apps\Tool.COM"));
        assert!(is_valid_whitelist_entry(r"\Device\HarddiskVolume3\Apps\Run.bin"));
        assert!(is_valid_whitelist_entry(
            r"C:\Program Files\PulsePS4\pulseps4.exe"
        ));
        assert!(is_valid_whitelist_entry(r"C:/Tools/app.exe"));
        // Entrées invalides : volume seul, fragment sans racine, nom nu,
        // extension non exécutable, zéro interne.
        assert!(!is_valid_whitelist_entry(r"\Device\HarddiskVolume3"));
        assert!(!is_valid_whitelist_entry(r"\Device\HarddiskVolume3\"));
        assert!(!is_valid_whitelist_entry(
            r"\Users\Admin\AppData\Local\PulsePS4\pulseps4.exe"
        ));
        assert!(!is_valid_whitelist_entry("pulseps4.exe"));
        assert!(!is_valid_whitelist_entry(
            r"\Device\HarddiskVolume3\Apps\readme.txt"
        ));
        assert!(!is_valid_whitelist_entry(
            "\\Device\\HarddiskVolume3\\Apps\\a\0.exe"
        ));
        assert!(!is_valid_whitelist_entry(""));
        assert!(!is_valid_whitelist_entry(r"C:\"));
        // Nettoyage : ordre conservé, doublons et entrées invalides retirés.
        let entries = vec![
            "  \\Device\\HarddiskVolume3\\Apps\\Game.exe  ".to_string(),
            r"\Device\HarddiskVolume3".to_string(),
            r"\Device\HarddiskVolume3\APPS\GAME.EXE".to_string(),
            r"\Users\Admin\Fragment.exe".to_string(),
            r"\Device\HarddiskVolume3\Apps\Other.exe".to_string(),
        ];
        let clean = sanitize_whitelist(&entries);
        assert_eq!(
            clean,
            vec![
                r"\Device\HarddiskVolume3\Apps\Game.exe".to_string(),
                r"\Device\HarddiskVolume3\Apps\Other.exe".to_string(),
            ]
        );
    }
}
