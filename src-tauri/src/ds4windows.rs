/* DS4Windows : lancement automatique de DS4Windows avec PulsePS4 (Windows).
   DS4Windows est une application tierce (.NET) qui lit la DualShock 4 et
   l'émule en manette Xbox 360 (pilote ViGEmBus) pour les jeux qui ne savent
   pas lire une manette PlayStation. PulsePS4 ne l'embarque pas : quand le
   réglage est activé, il le lance depuis son dossier (-m : réduit dans la
   zone de notification) s'il ne tourne pas déjà, et l'arrête proprement
   (« -command shutdown ») à sa fermeture s'il l'a lancé lui-même. Un
   DS4Windows déjà lancé par l'utilisateur n'est jamais relancé ni arrêté.
   Hors Windows, les commandes répondent « non pris en charge ». */

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

use crate::{load_json_with_backup, save_json_atomic};

/// Fichier des réglages du launcher, dans le dossier de données de l'app.
const SETTINGS_FILE: &str = "settings.json";

/// Noms d'exécutable acceptés : DS4Windows.exe, et DS4Win.exe des anciennes
/// versions.
const DS4WINDOWS_EXE_NAMES: [&str; 2] = ["DS4Windows.exe", "DS4Win.exe"];

/// Réglages persistants du launcher.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct LauncherSettings {
    /// Lancer DS4Windows en même temps que PulsePS4.
    #[serde(default)]
    pub ds4windows_enabled: bool,
    /// Chemin choisi à la main vers DS4Windows.exe (vide : détection automatique).
    #[serde(default)]
    pub ds4windows_path: String,
}

/// État de DS4Windows vu par PulsePS4 (écran F8).
#[derive(Clone, Debug, Default, Serialize)]
pub struct Ds4WindowsInfo {
    /// Système pris en charge (Windows uniquement).
    pub supported: bool,
    /// DS4Windows.exe a été trouvé (détection automatique ou chemin choisi).
    pub installed: bool,
    /// Chemin de DS4Windows.exe utilisé (vide si introuvable).
    pub path: String,
    /// Un chemin a été choisi à la main.
    pub custom_path: bool,
    /// Un processus DS4Windows tourne actuellement.
    pub running: bool,
    /// PulsePS4 a lancé ce processus et peut l'arrêter.
    pub owned: bool,
    /// Réglage : lancer DS4Windows avec PulsePS4.
    pub enabled: bool,
    /// Dernière erreur de lancement ou d'arrêt (vide si aucune).
    pub error: String,
}

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("app_data_dir indisponible: {error}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("création de {} impossible: {error}", dir.display()))?;
    Ok(dir.join(SETTINGS_FILE))
}

fn load_settings(app: &tauri::AppHandle) -> Result<LauncherSettings, String> {
    let path = settings_path(app)?;
    Ok(load_json_with_backup::<LauncherSettings>(&path)?.unwrap_or_default())
}

fn save_settings(app: &tauri::AppHandle, settings: &LauncherSettings) -> Result<(), String> {
    let path = settings_path(app)?;
    let raw = serde_json::to_string_pretty(settings).map_err(|error| error.to_string())?;
    save_json_atomic(&path, &raw)
}

/// Vrai si le chemin désigne un exécutable DS4Windows (DS4Windows.exe ou
/// DS4Win.exe), quel que soit le dossier. Les deux séparateurs (`\` et `/`)
/// sont reconnus, pour que les chemins Windows se testent sur tout système.
pub fn is_ds4windows_exe(path: &Path) -> bool {
    let raw = path.to_string_lossy();
    let name = raw.rsplit(['\\', '/']).next().unwrap_or_default();
    if name.is_empty() {
        return false;
    }
    let lower = name.to_ascii_lowercase();
    DS4WINDOWS_EXE_NAMES
        .iter()
        .any(|known| lower == known.to_ascii_lowercase())
}

/// DS4Windows.exe directement dans `dir`, ou dans un sous-dossier (archive
/// décompressée, dossier `DS4Windows` d'un dossier d'outils) quand `depth`
/// le permet.
#[cfg(any(target_os = "windows", test))]
pub fn find_ds4windows_in(dir: &Path, depth: u8) -> Option<PathBuf> {
    if let Some(found) = find_direct_or_nested(dir) {
        return Some(found);
    }
    if depth == 0 || !dir.is_dir() {
        return None;
    }
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if let Some(found) = find_direct_or_nested(&path) {
            return Some(found);
        }
    }
    None
}

/// DS4Windows.exe dans `dir`, puis dans `dir\DS4Windows\`.
#[cfg(any(target_os = "windows", test))]
fn find_direct_or_nested(dir: &Path) -> Option<PathBuf> {
    for name in DS4WINDOWS_EXE_NAMES {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    let nested = dir.join("DS4Windows");
    for name in DS4WINDOWS_EXE_NAMES {
        let candidate = nested.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// Chemin d'exécutable d'une valeur `DisplayIcon` du registre Windows
/// (`C:\DS4Windows\DS4Windows.exe,0` ou `"C:\...\DS4Windows.exe"`).
#[cfg(any(target_os = "windows", test))]
pub fn display_icon_path(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let without_index = match trimmed.rsplit_once(',') {
        Some((head, tail)) if tail.trim().parse::<i32>().is_ok() => head,
        _ => trimmed,
    };
    let cleaned = without_index.trim().trim_matches('"').trim();
    if cleaned.is_empty() {
        return None;
    }
    let path = PathBuf::from(cleaned);
    is_ds4windows_exe(&path).then_some(path)
}

#[cfg(target_os = "windows")]
mod imp {
    use super::{Ds4WindowsInfo, LauncherSettings, display_icon_path, find_ds4windows_in, is_ds4windows_exe};
    use std::path::{Path, PathBuf};
    use std::process::{Child, Command, Stdio};
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, Instant};

    /// Durée de vie du chemin trouvé par la détection automatique.
    const DETECT_TTL: Duration = Duration::from_secs(15);
    /// Attente maximale de l'arrêt propre de DS4Windows à la fermeture.
    const SHUTDOWN_WAIT: Duration = Duration::from_millis(2500);
    /// CREATE_NEW_PROCESS_GROUP : DS4Windows ne dépend pas du groupe de
    /// processus de PulsePS4 et reste lancé tant que le jeu tourne.
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

    struct Owned {
        path: PathBuf,
        child: Child,
    }

    static OWNED: Mutex<Option<Owned>> = Mutex::new(None);
    static DETECT_CACHE: Mutex<Option<(Instant, Option<PathBuf>)>> = Mutex::new(None);
    static LAST_ERROR: Mutex<Option<String>> = Mutex::new(None);
    /// Sérialise vérification + lancement : deux appels rapprochés ne lancent
    /// jamais un second DS4Windows (qui réveillerait sa fenêtre existante).
    static ENSURE_LOCK: Mutex<()> = Mutex::new(());
    /// Un jeu tourne encore après la fermeture de PulsePS4 : DS4Windows reste
    /// lancé pour lui.
    static KEEP_RUNNING: AtomicBool = AtomicBool::new(false);
    /// PulsePS4 se ferme : un lancement en cours ne doit plus aboutir.
    static EXITING: AtomicBool = AtomicBool::new(false);

    fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
        mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn set_error(message: Option<String>) {
        *lock(&LAST_ERROR) = message;
    }

    pub(super) fn clear_error() {
        set_error(None);
    }

    pub(super) fn invalidate_detection() {
        *lock(&DETECT_CACHE) = None;
    }

    /// Vrai si le processus lancé par PulsePS4 tourne encore. Un processus
    /// terminé (fermé par l'utilisateur) libère la propriété.
    fn owned_alive() -> bool {
        let mut guard = lock(&OWNED);
        let Some(owned) = guard.as_mut() else {
            return false;
        };
        match owned.child.try_wait() {
            Ok(None) => true,
            Ok(Some(_)) | Err(_) => {
                *guard = None;
                false
            }
        }
    }

    fn owned_path() -> Option<PathBuf> {
        let guard = lock(&OWNED);
        guard.as_ref().map(|owned| owned.path.clone())
    }

    /// Processus DS4Windows en cours : (PID, chemin de l'exécutable s'il est
    /// lisible), le processus principal (plus petit PID) en premier. Scan
    /// neuf : sert avant un lancement, jamais dans la boucle de l'écran F8.
    fn running_processes() -> Vec<(u32, Option<PathBuf>)> {
        let mut system = sysinfo::System::new();
        system.refresh_processes_specifics(
            sysinfo::ProcessesToUpdate::All,
            true,
            sysinfo::ProcessRefreshKind::new().with_exe(sysinfo::UpdateKind::OnlyIfNotSet),
        );
        let mut found: Vec<(u32, Option<PathBuf>)> = Vec::new();
        for (pid, process) in system.processes() {
            let name = process.name().to_string_lossy().to_string();
            let Some((label, _, _)) = crate::blockers::rule_for(&name) else {
                continue;
            };
            if label != "DS4Windows" {
                continue;
            }
            let exe = process
                .exe()
                .filter(|path| is_ds4windows_exe(path))
                .map(Path::to_path_buf);
            found.push((pid.as_u32(), exe));
        }
        found.sort_by_key(|(pid, _)| *pid);
        found
    }

    fn auto_detect() -> Option<PathBuf> {
        {
            let guard = lock(&DETECT_CACHE);
            if let Some((at, cached)) = guard.as_ref() {
                if at.elapsed() < DETECT_TTL {
                    match cached {
                        Some(path) if path.is_file() => return Some(path.clone()),
                        Some(_) => {}
                        None => return None,
                    }
                }
            }
        }
        let found = detect_now();
        *lock(&DETECT_CACHE) = Some((Instant::now(), found.clone()));
        found
    }

    /// Dossiers consultés : processus en cours, dossiers habituels, racines
    /// des disques locaux, puis registre (installation avec installateur).
    fn detect_now() -> Option<PathBuf> {
        if let Some(exe) = running_processes().into_iter().find_map(|(_, exe)| exe) {
            return Some(exe);
        }

        let mut roots: Vec<(PathBuf, u8)> = Vec::new();
        for variable in [
            "ProgramFiles",
            "ProgramFiles(x86)",
            "LOCALAPPDATA",
            "APPDATA",
        ] {
            if let Some(root) = std::env::var_os(variable) {
                roots.push((PathBuf::from(root), 1));
            }
        }
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            let home = PathBuf::from(profile);
            roots.push((home.clone(), 1));
            roots.push((home.join("Downloads"), 1));
            roots.push((home.join("Desktop"), 1));
            roots.push((home.join("Documents"), 1));
        }
        if let Some(drive) = std::env::var_os("SystemDrive") {
            let drive = drive.to_string_lossy();
            let root = drive.trim_end_matches(['\\', '/']);
            if !root.is_empty() {
                roots.push((PathBuf::from(format!("{root}\\")), 1));
            }
        }
        // Disques fixes uniquement : un lecteur amovible ou réseau absent ne
        // doit jamais ralentir la détection.
        let disks = sysinfo::Disks::new_with_refreshed_list();
        for disk in disks.list() {
            if disk.is_removable() {
                continue;
            }
            roots.push((disk.mount_point().to_path_buf(), 1));
        }
        if let Some(directory) = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(Path::to_path_buf))
        {
            roots.push((directory, 1));
        }
        for (root, depth) in roots {
            if let Some(found) = find_ds4windows_in(&root, depth) {
                return Some(found);
            }
        }
        registry_path()
    }

    /// Installateur Windows : entrée « App Paths » ou entrée de désinstallation
    /// portant le nom DS4Windows.
    fn registry_path() -> Option<PathBuf> {
        use winreg::RegKey;
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY};

        for (hive, view) in [
            (HKEY_CURRENT_USER, KEY_READ),
            (HKEY_LOCAL_MACHINE, KEY_READ),
            (HKEY_LOCAL_MACHINE, KEY_READ | KEY_WOW64_32KEY),
        ] {
            let root = RegKey::predef(hive);
            let app_paths = format!(
                "Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\{}",
                super::DS4WINDOWS_EXE_NAMES[0]
            );
            let Ok(key) = root.open_subkey_with_flags(&app_paths, view) else {
                continue;
            };
            let Ok(raw) = key.get_value::<String, _>("") else {
                continue;
            };
            let cleaned = raw.trim().trim_matches('"');
            let path = PathBuf::from(cleaned);
            if path.is_file() && is_ds4windows_exe(&path) {
                return Some(path);
            }
        }

        for (hive, view) in [
            (HKEY_CURRENT_USER, KEY_READ),
            (HKEY_LOCAL_MACHINE, KEY_READ),
            (HKEY_LOCAL_MACHINE, KEY_READ | KEY_WOW64_32KEY),
        ] {
            let root = RegKey::predef(hive);
            let Ok(uninstall) = root.open_subkey_with_flags(
                "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
                view,
            ) else {
                continue;
            };
            for name in uninstall.enum_keys().flatten() {
                let Ok(entry) = uninstall.open_subkey_with_flags(&name, view) else {
                    continue;
                };
                let display: String = entry.get_value("DisplayName").unwrap_or_default();
                if !display.to_ascii_lowercase().contains("ds4windows") {
                    continue;
                }
                if let Ok(icon) = entry.get_value::<String, _>("DisplayIcon") {
                    if let Some(path) = display_icon_path(&icon) {
                        if path.is_file() {
                            return Some(path);
                        }
                    }
                }
                if let Ok(location) = entry.get_value::<String, _>("InstallLocation") {
                    let dir = PathBuf::from(location.trim().trim_matches('"'));
                    if let Some(path) = find_ds4windows_in(&dir, 0) {
                        return Some(path);
                    }
                }
            }
        }
        None
    }

    /// Chemin de DS4Windows : chemin choisi s'il est valide, sinon détection
    /// automatique (qui se rabat aussi sur la détection si le chemin choisi a
    /// disparu).
    pub(super) fn resolve_exe(settings: &LauncherSettings) -> Option<PathBuf> {
        let custom = settings.ds4windows_path.trim().trim_matches('"');
        if !custom.is_empty() {
            let path = PathBuf::from(custom);
            if path.is_file() && is_ds4windows_exe(&path) {
                return Some(path);
            }
        }
        auto_detect()
    }

    /// Lance un programme détaché depuis son propre dossier (DLL et réglages
    /// de DS4Windows inclus), sans fenêtre de console.
    fn spawn_detached(exe: &Path, args: &[&str]) -> Result<Child, String> {
        use std::os::windows::process::CommandExt;
        let dir = exe
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."));
        let mut command = Command::new(exe);
        command
            .current_dir(dir)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NEW_PROCESS_GROUP);
        command.spawn().map_err(|error| error.to_string())
    }

    fn start(exe: &Path) -> Result<(), String> {
        let child = spawn_detached(exe, &["-m"])?;
        *lock(&OWNED) = Some(Owned {
            path: exe.to_path_buf(),
            child,
        });
        clear_error();
        Ok(())
    }

    /// Lance DS4Windows s'il est introuvable parmi les processus en cours et
    /// qu'un exécutable a été trouvé. Ne lance jamais un second exemplaire.
    pub(super) fn ensure_running(settings: &LauncherSettings) -> Result<(), String> {
        let _serial = lock(&ENSURE_LOCK);
        if EXITING.load(Ordering::SeqCst) {
            return Ok(());
        }
        if owned_alive() || !running_processes().is_empty() {
            clear_error();
            return Ok(());
        }
        let Some(exe) = resolve_exe(settings) else {
            let message = if settings.ds4windows_path.trim().is_empty() {
                "DS4Windows est introuvable : installe-le ou choisis DS4Windows.exe dans l’écran F8."
                    .to_string()
            } else {
                "DS4Windows est introuvable au chemin choisi : choisis à nouveau DS4Windows.exe."
                    .to_string()
            };
            set_error(Some(message.clone()));
            return Err(message);
        };
        if let Err(error) = start(&exe) {
            let message = format!("DS4Windows n’a pas pu être lancé : {error}");
            set_error(Some(message.clone()));
            return Err(message);
        }
        Ok(())
    }

    /// Arrête le DS4Windows lancé par PulsePS4 avec sa commande d'arrêt propre
    /// (les manettes sont déconnectées et la configuration est enregistrée).
    /// Un DS4Windows lancé par l'utilisateur n'est jamais touché.
    fn stop_owned() {
        let taken = {
            let mut guard = lock(&OWNED);
            guard.take().map(|owned| (owned.path, owned.child))
        };
        let Some((path, mut child)) = taken else {
            return;
        };
        if !matches!(child.try_wait(), Ok(None)) {
            return;
        }
        match spawn_detached(&path, &["-command", "shutdown"]) {
            Ok(mut helper) => {
                // Le client IPC rend la main dès que la commande est envoyée.
                let deadline = Instant::now() + Duration::from_secs(1);
                while Instant::now() < deadline {
                    match helper.try_wait() {
                        Ok(Some(_)) | Err(_) => break,
                        Ok(None) => std::thread::sleep(Duration::from_millis(40)),
                    }
                }
            }
            Err(error) => eprintln!("[DS4Windows] demande d’arrêt impossible : {error}"),
        }
        // Laisse le processus principal se fermer proprement ; jamais tué de
        // force pour ne pas abîmer sa configuration.
        let deadline = Instant::now() + SHUTDOWN_WAIT;
        while Instant::now() < deadline {
            match child.try_wait() {
                Ok(Some(_)) | Err(_) => return,
                Ok(None) => std::thread::sleep(Duration::from_millis(80)),
            }
        }
        eprintln!("[DS4Windows] n’a pas répondu à la demande d’arrêt");
        // Toujours vivant : PulsePS4 garde la propriété pour réessayer plus tard.
        let mut guard = lock(&OWNED);
        if guard.is_none() {
            *guard = Some(Owned { path, child });
        }
    }

    /// Arrête DS4Windows, sauf si un jeu tourne encore ou si PulsePS4 a
    /// quitté pendant une partie.
    pub(super) fn stop_owned_unless_gaming() {
        if KEEP_RUNNING.load(Ordering::SeqCst) || crate::game_session_active() {
            return;
        }
        stop_owned();
    }

    /// Réglage désactivé : attend la fin d'un éventuel lancement en cours,
    /// sans empêcher une réactivation immédiate.
    pub(super) fn stop_owned_unless_gaming_now() {
        let _serial = lock(&ENSURE_LOCK);
        stop_owned_unless_gaming();
    }

    /// PulsePS4 se ferme : plus aucun lancement ne doit aboutir, puis arrêt du
    /// DS4Windows lancé par PulsePS4 (sauf partie en cours).
    pub(super) fn shutdown_if_owned() {
        if KEEP_RUNNING.load(Ordering::SeqCst) || crate::game_session_active() {
            return;
        }
        // Un seul essai : quit_app puis la destruction de la fenêtre appellent
        // toutes deux cette fonction.
        if EXITING.swap(true, Ordering::SeqCst) {
            return;
        }
        let _serial = lock(&ENSURE_LOCK);
        stop_owned();
    }

    pub(super) fn keep_running_after_exit() {
        KEEP_RUNNING.store(true, Ordering::SeqCst);
    }

    pub(super) fn status(settings: &LauncherSettings, custom_path: bool) -> Ds4WindowsInfo {
        let is_owned = owned_alive();
        let exe = (if is_owned { owned_path() } else { None }).or_else(|| resolve_exe(settings));
        let running = is_owned
            || crate::blockers::running()
                .iter()
                .any(|program| program.label == "DS4Windows");
        Ds4WindowsInfo {
            supported: true,
            installed: exe.is_some(),
            path: exe
                .map(|path| path.display().to_string())
                .unwrap_or_default(),
            custom_path,
            running,
            owned: is_owned,
            enabled: settings.ds4windows_enabled,
            error: if settings.ds4windows_enabled {
                lock(&LAST_ERROR).clone().unwrap_or_default()
            } else {
                String::new()
            },
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::{Ds4WindowsInfo, LauncherSettings};
    use std::path::PathBuf;

    pub(super) fn resolve_exe(_settings: &LauncherSettings) -> Option<PathBuf> {
        None
    }

    pub(super) fn ensure_running(_settings: &LauncherSettings) -> Result<(), String> {
        Ok(())
    }

    pub(super) fn stop_owned_unless_gaming() {}

    pub(super) fn stop_owned_unless_gaming_now() {}

    pub(super) fn shutdown_if_owned() {}

    pub(super) fn keep_running_after_exit() {}

    pub(super) fn clear_error() {}

    pub(super) fn invalidate_detection() {}

    pub(super) fn status(_settings: &LauncherSettings, custom_path: bool) -> Ds4WindowsInfo {
        Ds4WindowsInfo {
            supported: false,
            custom_path,
            ..Ds4WindowsInfo::default()
        }
    }
}

/// État courant de DS4Windows pour l'écran F8.
pub fn status(app: &tauri::AppHandle) -> Ds4WindowsInfo {
    match load_settings(app) {
        Ok(settings) => {
            let custom_path = !settings.ds4windows_path.trim().is_empty();
            imp::status(&settings, custom_path)
        }
        Err(error) => {
            eprintln!("[DS4Windows] réglages illisibles : {error}");
            imp::status(&LauncherSettings::default(), false)
        }
    }
}

/// Lance DS4Windows au démarrage de PulsePS4 si le réglage est activé. Le
/// travail se fait hors du fil de démarrage : disques et processus ne
/// retardent pas l'ouverture de la fenêtre.
pub fn autostart(app: &tauri::AppHandle) {
    let settings = match load_settings(app) {
        Ok(settings) => settings,
        Err(error) => {
            eprintln!("[DS4Windows] réglages illisibles : {error}");
            return;
        }
    };
    if !settings.ds4windows_enabled {
        return;
    }
    std::thread::spawn(move || {
        if let Err(error) = imp::ensure_running(&settings) {
            eprintln!("[DS4Windows] {error}");
        }
    });
}

/// Avant de lancer un jeu : relance DS4Windows s'il a été fermé entre-temps.
pub fn ensure_for_game(app: &tauri::AppHandle) {
    let Ok(settings) = load_settings(app) else {
        return;
    };
    if !settings.ds4windows_enabled {
        return;
    }
    if let Err(error) = imp::ensure_running(&settings) {
        eprintln!("[DS4Windows] {error}");
    }
}

/// Ferme DS4Windows si PulsePS4 l'a lancé et qu'aucun jeu ne tourne.
pub fn shutdown_if_owned() {
    imp::shutdown_if_owned();
}

/// Un jeu tourne encore après la fermeture de PulsePS4 : garde DS4Windows.
pub fn keep_running_after_exit() {
    imp::keep_running_after_exit();
}

/// État de DS4Windows pour l'écran F8. Commande asynchrone : la détection
/// (processus, dossiers, registre) ne bloque jamais le fil de la fenêtre.
#[tauri::command]
pub async fn ds4windows_status(app: tauri::AppHandle) -> Ds4WindowsInfo {
    status(&app)
}

/// Active ou désactive le lancement automatique. L'activation exige un
/// DS4Windows introuvable ; elle le lance tout de suite s'il ne tourne pas.
#[tauri::command]
pub async fn ds4windows_set_enabled(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<Ds4WindowsInfo, String> {
    if !cfg!(target_os = "windows") {
        return Err("DS4Windows n’est disponible que sous Windows.".to_string());
    }
    let mut settings = load_settings(&app)?;
    if enabled {
        if imp::resolve_exe(&settings).is_none() {
            return Err(
                "DS4Windows est introuvable. Choisis DS4Windows.exe dans son dossier d’installation."
                    .to_string(),
            );
        }
        settings.ds4windows_enabled = true;
        save_settings(&app, &settings)?;
        if let Err(error) = imp::ensure_running(&settings) {
            // Rien n'a été lancé : le réglage reste désactivé.
            settings.ds4windows_enabled = false;
            let _ = save_settings(&app, &settings);
            return Err(error);
        }
    } else {
        settings.ds4windows_enabled = false;
        save_settings(&app, &settings)?;
        imp::clear_error();
        imp::stop_owned_unless_gaming_now();
    }
    Ok(status(&app))
}

/// Enregistre le chemin choisi vers DS4Windows.exe (vide : détection
/// automatique). Si le lancement automatique est actif, DS4Windows est lancé
/// aussitôt quand il ne tourne pas.
#[tauri::command]
pub async fn ds4windows_set_path(
    app: tauri::AppHandle,
    path: String,
) -> Result<Ds4WindowsInfo, String> {
    if !cfg!(target_os = "windows") {
        return Err("DS4Windows n’est disponible que sous Windows.".to_string());
    }
    let clean = path.trim().trim_matches('"').trim().to_string();
    let mut settings = load_settings(&app)?;
    if clean.is_empty() {
        settings.ds4windows_path.clear();
    } else {
        let candidate = PathBuf::from(&clean);
        if !candidate.is_file() {
            return Err(format!("Fichier introuvable : {clean}"));
        }
        if !is_ds4windows_exe(&candidate) {
            return Err(
                "Ce fichier n’est pas DS4Windows.exe. Choisis DS4Windows.exe dans le dossier de DS4Windows."
                    .to_string(),
            );
        }
        settings.ds4windows_path = clean;
    }
    save_settings(&app, &settings)?;
    imp::clear_error();
    imp::invalidate_detection();
    if settings.ds4windows_enabled {
        imp::ensure_running(&settings)?;
    }
    Ok(status(&app))
}

/// Bouton « Ouvrir DS4Windows maintenant » : lance DS4Windows sans attendre
/// le prochain démarrage de PulsePS4.
#[tauri::command]
pub async fn ds4windows_open(app: tauri::AppHandle) -> Result<Ds4WindowsInfo, String> {
    if !cfg!(target_os = "windows") {
        return Err("DS4Windows n’est disponible que sous Windows.".to_string());
    }
    let settings = load_settings(&app)?;
    imp::ensure_running(&settings)?;
    Ok(status(&app))
}

/// Arrête le DS4Windows lancé par PulsePS4 avant une mise à jour ou une
/// fermeture demandée par le launcher. Sans effet sur un DS4Windows lancé par
/// l'utilisateur ou pendant une partie.
#[tauri::command]
pub async fn ds4windows_shutdown() {
    shutdown_if_owned();
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn temp_root(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "ps4-launcher-{label}-{}",
            Uuid::new_v4()
        ));
        std::fs::create_dir_all(&root).expect("dossier temporaire");
        root
    }

    #[test]
    fn ds4windows_executable_names_are_recognized() {
        assert!(is_ds4windows_exe(Path::new(r"C:\DS4Windows\DS4Windows.exe")));
        assert!(is_ds4windows_exe(Path::new(r"D:\Tools\DS4Win.exe")));
        assert!(is_ds4windows_exe(Path::new(r"C:\DS4Windows\ds4windows.EXE")));
        // Un autre exécutable du même dossier n'est jamais pris pour DS4Windows.
        assert!(!is_ds4windows_exe(Path::new(r"C:\DS4Windows\Updater.exe")));
        assert!(!is_ds4windows_exe(Path::new(
            r"C:\DS4Windows\pulseps4.exe"
        )));
        assert!(!is_ds4windows_exe(Path::new(
            r"C:\DS4Windows\DS4Windows.exe.bak"
        )));
        assert!(!is_ds4windows_exe(Path::new("/")));
    }

    #[test]
    fn ds4windows_is_found_in_common_layouts() {
        let root = temp_root("ds4win-detect");
        // C:\DS4Windows\DS4Windows.exe (installation portable classique).
        let direct = root.join("DS4Windows");
        std::fs::create_dir_all(&direct).unwrap();
        std::fs::write(direct.join("DS4Windows.exe"), b"").unwrap();
        assert_eq!(
            find_ds4windows_in(&root, 0),
            Some(direct.join("DS4Windows.exe"))
        );
        std::fs::remove_dir_all(&direct).unwrap();

        // C:\Downloads\DS4Windows_3.5.10_x64\DS4Windows.exe (archive décompressée).
        let archive = root.join("DS4Windows_3.5.10_x64");
        std::fs::create_dir_all(&archive).unwrap();
        std::fs::write(archive.join("DS4Windows.exe"), b"").unwrap();
        assert_eq!(
            find_ds4windows_in(&root, 1),
            Some(archive.join("DS4Windows.exe"))
        );
        std::fs::remove_dir_all(&archive).unwrap();

        // C:\Tools\DS4Windows\DS4Win.exe (sous-dossier DS4Windows, ancien nom).
        let tools = root.join("Tools").join("DS4Windows");
        std::fs::create_dir_all(&tools).unwrap();
        std::fs::write(tools.join("DS4Win.exe"), b"").unwrap();
        assert_eq!(
            find_ds4windows_in(&root, 1),
            Some(tools.join("DS4Win.exe"))
        );
        // Sans sous-dossier autorisé, rien n'est trouvé.
        assert_eq!(find_ds4windows_in(&root, 0), None);
        std::fs::remove_dir_all(&tools).unwrap();

        // Un autre exécutable dans un sous-dossier n'est jamais retenu.
        let tools = root.join("Tools");
        std::fs::create_dir_all(&tools).unwrap();
        std::fs::write(tools.join("Updater.exe"), b"outil").unwrap();
        assert_eq!(find_ds4windows_in(&root, 1), None);
        // Dossier absent : aucune erreur, simplement rien à trouver.
        assert_eq!(find_ds4windows_in(&root.join("absent"), 1), None);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn display_icon_values_give_the_executable_path() {
        assert_eq!(
            display_icon_path(r"C:\DS4Windows\DS4Windows.exe,0"),
            Some(PathBuf::from(r"C:\DS4Windows\DS4Windows.exe"))
        );
        assert_eq!(
            display_icon_path(r#""C:\Program Files\DS4Windows\DS4Windows.exe""#),
            Some(PathBuf::from(r"C:\Program Files\DS4Windows\DS4Windows.exe"))
        );
        assert_eq!(
            display_icon_path("  D:\\Outils\\DS4Win.exe  "),
            Some(PathBuf::from(r"D:\Outils\DS4Win.exe"))
        );
        // Désinstalleur ou autre programme : jamais retenu.
        assert_eq!(display_icon_path(r"C:\DS4Windows\unins000.exe,0"), None);
        assert_eq!(display_icon_path(""), None);
        assert_eq!(display_icon_path(",0"), None);
    }

    #[test]
    fn settings_default_to_ds4windows_disabled() {
        let settings: LauncherSettings = serde_json::from_str("{}").unwrap();
        assert!(!settings.ds4windows_enabled);
        assert!(settings.ds4windows_path.is_empty());
        let raw = r#"{"ds4windows_enabled":true,"ds4windows_path":"C:\\DS4Windows\\DS4Windows.exe"}"#;
        let parsed: LauncherSettings = serde_json::from_str(raw).unwrap();
        assert!(parsed.ds4windows_enabled);
        assert_eq!(parsed.ds4windows_path, r"C:\DS4Windows\DS4Windows.exe");
        // Les réglages inconnus d'une version plus récente sont ignorés.
        let tolerant: LauncherSettings =
            serde_json::from_str(r#"{"ds4windows_enabled":true,"autre":1}"#).unwrap();
        assert!(tolerant.ds4windows_enabled);
    }
}
