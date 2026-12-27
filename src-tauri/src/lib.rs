use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::Manager;
use uuid::Uuid;

use base64::Engine as _;

mod blockers;
mod detect;
mod ds4;
mod ds4windows;
mod hidhide;
mod themes;
#[cfg(test)]
mod tests;
mod trophies;

use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::Emitter;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Game {
    pub id: String,
    pub title: String,
    pub exe_path: String,
    #[serde(default)]
    pub steam_appid: Option<String>,
    #[serde(default)]
    pub cover_url: Option<String>,
    #[serde(default)]
    pub bg_url: Option<String>,
    /// Image plein écran dédiée au splash (16:9 ou 3:2), distincte du fond héros.
    #[serde(default)]
    pub splash_url: Option<String>,
    /// Vrai après une tentative de récupération du splash, même sans résultat.
    #[serde(default)]
    pub splash_checked: bool,
    #[serde(default)]
    pub last_played: Option<u64>,
    #[serde(default)]
    pub playtime_seconds: u64,
    #[serde(default)]
    pub launch_options: String,
    /// Jeu épinglé en tête du ruban, juste après le PlayStation Store.
    #[serde(default)]
    pub pinned: bool,
    /// Musique de thème téléchargée automatiquement (chemin absolu).
    #[serde(default, rename = "themeAudioPath")]
    pub theme_audio_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    #[serde(default = "default_username")]
    pub username: String,
    #[serde(default = "default_bio")]
    pub bio: String,
    #[serde(default)]
    pub avatar_data_url: Option<String>,
    /// Jeton personnel SteamGridDB : jaquettes et fonds 4K optionnels.
    #[serde(default)]
    pub steamgriddb_api_key: String,
    /// SteamID64 du compte : synchronisation officielle des trophées.
    #[serde(default)]
    pub steam_id: String,
    /// Clé Web API Steam (schema localisé + trophées du joueur).
    #[serde(default)]
    pub steam_api_key: String,
}

fn default_username() -> String {
    "Thibault".to_string()
}

fn default_bio() -> String {
    "En ligne".to_string()
}

impl Default for UserProfile {
    fn default() -> Self {
        Self {
            username: default_username(),
            bio: default_bio(),
            avatar_data_url: None,
            steamgriddb_api_key: String::new(),
            steam_id: String::new(),
            steam_api_key: String::new(),
        }
    }
}

const GENERIC_STEMS: [&str; 11] = [
    "game",
    "launcher",
    "start",
    "play",
    "run",
    "app",
    "application",
    "main",
    "client",
    "index",
    "setup",
];

/// Ajoute un suffixe au chemin complet (`games.json` → `games.json.bak`).
fn path_with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut raw = path.as_os_str().to_os_string();
    raw.push(suffix);
    PathBuf::from(raw)
}

/// Écrit `raw` dans un temporaire du même dossier puis force l'écriture sur
/// le disque. Le temporaire est supprimé en cas d'échec.
fn write_synced_temp(temp: &Path, raw: &str) -> Result<(), String> {
    let result = fs::File::create(temp)
        .map_err(|error| error.to_string())
        .and_then(|mut file| {
            file.write_all(raw.as_bytes())
                .and_then(|_| file.sync_all())
                .map_err(|error| error.to_string())
        });
    if let Err(error) = result {
        let _ = fs::remove_file(temp);
        return Err(format!(
            "écriture de {} impossible: {error}",
            temp.display()
        ));
    }
    Ok(())
}

/// Sérialise les sauvegardes JSON de l'application : deux commandes
/// concurrentes n'écrivent jamais le même fichier temporaire en même temps.
static JSON_SAVE_LOCK: Mutex<()> = Mutex::new(());

fn lock_json_save() -> std::sync::MutexGuard<'static, ()> {
    JSON_SAVE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Sauvegarde protégée en trois temps : nouveau contenu dans un temporaire
/// synchronisé, ancien fichier (s'il est encore valide) recopié en `.bak`,
/// puis remplacement atomique du fichier principal par renommage. Un arrêt
/// pendant l'écriture laisse donc toujours un fichier complet et lisible.
pub(crate) fn save_json_atomic(path: &Path, raw: &str) -> Result<(), String> {
    // Un seul enregistrement à la fois : les noms de travail (.tmp, .bak.tmp)
    // sont fixes et ne doivent jamais être partagés par deux écritures.
    let _guard = lock_json_save();
    let Some(parent) = path.parent() else {
        return Err(format!("dossier introuvable pour {}", path.display()));
    };
    fs::create_dir_all(parent)
        .map_err(|e| format!("création de {} impossible: {e}", parent.display()))?;

    let temp = path_with_suffix(path, ".tmp");
    let backup = path_with_suffix(path, ".bak");
    let backup_temp = path_with_suffix(path, ".bak.tmp");

    write_synced_temp(&temp, raw)?;

    // L'ancien contenu ne devient la copie de secours que s'il est valide :
    // un fichier déjà abîmé n'écrase jamais une bonne sauvegarde.
    let previous = fs::read_to_string(path)
        .ok()
        .filter(|previous| serde_json::from_str::<serde_json::Value>(previous).is_ok());
    if let Some(previous) = previous {
        let saved = write_synced_temp(&backup_temp, &previous).and_then(|_| {
            fs::rename(&backup_temp, &backup)
                .map_err(|error| format!("sauvegarde de {} impossible: {error}", backup.display()))
        });
        if let Err(error) = saved {
            let _ = fs::remove_file(&backup_temp);
            eprintln!("[données] {error}");
        }
    }

    if let Err(error) = fs::rename(&temp, path) {
        let _ = fs::remove_file(&temp);
        return Err(format!(
            "remplacement de {} impossible: {error}",
            path.display()
        ));
    }
    Ok(())
}

/// Lit un fichier JSON protégé par une copie `.bak`. Si le fichier principal
/// est absent, illisible ou tronqué, la copie est utilisée et le principal
/// est réparé. `Ok(None)` : aucun fichier ou fichier vide (premier lancement).
pub(crate) fn load_json_with_backup<T: serde::de::DeserializeOwned>(
    path: &Path,
) -> Result<Option<T>, String> {
    let mut failure: Option<String> = None;
    match fs::read_to_string(path) {
        // Un fichier vide est traité comme absent : la copie de secours, si
        // elle existe, est préférée à une bibliothèque vide.
        Ok(raw) if raw.trim().is_empty() => {}
        Ok(raw) => match serde_json::from_str::<T>(&raw) {
            Ok(value) => return Ok(Some(value)),
            Err(error) => {
                failure = Some(format!("parsing de {} impossible: {error}", path.display()));
            }
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => {
            failure = Some(format!("lecture de {} impossible: {error}", path.display()));
        }
    }

    let backup = path_with_suffix(path, ".bak");
    if let Ok(backup_raw) = fs::read_to_string(&backup)
        && !backup_raw.trim().is_empty()
        && let Ok(value) = serde_json::from_str::<T>(&backup_raw)
    {
        eprintln!(
            "[données] {} illisible, copie de secours utilisée",
            path.display()
        );
        // Répare le fichier principal sans toucher à la copie de secours,
        // sous le même verrou que les sauvegardes (même temporaire `.tmp`).
        let temp = path_with_suffix(path, ".tmp");
        let repaired = {
            let _guard = lock_json_save();
            write_synced_temp(&temp, &backup_raw).and_then(|_| {
                fs::rename(&temp, path).map_err(|error| {
                    format!("remplacement de {} impossible: {error}", path.display())
                })
            })
        };
        if let Err(error) = repaired {
            let _ = fs::remove_file(&temp);
            eprintln!(
                "[données] réparation de {} impossible: {error}",
                path.display()
            );
        }
        return Ok(Some(value));
    }

    match failure {
        Some(error) => Err(error),
        None => Ok(None),
    }
}

fn games_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir indisponible: {e}"))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("création de {} impossible: {e}", dir.display()))?;
    Ok(dir.join("games.json"))
}

fn load_games(app: &tauri::AppHandle) -> Result<Vec<Game>, String> {
    let path = games_file(app)?;
    Ok(load_json_with_backup::<Vec<Game>>(&path)?.unwrap_or_default())
}

fn save_games(app: &tauri::AppHandle, games: &[Game]) -> Result<(), String> {
    let path = games_file(app)?;
    let raw = serde_json::to_string_pretty(games).map_err(|e| e.to_string())?;
    save_json_atomic(&path, &raw)
}

fn profile_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir indisponible: {e}"))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("création de {} impossible: {e}", dir.display()))?;
    Ok(dir.join("profile.json"))
}

fn load_profile(app: &tauri::AppHandle) -> Result<UserProfile, String> {
    let path = profile_file(app)?;
    Ok(load_json_with_backup::<UserProfile>(&path)?.unwrap_or_default())
}

fn save_profile(app: &tauri::AppHandle, profile: &UserProfile) -> Result<(), String> {
    let path = profile_file(app)?;
    let raw = serde_json::to_string_pretty(profile).map_err(|e| e.to_string())?;
    save_json_atomic(&path, &raw)
}

fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn clean_title(raw: &str) -> String {
    raw.replace(['_', '-'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn derive_title(exe: &Path, dir: &Path) -> String {
    let stem = exe
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Jeu");
    let is_generic = GENERIC_STEMS.iter().any(|g| g.eq_ignore_ascii_case(stem));
    let candidate = if is_generic {
        dir.file_name()
            .and_then(|n| n.to_str())
            .filter(|n| !n.trim().is_empty())
            .unwrap_or(stem)
    } else {
        stem
    };
    let cleaned = clean_title(candidate);
    if cleaned.is_empty() {
        "Jeu".to_string()
    } else {
        cleaned
    }
}

/// Détection locale, par ordre de fiabilité : `steam_appid.txt`, clé `AppId`
/// des `.ini`/`.cfg` d'émulateur, puis manifestes Steam.
fn find_steam_appid(dir: &Path) -> Option<String> {
    scan_for_steam_appid_file(dir)
        .or_else(|| scan_for_appid_key(dir))
        .or_else(|| steam_appid_from_manifests(dir))
}

fn scan_for_steam_appid_file(dir: &Path) -> Option<String> {
    let mut dirs = vec![(dir.to_path_buf(), 0usize)];
    while let Some((current, depth)) = dirs.pop() {
        let Ok(entries) = fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if depth < 3 {
                    dirs.push((path, depth + 1));
                }
                continue;
            }
            let is_appid_file = path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.eq_ignore_ascii_case("steam_appid.txt"));
            if !is_appid_file {
                continue;
            }
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };
            let id: String = content
                .lines()
                .next()
                .unwrap_or("")
                .chars()
                .filter(|c| c.is_ascii_digit())
                .collect();
            if !id.is_empty() {
                return Some(id);
            }
        }
    }
    None
}

/// Fichiers de configuration des émulateurs qui portent l'AppID d'origine
/// (`steam_emu.ini`, `ALI213.ini`, `codex.ini`, `rune.ini`, `valve.ini`…).
const APPID_CONFIG_FILES: [&str; 8] = [
    "steam_emu.ini",
    "steam_api.ini",
    "ali213.ini",
    "codex.ini",
    "rune.ini",
    "valve.ini",
    "empress.ini",
    "flt.ini",
];

fn scan_for_appid_key(dir: &Path) -> Option<String> {
    let mut dirs = vec![(dir.to_path_buf(), 0usize)];
    while let Some((current, depth)) = dirs.pop() {
        let Ok(entries) = fs::read_dir(&current) else {
            continue;
        };
        let mut names: Vec<(PathBuf, usize)> = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if depth < 2 {
                    dirs.push((path, depth + 1));
                }
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let lower = name.to_ascii_lowercase();
            let is_config = lower.ends_with(".ini") || lower.ends_with(".cfg");
            if !is_config {
                continue;
            }
            let priority = usize::from(!APPID_CONFIG_FILES.contains(&lower.as_str()));
            names.push((path, priority));
        }
        // Les fichiers d'émulateur connus passent avant les `.ini` quelconques.
        names.sort_by_key(|(_, priority)| *priority);
        for (path, _) in names {
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };
            if let Some(id) = appid_from_config(&content) {
                return Some(id);
            }
        }
    }
    None
}

/// Lit une ligne `AppId=12345` (ou `appid = 12345`) dans un fichier ini.
fn appid_from_config(raw: &str) -> Option<String> {
    for line in raw.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with(';') || line.starts_with('#') || line.starts_with('[')
        {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        if !key.trim().eq_ignore_ascii_case("appid") {
            continue;
        }
        let id: String = value
            .trim()
            .trim_matches(['"', '\''])
            .chars()
            .filter(|c| c.is_ascii_digit())
            .collect();
        if id.len() >= 2 && id.chars().any(|c| c != '0') {
            return Some(id);
        }
    }
    None
}

/// Retrouve l'AppID officiel via `steamapps/appmanifest_*.acf` quand le jeu est
/// installé sous `steamapps/common/<dossier>`. Le dossier de jeu est le premier
/// segment sous `common`, même si l'exécutable est dans un sous-dossier.
fn steam_appid_from_manifests(dir: &Path) -> Option<String> {
    let (steamapps, relative) = dir.ancestors().find_map(|ancestor| {
        if !ancestor
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.eq_ignore_ascii_case("common"))
        {
            return None;
        }
        let steamapps = ancestor.parent()?;
        if !steamapps
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.eq_ignore_ascii_case("steamapps"))
        {
            return None;
        }
        Some((steamapps, dir.strip_prefix(ancestor).ok()?))
    })?;

    let game_folder = relative
        .components()
        .next()?
        .as_os_str()
        .to_string_lossy()
        .trim()
        .to_string();
    if game_folder.is_empty() {
        return None;
    }

    for entry in fs::read_dir(steamapps).ok()?.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if !file_name.starts_with("appmanifest_") || !file_name.ends_with(".acf") {
            continue;
        }
        let Ok(content) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let Some(installdir) = detect::vdf_value(&content, "installdir") else {
            continue;
        };
        if !installdir.trim().eq_ignore_ascii_case(&game_folder) {
            continue;
        }
        let appid = detect::vdf_value(&content, "appid").unwrap_or_else(|| {
            file_name
                .trim_start_matches("appmanifest_")
                .trim_end_matches(".acf")
                .to_string()
        });
        let appid = appid.trim();
        if !appid.is_empty() && appid.chars().all(|c| c.is_ascii_digit()) {
            return Some(appid.to_string());
        }
    }
    None
}

#[derive(Deserialize)]
struct StoreSearchItem {
    id: u64,
    name: String,
}

#[derive(Deserialize)]
struct StoreSearchResponse {
    #[serde(default)]
    items: Vec<StoreSearchItem>,
}

fn normalize_title(value: &str) -> String {
    value
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

async fn search_steam_appid(
    client: &reqwest::Client,
    title: &str,
) -> Result<Option<String>, String> {
    let query = clean_search_title(title);
    let response = client
        .get("https://store.steampowered.com/api/storesearch/")
        .query(&[("term", query.as_str()), ("l", "french"), ("cc", "FR")])
        .send()
        .await
        .map_err(|e| format!("recherche Steam impossible: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("recherche Steam: HTTP {}", response.status()));
    }

    let payload: StoreSearchResponse = response
        .json()
        .await
        .map_err(|e| format!("réponse Steam invalide: {e}"))?;

    let wanted = normalize_title(&query);
    let original = normalize_title(title);
    let best = payload
        .items
        .iter()
        .find(|item| {
            let candidate = normalize_title(&item.name);
            candidate == wanted || candidate == original
        })
        .or_else(|| payload.items.first());

    Ok(best.map(|item| item.id.to_string()))
}

// ---------------------------------------------------------------------------
// Jaquettes haute définition : nom nettoyé, SteamGridDB puis CDN Steam, cache.
// ---------------------------------------------------------------------------

const STEAM_ARTWORK: &str = "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps";
const STEAM_STORE_API: &str = "https://store.steampowered.com/api/appdetails";
const STEAMGRIDDB_API: &str = "https://www.steamgriddb.com/api/v2";
/// Protocole Tauri qui sert `app_data_dir/covers/` sans activer l'asset protocol.
const COVERS_SCHEME: &str = "ps4covers";
const COVERS_DIR: &str = "covers";
/// Icônes natives extraites des `.exe` pour le repli hors-ligne.
const ICONS_DIR: &str = "icons";

const MEDIA_EXTENSIONS: [&str; 8] = ["exe", "lnk", "url", "app", "bat", "cmd", "sh", "bin"];

/// Suffixes marketing retirés avant la recherche Steam, du plus long au plus court.
const EDITION_SUFFIXES: [&str; 24] = [
    "game of the year edition",
    "game of the year",
    "digitally deluxe edition",
    "digital deluxe edition",
    "collector's edition",
    "collectors edition",
    "anniversary edition",
    "definitive edition",
    "enhanced edition",
    "standard edition",
    "extended edition",
    "ultimate edition",
    "complete edition",
    "premium edition",
    "special edition",
    "deluxe edition",
    "legendary edition",
    "gold edition",
    "goty edition",
    "goty",
    "remastered",
    "hd remaster",
    "deluxe",
    "definitive",
];

const VERSION_KEYWORDS: [&str; 7] = [
    "build", "version", "ver", "rev", "revision", "release", "patch",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ArtworkKind {
    Cover,
    Hero,
    Splash,
}

impl ArtworkKind {
    fn suffix(self) -> &'static str {
        match self {
            ArtworkKind::Cover => "cover",
            ArtworkKind::Hero => "hero",
            ArtworkKind::Splash => "splash",
        }
    }
}

fn strip_media_extension(raw: &str) -> &str {
    match raw.rsplit_once('.') {
        Some((stem, extension))
            if MEDIA_EXTENSIONS
                .iter()
                .any(|known| known.eq_ignore_ascii_case(extension.trim())) =>
        {
            stem
        }
        _ => raw,
    }
}

/// Retire les groupes `[...]`, `(...)` et `{...}` : `[x64]`, `(2023)`, `(GOTY)`.
fn remove_bracket_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut expected: Vec<char> = Vec::new();
    for character in raw.chars() {
        if let Some(closing) = expected.last().copied() {
            if character == closing {
                expected.pop();
            }
            continue;
        }
        match character {
            '[' => expected.push(']'),
            '(' => expected.push(')'),
            '{' => expected.push('}'),
            _ => out.push(character),
        }
    }
    out
}

/// `v1.0`, `1.2.3`, `v2`, `123456` (build) : un numéro de version, pas un mot.
fn is_version_token(token: &str) -> bool {
    let trimmed = token.trim_matches(|c: char| c == '-' || c == '_');
    let bare = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    if bare.is_empty() || !bare.chars().all(|c| c.is_ascii_digit() || c == '.') {
        return false;
    }
    bare.contains('.') || trimmed.len() != bare.len() || bare.len() >= 6
}

fn strip_edition_suffix(words: &mut Vec<String>) {
    loop {
        let lowered = words.join(" ").to_ascii_lowercase();
        let mut stripped = false;
        for suffix in EDITION_SUFFIXES {
            // Un titre qui n'est *que* ce tag garde son nom.
            if lowered == suffix {
                continue;
            }
            if let Some(rest) = lowered.strip_suffix(suffix) {
                if rest.is_empty() || rest.ends_with(' ') {
                    let kept = rest.split_whitespace().count();
                    words.truncate(kept);
                    stripped = true;
                    break;
                }
            }
        }
        if !stripped {
            break;
        }
    }
}

/// Remplace `needle` sans tenir compte de la casse (les deux chaînes ASCII
/// partagent leurs index d'octets).
fn replace_ignore_ascii_case(raw: &str, needle: &str, replacement: &str) -> String {
    let lower = raw.to_ascii_lowercase();
    let mut out = String::with_capacity(raw.len());
    let mut cursor = 0usize;
    while let Some(index) = lower[cursor..].find(needle) {
        let start = cursor + index;
        out.push_str(&raw[cursor..start]);
        out.push_str(replacement);
        cursor = start + needle.len();
    }
    out.push_str(&raw[cursor..]);
    out
}

/// Retire les suffixes de build (`Win64-Shipping`, `Shipping`) avant découpe.
fn strip_build_noise(raw: &str) -> String {
    let mut out = raw.to_string();
    for noise in [
        "win64-shipping",
        "win32-shipping",
        "win64shipping",
        "win32shipping",
    ] {
        out = replace_ignore_ascii_case(&out, noise, " ");
    }
    out
}

/// Retire les jetons techniques isolés (`x64`, `Shipping`, `Win64`…).
fn strip_noise_words(raw: &str) -> String {
    raw.split_whitespace()
        .filter(|word| {
            let bare = word
                .trim_matches(|c: char| !c.is_alphanumeric())
                .to_ascii_lowercase();
            !BUILD_NOISE_TOKENS.contains(&bare.as_str())
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Sépare le CamelCase et les nombres collés : `Cyberpunk2077` →
/// `Cyberpunk 2077`, `witcher3` → `witcher 3`.
fn split_camel_and_digits(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 8);
    let mut previous: Option<char> = None;
    // Lettres consécutives du jeton courant : une seule lettre ne se sépare pas
    // de son chiffre (`F1 23`), deux ou plus oui (`witcher3`).
    let mut alpha_run = 0usize;
    for ch in raw.chars() {
        if let Some(prev) = previous {
            let camel = (prev.is_lowercase() && ch.is_uppercase())
                || (prev.is_ascii_alphabetic() && ch.is_ascii_digit() && alpha_run >= 2);
            if camel {
                out.push(' ');
                alpha_run = 0;
            }
        }
        out.push(ch);
        if ch.is_ascii_alphabetic() {
            alpha_run += 1;
        } else if !ch.is_ascii_digit() {
            alpha_run = 0;
        }
        previous = Some(ch);
    }
    out
}

/// Jetons techniques qui ne désignent jamais un titre de jeu.
const BUILD_NOISE_TOKENS: [&str; 8] = [
    "shipping", "win64", "win32", "x64", "x86", "dx11", "dx12", "vulkan",
];

/// Nom exploitable pour la boutique Steam : sans extension, version, tag ni édition.
fn clean_search_title(raw: &str) -> String {
    let trimmed = raw.trim();
    let without_noise = strip_build_noise(trimmed);
    let without_extension = strip_media_extension(&without_noise);
    let without_words = strip_noise_words(&without_extension);
    let without_tags = remove_bracket_tags(&without_words);
    let spaced = split_camel_and_digits(&without_tags);
    let flattened = spaced.replace(['_', '·'], " ");
    let words: Vec<String> = flattened.split_whitespace().map(str::to_string).collect();

    let mut kept: Vec<String> = Vec::with_capacity(words.len());
    let mut index = 0;
    while index < words.len() {
        let word = &words[index];
        let lower = word.to_ascii_lowercase();
        let bare = lower.trim_matches(|c: char| !c.is_alphanumeric());
        if BUILD_NOISE_TOKENS.contains(&bare) {
            index += 1;
            continue;
        }
        if VERSION_KEYWORDS.contains(&lower.as_str())
            && words.get(index + 1).is_some_and(|next| {
                !next.is_empty()
                    && next
                        .chars()
                        .all(|c| c.is_ascii_digit() || c == '.' || c == '-')
            })
        {
            index += 2;
            continue;
        }
        if is_version_token(word) {
            index += 1;
            continue;
        }
        let mut version_tail = false;
        for part in word.split('.') {
            if part.is_empty() {
                continue;
            }
            if is_version_token(part) {
                version_tail = true;
                continue;
            }
            // `Hades.v1.0.0` : une fois la version commencée, les chiffres suivants en font partie.
            if version_tail && part.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            version_tail = false;
            kept.push(part.to_string());
        }
        index += 1;
    }

    strip_edition_suffix(&mut kept);

    let cleaned = kept
        .join(" ")
        .trim_matches(|c: char| c.is_whitespace() || "-–—:;,.!?*+&|/\\".contains(c))
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    if cleaned.chars().filter(|c| c.is_alphanumeric()).count() < 2 {
        let fallback = clean_title(trimmed);
        if fallback.is_empty() {
            trimmed.to_string()
        } else {
            fallback
        }
    } else {
        cleaned
    }
}

fn covers_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir indisponible: {e}"))?
        .join(COVERS_DIR);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("création de {} impossible: {e}", dir.display()))?;
    Ok(dir)
}

fn covers_file(game_id: &str, kind: ArtworkKind) -> String {
    let safe: String = game_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("{safe}_{}.jpg", kind.suffix())
}

#[cfg(target_os = "windows")]
fn cached_artwork_url(file: &str, stamp: u64) -> String {
    format!("http://{COVERS_SCHEME}.localhost/{file}?v={stamp}")
}

#[cfg(not(target_os = "windows"))]
fn cached_artwork_url(file: &str, stamp: u64) -> String {
    format!("{COVERS_SCHEME}://localhost/{file}?v={stamp}")
}

#[cfg(not(target_os = "windows"))]
#[allow(dead_code)]
fn write_exe_icon(_exe: &Path, _target: &Path) -> Result<(), String> {
    Err("extraction de l'icône .exe disponible uniquement sous Windows".to_string())
}

#[cfg(target_os = "windows")]
#[link(name = "user32")]
#[allow(non_snake_case)]
unsafe extern "system" {
    fn PrivateExtractIconsW(
        sz_file_name: *const u16,
        n_icon_index: i32,
        cx_icon: i32,
        cy_icon: i32,
        phicon: *mut *mut std::ffi::c_void,
        piconid: *mut u32,
        n_icons: u32,
        flags: u32,
    ) -> u32;
}

#[cfg(target_os = "windows")]
fn write_exe_icon(exe: &Path, target: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use winapi::shared::windef::{HGDIOBJ, HICON};
    use winapi::um::wingdi::{
        BI_RGB, BITMAP, BITMAPINFO, CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject,
        GetDIBits, GetObjectW, SelectObject,
    };
    use winapi::um::winuser::{DestroyIcon, GetIconInfo, ICONINFO};

    let wide: Vec<u16> = exe
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut icons: [HICON; 1] = [std::ptr::null_mut()];
    let mut icon_id: u32 = 0;
    let extracted = unsafe {
        PrivateExtractIconsW(
            wide.as_ptr(),
            0,
            256,
            256,
            icons.as_mut_ptr() as *mut *mut std::ffi::c_void,
            &mut icon_id,
            1,
            0,
        )
    };
    if extracted == 0 || icons[0].is_null() {
        return Err("aucune icône exploitable dans cet exécutable".to_string());
    }
    let icon = icons[0];

    let result = (|| -> Result<(), String> {
        let mut info: ICONINFO = unsafe { std::mem::zeroed() };
        if unsafe { GetIconInfo(icon, &mut info) } == 0 {
            return Err("lecture de l'icône Windows impossible".to_string());
        }
        let color = info.hbmColor;
        let mask = info.hbmMask;

        let outcome = (|| -> Result<(), String> {
            if color.is_null() {
                return Err("icône monochrome non prise en charge".to_string());
            }

            let mut bitmap: BITMAP = unsafe { std::mem::zeroed() };
            let read = unsafe {
                GetObjectW(
                    color as HGDIOBJ,
                    std::mem::size_of::<BITMAP>() as i32,
                    &mut bitmap as *mut BITMAP as *mut _,
                )
            };
            if read == 0 {
                return Err("dimensions de l'icône illisibles".to_string());
            }

            let width = bitmap.bmWidth;
            let height = bitmap.bmHeight;
            if width <= 0 || height <= 0 || width > 1024 || height > 1024 {
                return Err(format!("taille d'icône inattendue: {width}×{height}"));
            }

            let dc = unsafe { CreateCompatibleDC(std::ptr::null_mut()) };
            if dc.is_null() {
                return Err("contexte graphique Windows indisponible".to_string());
            }
            let previous = unsafe { SelectObject(dc, color as HGDIOBJ) };

            let mut header: BITMAPINFO = unsafe { std::mem::zeroed() };
            header.bmiHeader.biSize = std::mem::size_of_val(&header.bmiHeader) as u32;
            header.bmiHeader.biWidth = width;
            header.bmiHeader.biHeight = -height;
            header.bmiHeader.biPlanes = 1;
            header.bmiHeader.biBitCount = 32;
            header.bmiHeader.biCompression = BI_RGB;

            let mut pixels = vec![0u8; width as usize * height as usize * 4];
            let lines = unsafe {
                GetDIBits(
                    dc,
                    color,
                    0,
                    height as u32,
                    pixels.as_mut_ptr() as *mut _,
                    &mut header,
                    DIB_RGB_COLORS,
                )
            };
            unsafe {
                SelectObject(dc, previous);
                DeleteDC(dc);
            }
            if lines == 0 {
                return Err("pixels de l'icône illisibles".to_string());
            }

            // GetDIBits renvoie du BGRA ; les anciennes icônes n'ont pas d'alpha.
            let mut has_alpha = false;
            for pixel in pixels.chunks_exact_mut(4) {
                pixel.swap(0, 2);
                if pixel[3] != 0 {
                    has_alpha = true;
                }
            }
            if !has_alpha {
                for pixel in pixels.chunks_exact_mut(4) {
                    pixel[3] = 255;
                }
            }

            let file = fs::File::create(target)
                .map_err(|e| format!("création de {} impossible: {e}", target.display()))?;
            let writer = std::io::BufWriter::new(file);
            let mut encoder = png::Encoder::new(writer, width as u32, height as u32);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut png_writer = encoder
                .write_header()
                .map_err(|e| format!("en-tête PNG impossible: {e}"))?;
            png_writer
                .write_image_data(&pixels)
                .map_err(|e| format!("écriture PNG impossible: {e}"))?;
            png_writer
                .finish()
                .map_err(|e| format!("finalisation PNG impossible: {e}"))?;
            Ok(())
        })();

        unsafe {
            if !color.is_null() {
                DeleteObject(color as HGDIOBJ);
            }
            if !mask.is_null() {
                DeleteObject(mask as HGDIOBJ);
            }
        }
        outcome
    })();

    unsafe { DestroyIcon(icon) };
    result
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn icons_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir indisponible: {e}"))?
        .join(ICONS_DIR);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("création de {} impossible: {e}", dir.display()))?;
    Ok(dir)
}

/// Nom de fichier sûr pour une icône : l'identifiant de jeu ne doit jamais
/// pouvoir sortir du dossier `icons`.
fn icon_file(game_id: &str) -> Result<String, String> {
    let safe: String = game_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(96)
        .collect();
    if safe.is_empty() {
        return Err("identifiant de jeu invalide pour l'icône".to_string());
    }
    Ok(format!("{safe}.png"))
}

#[cfg(target_os = "windows")]
fn cached_icon_url(file: &str, stamp: u64) -> String {
    format!("http://{COVERS_SCHEME}.localhost/{file}?v={stamp}&kind=icon")
}

fn image_mime(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        "image/png"
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else if bytes.starts_with(b"GIF8") {
        "image/gif"
    } else {
        "application/octet-stream"
    }
}

async fn download_image(
    client: &reqwest::Client,
    url: &str,
    destination: &Path,
) -> Result<(), String> {
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("téléchargement de {url} impossible: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("{url}: HTTP {}", response.status()));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("lecture de {url} impossible: {e}"))?;
    if bytes.len() < 1024 {
        return Err(format!("{url}: réponse trop courte pour une image"));
    }
    fs::write(destination, &bytes)
        .map_err(|e| format!("écriture de {} impossible: {e}", destination.display()))
}

/* ─────────────── Splash plein écran : dimensions et ratio ─────────────── */

/// Un splash exploitable remplit l'écran : pas de bandeau panoramique.
const SPLASH_MIN_WIDTH: u32 = 1280;
const SPLASH_MIN_RATIO: f64 = 1.45;
const SPLASH_MAX_RATIO: f64 = 1.85;

fn is_splash_ratio(width: u32, height: u32) -> bool {
    if width == 0 || height == 0 {
        return false;
    }
    let ratio = width as f64 / height as f64;
    (SPLASH_MIN_RATIO..=SPLASH_MAX_RATIO).contains(&ratio)
}

fn le24(bytes: &[u8]) -> Option<u32> {
    let slice = bytes.get(0..3)?;
    Some(u32::from(slice[2]) << 16 | u32::from(slice[1]) << 8 | u32::from(slice[0]))
}

/// Lit les dimensions sans décoder l'image : JPEG, PNG et WebP suffisent aux
/// sources Steam Store et SteamGridDB.
fn image_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() >= 24
        && &bytes[0..8] == b"\x89PNG\r\n\x1a\n"
        && &bytes[12..16] == b"IHDR"
    {
        let width = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
        let height = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
        return (width > 0 && height > 0).then_some((width, height));
    }

    if bytes.len() >= 16 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return match &bytes[12..16] {
            b"VP8X" if bytes.len() >= 30 => Some((le24(&bytes[24..])? + 1, le24(&bytes[27..])? + 1)),
            b"VP8 " if bytes.len() >= 30 => {
                let payload = 20usize;
                if bytes.get(payload + 3..payload + 6) != Some(&[0x9d, 0x01, 0x2a]) {
                    return None;
                }
                let width = u16::from_le_bytes(bytes[payload + 6..payload + 8].try_into().ok()?)
                    & 0x3fff;
                let height = u16::from_le_bytes(bytes[payload + 8..payload + 10].try_into().ok()?)
                    & 0x3fff;
                Some((u32::from(width), u32::from(height)))
            }
            b"VP8L" if bytes.len() >= 25 => {
                if bytes[20] != 0x2f {
                    return None;
                }
                let bits = u32::from_le_bytes(bytes[21..25].try_into().ok()?);
                Some(((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1))
            }
            _ => None,
        };
    }

    if bytes.len() >= 4 && bytes[0] == 0xFF && bytes[1] == 0xD8 {
        let mut index = 2usize;
        while index + 1 < bytes.len() {
            if bytes[index] != 0xFF {
                index += 1;
                continue;
            }
            let mut marker = bytes[index + 1];
            index += 2;
            while marker == 0xFF && index < bytes.len() {
                marker = bytes[index];
                index += 1;
            }
            if marker == 0xD8 || marker == 0x01 || (0xD0..=0xD7).contains(&marker) {
                continue;
            }
            // Les dimensions précèdent toujours le début des données compressées.
            if marker == 0xD9 || marker == 0xDA {
                return None;
            }
            if index + 2 > bytes.len() {
                return None;
            }
            let length = usize::from(u16::from_be_bytes([bytes[index], bytes[index + 1]]));
            if length < 2 || index + length > bytes.len() {
                return None;
            }
            if matches!(
                marker,
                0xC0 | 0xC1
                    | 0xC2
                    | 0xC3
                    | 0xC5
                    | 0xC6
                    | 0xC7
                    | 0xC9
                    | 0xCA
                    | 0xCB
                    | 0xCD
                    | 0xCE
                    | 0xCF
            ) {
                if length < 7 {
                    return None;
                }
                let height =
                    u32::from(u16::from_be_bytes([bytes[index + 3], bytes[index + 4]]));
                let width =
                    u32::from(u16::from_be_bytes([bytes[index + 5], bytes[index + 6]]));
                return (width > 0 && height > 0).then_some((width, height));
            }
            index += length;
        }
    }

    None
}

/// Télécharge un candidat et ne l'écrit qu'après validation de son ratio réel.
/// Un bandeau `3840x1240` est donc rejeté avant de remplacer un bon cache.
async fn download_splash_image(
    client: &reqwest::Client,
    url: &str,
    destination: &Path,
) -> Option<(u32, u32)> {
    let response = client.get(url).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let bytes = response.bytes().await.ok()?;
    if bytes.len() < 1024 {
        return None;
    }
    let (width, height) = image_dimensions(&bytes)?;
    if width < SPLASH_MIN_WIDTH || !is_splash_ratio(width, height) {
        return None;
    }
    fs::write(destination, &bytes).ok()?;
    Some((width, height))
}

fn splash_file_is_valid(path: &Path) -> bool {
    fs::read(path)
        .ok()
        .and_then(|bytes| image_dimensions(&bytes))
        .is_some_and(|(width, height)| width >= SPLASH_MIN_WIDTH && is_splash_ratio(width, height))
}

fn steam_candidates(appid: &str, kind: ArtworkKind) -> Vec<String> {
    let base = format!("{STEAM_ARTWORK}/{appid}");
    match kind {
        ArtworkKind::Cover => vec![
            format!("{base}/library_600x900_2x.jpg"),
            format!("{base}/library_600x900.jpg"),
            format!("{base}/header.jpg"),
        ],
        ArtworkKind::Hero => vec![
            format!("{base}/library_hero_2x.jpg"),
            format!("{base}/library_hero.jpg"),
            format!("{base}/header.jpg"),
        ],
        // Le splash est servi par l'API Store ou SteamGridDB, puis validé par
        // ses dimensions réelles : aucun bandeau ultra-large n'est accepté.
        ArtworkKind::Splash => Vec::new(),
    }
}

/// Meilleure image SteamGridDB pour le fond héros d'un appid Steam.
async fn steamgriddb_hero_url(
    client: &reqwest::Client,
    api_key: &str,
    appid: &str,
) -> Option<String> {
    let url = format!(
        "{STEAMGRIDDB_API}/heroes/steam/{appid}?dimensions=3840x1240,1920x620&types=static&nsfw=false&humor=false"
    );
    let response = client.get(&url).bearer_auth(api_key).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let payload: serde_json::Value = response.json().await.ok()?;
    best_sgdb_image_url(payload.get("data")?.as_array()?, (3840, 1240))
}

/// Candidats plein écran de la fiche Store officielle : captures 16:9 puis
/// arrière-plan brut. Les dimensions réelles sont vérifiées au téléchargement.
async fn steam_store_splash_candidates(client: &reqwest::Client, appid: &str) -> Vec<String> {
    let url = format!("{STEAM_STORE_API}?appids={appid}&l=french");
    let response = client.get(&url).send().await.ok();
    let Some(response) = response else {
        return Vec::new();
    };
    if !response.status().is_success() {
        return Vec::new();
    }
    let Ok(payload) = response.json::<serde_json::Value>().await else {
        return Vec::new();
    };
    let Some(data) = payload
        .get(appid)
        .and_then(|entry| entry.get("data"))
        .filter(|data| data.is_object())
    else {
        return Vec::new();
    };

    let mut candidates = Vec::new();
    if let Some(screenshots) = data.get("screenshots").and_then(serde_json::Value::as_array) {
        for screenshot in screenshots.iter().take(8) {
            if let Some(path) = screenshot
                .get("path_full")
                .and_then(serde_json::Value::as_str)
            {
                candidates.push(path.to_string());
            }
        }
    }
    if let Some(background) = data
        .get("background_raw")
        .and_then(serde_json::Value::as_str)
    {
        candidates.push(background.to_string());
    }
    if let Some(movies) = data.get("movies").and_then(serde_json::Value::as_array) {
        for movie in movies.iter().take(3) {
            if let Some(thumbnail) = movie
                .get("thumbnail")
                .and_then(serde_json::Value::as_str)
            {
                candidates.push(thumbnail.to_string());
            }
        }
    }
    // Doublons retirés sans réordonner : les captures restent prioritaires.
    let mut unique = Vec::with_capacity(candidates.len());
    for candidate in candidates {
        if !unique.contains(&candidate) {
            unique.push(candidate);
        }
    }
    unique
}

/// Héros SteamGridDB strictement 16:9 / 3:2, par appid puis par nom.
async fn sgdb_splash_hero_by_id(
    client: &reqwest::Client,
    api_key: &str,
    path: &str,
) -> Option<String> {
    let url = format!(
        "{STEAMGRIDDB_API}/heroes/{path}?dimensions=1920x1080,3840x2160,2160x1440&types=static&nsfw=false&humor=false"
    );
    let response = client.get(&url).bearer_auth(api_key).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let payload: serde_json::Value = response.json().await.ok()?;
    let items = payload.get("data")?.as_array()?;
    if items.is_empty() {
        return None;
    }
    best_sgdb_image_url(items, (1920, 1080))
}

async fn steamgriddb_splash_url(
    client: &reqwest::Client,
    api_key: &str,
    appid: Option<&str>,
    title: &str,
) -> Option<String> {
    if let Some(appid) = appid {
        if let Some(url) = sgdb_splash_hero_by_id(client, api_key, &format!("steam/{appid}")).await
        {
            return Some(url);
        }
    }

    let cleaned = clean_search_title(title);
    if cleaned.trim().is_empty() {
        return None;
    }
    let search_url = format!(
        "{STEAMGRIDDB_API}/search/autocomplete/{}",
        encode_path_segment(cleaned.trim())
    );
    let response = client
        .get(&search_url)
        .bearer_auth(api_key)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let payload: serde_json::Value = response.json().await.ok()?;
    let sgdb_id = payload
        .get("data")?
        .as_array()?
        .first()?
        .get("id")?
        .as_u64()?;
    sgdb_splash_hero_by_id(client, api_key, &format!("game/{sgdb_id}")).await
}

/// Encodage minimal d'un segment de chemin pour la recherche SteamGridDB.
fn encode_path_segment(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for byte in raw.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{:02X}", byte)),
        }
    }
    out
}

fn best_sgdb_image_url(items: &[serde_json::Value], preferred: (u64, u64)) -> Option<String> {
    let mut best: Option<(u8, f64, String)> = None;
    for item in items {
        let Some(raw) = item.get("url").and_then(serde_json::Value::as_str) else {
            continue;
        };
        let candidate = if raw.starts_with("http://") || raw.starts_with("https://") {
            raw.to_string()
        } else {
            format!("https://{raw}")
        };
        let width = item
            .get("width")
            .and_then(serde_json::Value::as_u64)
            .unwrap_or(0);
        let height = item
            .get("height")
            .and_then(serde_json::Value::as_u64)
            .unwrap_or(0);
        let score = item
            .get("score")
            .and_then(serde_json::Value::as_f64)
            .unwrap_or(0.0);
        let rank = if (width, height) == preferred {
            0u8
        } else if width >= preferred.0 && height >= preferred.1 {
            1
        } else {
            2
        };
        let improves = match &best {
            None => true,
            Some((current_rank, current_score, _)) => {
                rank < *current_rank || (rank == *current_rank && score > *current_score)
            }
        };
        if improves {
            best = Some((rank, score, candidate));
        }
    }
    best.map(|(_, _, url)| url)
}

/// Grilles carrées 1024×1024 / 512×512 pour un jeu SteamGridDB identifié.
async fn sgdb_square_cover_by_id(
    client: &reqwest::Client,
    api_key: &str,
    path: &str,
) -> Option<String> {
    let url = format!(
        "{STEAMGRIDDB_API}/grids/{path}?dimensions=1024x1024,512x512&types=static&nsfw=false&humor=false"
    );
    let response = client.get(&url).bearer_auth(api_key).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let payload: serde_json::Value = response.json().await.ok()?;
    let items = payload.get("data")?.as_array()?;
    if items.is_empty() {
        return None;
    }
    best_sgdb_image_url(items, (1024, 1024))
}

/// Recherche une jaquette carrée SteamGridDB : d'abord par appid Steam, sinon
/// par recherche de nom nettoyé (autocomplete → id SGDB → grilles carrées).
async fn steamgriddb_square_cover_url(
    client: &reqwest::Client,
    api_key: &str,
    appid: Option<&str>,
    title: &str,
) -> Option<String> {
    if let Some(appid) = appid {
        if let Some(url) = sgdb_square_cover_by_id(client, api_key, &format!("steam/{appid}")).await
        {
            return Some(url);
        }
    }

    let cleaned = clean_search_title(title);
    if cleaned.trim().is_empty() {
        return None;
    }
    let search_url = format!(
        "{STEAMGRIDDB_API}/search/autocomplete/{}",
        encode_path_segment(cleaned.trim())
    );
    let response = client
        .get(&search_url)
        .bearer_auth(api_key)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let payload: serde_json::Value = response.json().await.ok()?;
    let sgdb_id = payload
        .get("data")?
        .as_array()?
        .first()?
        .get("id")?
        .as_u64()?;
    sgdb_square_cover_by_id(client, api_key, &format!("game/{sgdb_id}")).await
}

/* ────────────── Fenêtre du jeu : attente de la première image ────────────── */

/// Payload de disponibilité du jeu : le splash peut rendre la main.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GameWindowReady {
    game_id: String,
}

#[cfg(target_os = "windows")]
mod game_window {
    use super::{GameWindowReady, path_is_inside};
    use std::collections::HashSet;
    use std::path::{Path, PathBuf};
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, Instant};
    use tauri::{Emitter, Manager};
    use winapi::shared::minwindef::{BOOL, DWORD, FALSE, LPARAM, TRUE};
    use winapi::shared::windef::{HWND, RECT};
    use winapi::um::dwmapi::{DWMWA_CLOAKED, DwmGetWindowAttribute};
    use winapi::um::handleapi::CloseHandle;
    use winapi::um::processthreadsapi::{GetCurrentProcessId, OpenProcess};
    use winapi::um::winbase::QueryFullProcessImageNameW;
    use winapi::um::winnt::PROCESS_QUERY_LIMITED_INFORMATION;
    use winapi::um::winuser::{
        EnumWindows, GetWindowRect, GetWindowThreadProcessId, IsWindowVisible, SW_RESTORE,
        SetForegroundWindow, ShowWindow,
    };

    /// Attente maximale de l'apparition de la fenêtre du jeu.
    const TIMEOUT: Duration = Duration::from_secs(45);
    /// Fréquence d'énumération des fenêtres de premier niveau.
    const POLL_INTERVAL: Duration = Duration::from_millis(200);
    /// Délai après création : DirectX / Vulkan présente sa première image.
    const FRAME_DELAY: Duration = Duration::from_millis(400);
    /// Taille minimale : ignore les popups Steam et les overlays d'anticheat.
    const MIN_WIDTH: i32 = 640;
    const MIN_HEIGHT: i32 = 480;

    /// Fenêtres visibles avant le lancement, hors launcher : toute nouvelle
    /// fenêtre absente de cet ensemble est candidate.
    pub(super) fn snapshot() -> HashSet<isize> {
        unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let windows = unsafe { &mut *(lparam as *mut HashSet<isize>) };
            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            if pid != 0
                && pid != unsafe { GetCurrentProcessId() }
                && unsafe { IsWindowVisible(hwnd) } != 0
            {
                windows.insert(hwnd as isize);
            }
            TRUE
        }

        let mut windows = HashSet::new();
        unsafe {
            EnumWindows(Some(collect), &mut windows as *mut _ as LPARAM);
        }
        windows
    }

    /// Ramène au premier plan la première fenêtre visible du processus.
    /// Retourne `false` si le processus n'a pas encore de fenêtre.
    pub(super) fn focus_pid(target_pid: u32) -> bool {
        struct Search {
            target_pid: u32,
            hwnd: Option<HWND>,
        }

        unsafe extern "system" fn inspect(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let search = unsafe { &mut *(lparam as *mut Search) };
            if search.hwnd.is_some() {
                return FALSE;
            }
            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            if pid != search.target_pid || unsafe { IsWindowVisible(hwnd) } == 0 {
                return TRUE;
            }
            search.hwnd = Some(hwnd);
            FALSE
        }

        let mut search = Search {
            target_pid,
            hwnd: None,
        };
        unsafe {
            EnumWindows(Some(inspect), &mut search as *mut _ as LPARAM);
        }
        let Some(hwnd) = search.hwnd else {
            return false;
        };
        unsafe {
            ShowWindow(hwnd, SW_RESTORE);
            SetForegroundWindow(hwnd);
        }
        true
    }

    /// Chemin de l'exécutable propriétaire d'un processus, si accessible.
    fn process_path(pid: u32) -> Option<PathBuf> {
        use std::os::windows::ffi::OsStringExt;

        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid) };
        if process.is_null() {
            return None;
        }
        let mut buffer = [0u16; 1024];
        let mut size = buffer.len() as DWORD;
        let read =
            unsafe { QueryFullProcessImageNameW(process, 0, buffer.as_mut_ptr(), &mut size) };
        unsafe { CloseHandle(process) };
        if read == 0 || size == 0 {
            return None;
        }
        Some(PathBuf::from(std::ffi::OsString::from_wide(
            &buffer[..size as usize],
        )))
    }

    /// Nouvelle fenêtre du jeu : priorité au processus installé dans le dossier
    /// du jeu, sinon la première grande fenêtre apparue depuis le snapshot.
    fn find(snapshot: &HashSet<isize>, game_root: &Path) -> Option<HWND> {
        struct Search<'a> {
            snapshot: &'a HashSet<isize>,
            game_root: &'a Path,
            fallback: Option<HWND>,
            priority: Option<HWND>,
        }

        unsafe extern "system" fn inspect(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let search = unsafe { &mut *(lparam as *mut Search<'_>) };
            if search.priority.is_some() {
                return FALSE;
            }
            if search.snapshot.contains(&(hwnd as isize)) {
                return TRUE;
            }
            if unsafe { IsWindowVisible(hwnd) } == 0 {
                return TRUE;
            }

            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            if pid == 0 || pid == unsafe { GetCurrentProcessId() } {
                return TRUE;
            }

            let mut cloaked = 0u32;
            let cloaked_result = unsafe {
                DwmGetWindowAttribute(
                    hwnd,
                    DWMWA_CLOAKED as DWORD,
                    &mut cloaked as *mut u32 as *mut _,
                    std::mem::size_of::<u32>() as DWORD,
                )
            };
            if cloaked_result == 0 && cloaked != 0 {
                return TRUE;
            }

            let mut rect: RECT = unsafe { std::mem::zeroed() };
            if unsafe { GetWindowRect(hwnd, &mut rect) } == 0
                || rect.right - rect.left < MIN_WIDTH
                || rect.bottom - rect.top < MIN_HEIGHT
            {
                return TRUE;
            }

            if process_path(pid).is_some_and(|path| path_is_inside(&path, search.game_root)) {
                search.priority = Some(hwnd);
                return FALSE;
            }
            if search.fallback.is_none() {
                search.fallback = Some(hwnd);
            }
            TRUE
        }

        let mut search = Search {
            snapshot,
            game_root,
            fallback: None,
            priority: None,
        };
        unsafe {
            EnumWindows(Some(inspect), &mut search as *mut _ as LPARAM);
        }
        search.priority.or(search.fallback)
    }

    /// Range le launcher derrière le jeu et retire le premier plan forcé.
    fn dismiss_launcher(app: &tauri::AppHandle) {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_always_on_top(false);
            let _ = window.minimize();
        }
    }

    /// Attend la fenêtre du jeu puis lui donne le premier plan. Le polling
    /// s'arrête dès la fenêtre trouvée, au timeout ou à la fin de la session.
    pub(super) fn watch(
        app: tauri::AppHandle,
        game_root: PathBuf,
        game_id: String,
        snapshot: HashSet<isize>,
        stop: Arc<AtomicBool>,
    ) {
        let deadline = Instant::now() + TIMEOUT;
        let hwnd = loop {
            if stop.load(Ordering::Relaxed) {
                return;
            }
            if let Some(hwnd) = find(&snapshot, &game_root) {
                break hwnd;
            }
            if Instant::now() >= deadline {
                eprintln!(
                    "[jeu] fenêtre de {game_id} introuvable après {} s",
                    TIMEOUT.as_secs()
                );
                // Le splash se referme de lui-même après 45 s : rendre la main
                // à l'accueil plutôt que de révéler le bureau.
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_always_on_top(false);
                }
                return;
            }
            std::thread::sleep(POLL_INTERVAL);
        };

        // Le jeu vient de créer sa fenêtre : laisser le moteur graphique
        // présenter sa première image avant de retirer le splash.
        std::thread::sleep(FRAME_DELAY);
        if stop.load(Ordering::Relaxed) {
            return;
        }

        unsafe {
            ShowWindow(hwnd, SW_RESTORE);
            SetForegroundWindow(hwnd);
        }
        dismiss_launcher(&app);
        if let Err(error) = app.emit("game-window-ready", GameWindowReady { game_id }) {
            eprintln!("[jeu] émission de game-window-ready impossible: {error}");
        }
    }
}

/// Détection d'un processus déjà actif par son nom d'exécutable.
/// Win32 uniquement : permet de ne jamais démarrer un second `Game.exe`.
#[cfg(target_os = "windows")]
mod process_guard {
    use std::path::Path;
    use winapi::shared::minwindef::FALSE;
    use winapi::um::handleapi::{CloseHandle, INVALID_HANDLE_VALUE};
    use winapi::um::tlhelp32::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };

    /// PID du premier processus dont le nom correspond, hors launcher.
    pub(super) fn find_pid(exe: &Path) -> Option<u32> {
        let target = exe.file_name()?.to_string_lossy().to_string();
        if target.is_empty() {
            return None;
        }

        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE {
                eprintln!("[jeu] snapshot des processus indisponible");
                return None;
            }

            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut current = Process32FirstW(snapshot, &mut entry);
            let mut found = None;
            while current != FALSE {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|character| *character == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                if entry.th32ProcessID != std::process::id() && name.eq_ignore_ascii_case(&target) {
                    found = Some(entry.th32ProcessID);
                    break;
                }
                current = Process32NextW(snapshot, &mut entry);
            }
            CloseHandle(snapshot);
            found
        }
    }
}

// --------------------------------------------------------------------------
// Suivi du jeu lancé : temps de jeu réel, même avec un lanceur intermédiaire.
// --------------------------------------------------------------------------

/// Écart entre deux lectures de la table des processus : 5 s suffisent pour
/// mesurer une session et gardent un coût CPU nul pendant la partie.
const PROCESS_POLL_INTERVAL: Duration = Duration::from_secs(5);

/// Fenêtre de grâce après la sortie d'un bootstrapper (6 à 8 s) : le vrai jeu
/// a le temps de créer ses processus avant le premier verdict.
const BOOTSTRAP_GRACE: Duration = Duration::from_secs(7);

/// Un exécutable qui rend la main en moins de 15 s est un lanceur intermédiaire
/// (Rockstar, REDlauncher, `cmd /c start`, `.bat`…).
const QUICK_EXIT: Duration = Duration::from_secs(15);

/// Attente maximale d'un lanceur lent quand aucun processus du jeu n'a encore
/// été observé : au-delà, la session est conclue.
const STARTUP_BUDGET: Duration = Duration::from_secs(60);

/// Profondeur d'exploration du dossier du jeu et plafond d'entrées lues : ce
/// scan a lieu une seule fois au lancement, jamais pendant la partie.
const SCAN_DEPTH: u8 = 3;
const SCAN_LIMIT: usize = 4000;

/// Dossiers techniques ignorés pendant la recherche des exécutables.
const SKIPPED_DIRS: [&str; 9] = [
    "_commonredist",
    "redist",
    "redistributables",
    "directx",
    "vcredist",
    "support",
    "installers",
    ".git",
    "node_modules",
];

/// Préfixes d'utilitaires jamais pris pour le jeu principal.
const UTILITY_PREFIXES: [&str; 10] = [
    "unins",
    "crashreport",
    "unitycrashhandler",
    "vc_redist",
    "vcredist",
    "dxsetup",
    "dxwebsetup",
    "redprelauncher",
    "setup",
    "install",
];

/// Dossiers d'exécutables à dépasser pour retrouver la racine du jeu.
#[cfg(any(target_os = "windows", test))]
const BINARY_DIRS: [&str; 8] = [
    "bin", "bin32", "bin64", "binaries", "win32", "win64", "x64", "x86",
];

/// Racine du jeu : `...\Jeu\Binaries\Win64\Jeu.exe` → `...\Jeu`, et pour un
/// bundle macOS `.../Jeu.app/Contents/MacOS/Jeu` → `.../Jeu.app`.
fn game_root_dir(executable: &Path) -> PathBuf {
    #[cfg(target_os = "macos")]
    for ancestor in executable.ancestors() {
        let is_bundle = ancestor
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("app"));
        if is_bundle {
            return ancestor.to_path_buf();
        }
    }

    let parent = executable
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));
    #[cfg(any(target_os = "windows", test))]
    {
        let mut current = parent;
        for _ in 0..BINARY_DIRS.len() {
            let name = current
                .file_name()
                .and_then(|name| name.to_str())
                .map(str::to_ascii_lowercase)
                .unwrap_or_default();
            if !BINARY_DIRS.contains(&name.as_str()) {
                break;
            }
            match current.parent() {
                Some(parent) => current = parent.to_path_buf(),
                None => break,
            }
        }
        return current;
    }

    #[cfg(not(any(target_os = "windows", test)))]
    parent
}

/// Un exécutable appartient-il au jeu ? Comparaison insensible à la casse et
/// aux séparateurs, sans confondre `\Doom` avec `\Doom Eternal`.
fn path_is_inside(candidate: &Path, root: &Path) -> bool {
    let separator = std::path::MAIN_SEPARATOR.to_string();
    let normalize = |path: &Path| {
        let raw = path.to_string_lossy().to_string();
        // Préfixe canonique `\\?\` retiré avant l'unification des séparateurs.
        let raw = raw
            .strip_prefix("\\\\?\\")
            .map(str::to_string)
            .unwrap_or(raw);
        let mut raw = raw.replace(['/', '\\'], &separator);
        // Windows et macOS (APFS par défaut) sont insensibles à la casse.
        #[cfg(any(target_os = "windows", target_os = "macos"))]
        {
            raw = raw.to_lowercase();
        }
        let trimmed = raw.trim_end_matches(std::path::MAIN_SEPARATOR).to_string();
        if trimmed.ends_with(':') {
            format!("{trimmed}{separator}")
        } else {
            trimmed
        }
    };
    let root = normalize(root);
    let candidate = normalize(candidate);
    if root.is_empty() || !candidate.starts_with(&root) {
        return false;
    }
    matches!(
        candidate[root.len()..].chars().next(),
        None | Some(std::path::MAIN_SEPARATOR)
    )
}

/// Ajoute un nom d'exécutable et son radical : `sysinfo` renvoie tantôt
/// `Game.exe`, tantôt `Game` selon la plateforme qui publie le nom.
fn insert_process_name(names: &mut HashSet<String>, name: &str) {
    let lower = name.to_ascii_lowercase();
    if let Some((stem, _)) = lower.rsplit_once('.') {
        names.insert(stem.to_string());
    }
    names.insert(lower);
}

/// Utilitaire d'installation, de crash ou de redistribuable : jamais le jeu.
fn is_utility_executable(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    UTILITY_PREFIXES
        .iter()
        .any(|prefix| lower.starts_with(prefix))
}

/// Vrai si le fichier peut être l'exécutable principal du jeu.
fn is_game_executable(path: &Path) -> bool {
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    #[cfg(target_os = "windows")]
    return extension == "exe";

    #[cfg(target_os = "macos")]
    return extension.is_empty() || extension == "exe";

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        use std::os::unix::fs::PermissionsExt;
        if extension == "exe" {
            return true;
        }
        extension.is_empty()
            && path
                .metadata()
                .is_ok_and(|metadata| metadata.permissions().mode() & 0o111 != 0)
    }
}

/// Exécutables candidats sous la racine du jeu (profondeur ≤ 3), hors
/// utilitaires. Aucun accès disque n'est fait ensuite pendant la session.
fn scan_game_executables(root: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut budget = SCAN_LIMIT;
    let mut stack = vec![(root.to_path_buf(), 0u8)];
    while let Some((directory, depth)) = stack.pop() {
        // Trois niveaux de sous-dossiers au maximum.
        if depth >= SCAN_DEPTH {
            continue;
        }
        let Ok(entries) = fs::read_dir(&directory) else {
            continue;
        };
        for entry in entries.flatten() {
            if budget == 0 {
                break;
            }
            budget -= 1;
            let path = entry.path();
            if path.is_dir() {
                let name = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if depth + 1 < SCAN_DEPTH && !SKIPPED_DIRS.contains(&name.as_str()) {
                    stack.push((path, depth + 1));
                }
                continue;
            }
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if is_utility_executable(name) || !is_game_executable(&path) {
                continue;
            }
            found.push(path);
            // Une bibliothèque de jeux peut être volumineuse : on s'arrête tôt.
            if found.len() >= 64 {
                return found;
            }
        }
    }
    found
}

/// Fenêtre de démarrage raté : session plus courte que cette durée avec un
/// code de sortie non nul.
const CRASH_WINDOW: std::time::Duration = std::time::Duration::from_secs(2);

/// Un seul lancement de jeu à la fois, pendant toute la session : les appels
/// concurrents (clavier, clic, manette) sont rejetés avant tout `Command::new`.
static GAME_LAUNCH_LOCK: AtomicBool = AtomicBool::new(false);

/// Session de jeu en cours de suivi : `quit_app` s'en sert pour créditer la
/// partie et arrêter la surveillance avant de quitter.
#[derive(Clone)]
struct ActiveSession {
    game_id: String,
    started: Instant,
    /// Demande d'arrêt adressée au thread de surveillance.
    stop_requested: Arc<AtomicBool>,
    /// Passé à vrai une seule fois par la clôture de la session.
    finalized: Arc<AtomicBool>,
}

static ACTIVE_SESSION: Mutex<Option<ActiveSession>> = Mutex::new(None);

/// Vrai si une partie suivie est en cours (jeu encore lancé). Sert à garder
/// DS4Windows en vie tant qu'un jeu en a besoin.
pub(crate) fn game_session_active() -> bool {
    ACTIVE_SESSION
        .lock()
        .map(|slot| slot.is_some())
        .unwrap_or(false)
}

/// Sérialise la clôture d'une session : le moniteur et `quit_app` peuvent
/// arriver en même temps, un seul crédite la durée.
static SESSION_FINALIZE_LOCK: Mutex<()> = Mutex::new(());

fn register_active_session(game_id: &str, started: Instant) -> ActiveSession {
    let session = ActiveSession {
        game_id: game_id.to_string(),
        started,
        stop_requested: Arc::new(AtomicBool::new(false)),
        finalized: Arc::new(AtomicBool::new(false)),
    };
    if let Ok(mut slot) = ACTIVE_SESSION.lock() {
        *slot = Some(session.clone());
    }
    session
}

/// Cible réelle d'un lancement : programme exécuté, dossier d'installation du
/// jeu, et exécutables reconnus pendant toute la session.
struct LaunchPlan {
    program: PathBuf,
    args: Vec<String>,
    workdir: PathBuf,
    root: PathBuf,
    names: HashSet<String>,
    /// Lancement indirect : raccourci, `.url`, `.bat` ou bundle `.app`. Le
    /// processus initial n'est alors pas le jeu.
    indirect: bool,
}

#[cfg(target_os = "windows")]
fn resolve_windows_shortcut(path: &Path) -> Option<PathBuf> {
    use std::os::windows::process::CommandExt;

    // CREATE_NO_WINDOW : la résolution ne fait clignoter aucune console.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let escaped = path.to_string_lossy().replace('\'', "''");
    let script = format!(
        "(New-Object -ComObject WScript.Shell).CreateShortcut('{escaped}').TargetPath"
    );
    let output = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script.as_str()])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if raw.is_empty() {
        return None;
    }
    let target = PathBuf::from(raw);
    target.is_file().then_some(target)
}

/// Hors Windows, aucun raccourci `.lnk` n'existe : rien à résoudre.
#[cfg(not(target_os = "windows"))]
fn resolve_windows_shortcut(_path: &Path) -> Option<PathBuf> {
    None
}

/// Chemin réel visé par un raccourci `.lnk` (Windows) ou `.url`.
fn resolve_shortcut(path: &Path) -> Option<PathBuf> {
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())?
        .to_ascii_lowercase();
    match extension.as_str() {
        "lnk" => resolve_windows_shortcut(path),
        "url" => {
            let content = fs::read_to_string(path).ok()?;
            let target = content.lines().find_map(|line| {
                let (key, value) = line.split_once('=')?;
                if key.trim().eq_ignore_ascii_case("url") {
                    Some(value.trim().to_string())
                } else {
                    None
                }
            })?;
            let candidate = PathBuf::from(target);
            candidate.is_file().then_some(candidate)
        }
        _ => None,
    }
}

impl LaunchPlan {
    /// Prépare le lancement : résout le raccourci pour retrouver le dossier
    /// d'installation, choisit le programme à exécuter et liste les
    /// exécutables candidats du jeu.
    fn build(exe: &Path, options: &[String]) -> Self {
        let extension = exe
            .extension()
            .and_then(|extension| extension.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let resolved = resolve_shortcut(exe);
        let target = resolved.clone().unwrap_or_else(|| exe.to_path_buf());
        let root = game_root_dir(&target);
        let workdir = exe
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| root.clone());

        let mut program = exe.to_path_buf();
        let mut args = options.to_vec();
        let mut indirect = false;

        #[cfg(target_os = "windows")]
        {
            match extension.as_str() {
                // Un `.lnk` ou un `.url` passe par le shell : `Command` ne sait
                // pas les exécuter directement. Le processus initial rend la
                // main aussitôt, d'où le suivi par dossier / nom.
                "lnk" | "url" => {
                    program = PathBuf::from("cmd");
                    args = vec![
                        "/C".to_string(),
                        "start".to_string(),
                        String::new(),
                        exe.to_string_lossy().to_string(),
                    ];
                    indirect = true;
                }
                "bat" | "cmd" => {
                    program = PathBuf::from("cmd");
                    args = vec![
                        "/C".to_string(),
                        "call".to_string(),
                        exe.to_string_lossy().to_string(),
                    ];
                    indirect = true;
                }
                _ => {}
            }
        }

        #[cfg(target_os = "macos")]
        if extension == "app" || extension == "webloc" || extension == "url" {
            // Un bundle `.app` est un dossier : il s'ouvre par LaunchServices.
            program = PathBuf::from("open");
            args = vec![exe.to_string_lossy().to_string()];
            indirect = true;
        }

        // Le parent d'un raccourci non résolu peut être le Bureau : dans ce cas
        // on se fie seulement au nom d'exécutable.
        let scan = resolved.is_some() || extension != "lnk";
        let mut names = HashSet::new();
        if scan {
            for candidate in scan_game_executables(&root) {
                if let Some(name) = candidate.file_name().and_then(|name| name.to_str()) {
                    insert_process_name(&mut names, name);
                }
            }
        }
        for candidate in [&target, exe] {
            if let Some(name) = candidate.file_name().and_then(|name| name.to_str()) {
                insert_process_name(&mut names, name);
            }
        }

        Self {
            program,
            args,
            workdir,
            root,
            names,
            indirect,
        }
    }
}

/// Démarre le jeu depuis son dossier (DLL et sauvegardes locales incluses).
fn spawn_game(plan: &LaunchPlan, title: &str) -> Result<std::process::Child, String> {
    let mut command = std::process::Command::new(&plan.program);
    command
        .current_dir(&plan.workdir)
        .args(&plan.args)
        // Aucun descripteur bloquant hérité : les sorties du jeu ne retiennent
        // ni le launcher ni un pipe ouvert.
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());

    // CREATE_NEW_PROCESS_GROUP : le jeu ne partage pas le groupe de processus
    // du launcher et peut être détaché proprement, comme un jeu non-Steam.
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        command.creation_flags(CREATE_NEW_PROCESS_GROUP);
    }

    command
        .spawn()
        .map_err(|error| format!("lancement de {title} impossible: {error}"))
}

/// Vrai si un processus du jeu est encore actif : processus lancé, descendant,
/// exécutable installé dans le dossier du jeu, ou nom d'exécutable connu.
fn find_game_process(system: &mut System, plan: &LaunchPlan, initial_pid: u32) -> bool {
    // Seul le chemin des exécutables est relu : ni environnement, ni CPU ni
    // mémoire pour l'ensemble de la table des processus.
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::new().with_exe(UpdateKind::OnlyIfNotSet),
    );

    let initial = Pid::from_u32(initial_pid);
    let launcher = std::process::id();
    // PID 0 : session adoptée (jeu déjà lancé), aucun parent à remonter.
    let track_pid = initial_pid != 0;

    // Descendants du processus lancé, directs ou indirects (un bootstrapper
    // peut lui-même relancer un second processus).
    let mut descendants: HashSet<Pid> = HashSet::new();
    let mut grew = track_pid;
    while grew {
        grew = false;
        for (pid, process) in system.processes() {
            if *pid == initial || descendants.contains(pid) {
                continue;
            }
            let from_session = process
                .parent()
                .is_some_and(|parent| parent == initial || descendants.contains(&parent));
            if from_session {
                descendants.insert(*pid);
                grew = true;
            }
        }
    }

    // Racine d'un disque : trop large pour servir de filtre de chemin.
    let match_path = plan.root.parent().is_some();
    for (pid, process) in system.processes() {
        if pid.as_u32() == launcher {
            continue;
        }
        if track_pid && (*pid == initial || descendants.contains(pid)) {
            return true;
        }
        // Nom publié par la table des processus : disponible même quand le
        // chemin exact est refusé (processus élevé, protégé ou d'un autre
        // utilisateur).
        if plan
            .names
            .contains(&process.name().to_string_lossy().to_ascii_lowercase())
        {
            return true;
        }
        let Some(exe) = process.exe() else {
            continue;
        };
        if match_path && path_is_inside(exe, &plan.root) {
            return true;
        }
        if exe
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| plan.names.contains(&name.to_ascii_lowercase()))
        {
            return true;
        }
    }
    false
}

/// Surveille la session toutes les 5 s et renvoie la durée réelle une fois le
/// dernier processus du jeu terminé. Aucune boucle ne tourne dans la WebView.
fn monitor_game_session(
    plan: &LaunchPlan,
    initial_pid: u32,
    child_exited: &AtomicBool,
    fast_failure: &AtomicBool,
    exit_code: &Mutex<Option<i32>>,
    exit_at: &Mutex<Option<Instant>>,
    started: Instant,
    stop_requested: &AtomicBool,
) -> (Duration, Option<i32>) {
    monitor_game_session_with_interval(
        plan,
        initial_pid,
        child_exited,
        fast_failure,
        exit_code,
        exit_at,
        started,
        stop_requested,
        PROCESS_POLL_INTERVAL,
    )
}

/// Même surveillance avec un intervalle d'échantillonnage explicite, pour les
/// tests qui ne peuvent pas attendre cinq secondes par itération.
#[allow(clippy::too_many_arguments)]
fn monitor_game_session_with_interval(
    plan: &LaunchPlan,
    initial_pid: u32,
    child_exited: &AtomicBool,
    fast_failure: &AtomicBool,
    exit_code: &Mutex<Option<i32>>,
    exit_at: &Mutex<Option<Instant>>,
    started: Instant,
    stop_requested: &AtomicBool,
    poll: Duration,
) -> (Duration, Option<i32>) {
    let mut system = System::new();
    let mut last_seen = started;
    let mut observed = false;
    let mut bootstrap_exited = false;
    // Lancement direct : le programme exécuté est lui-même dans le dossier du
    // jeu, donc aucun lanceur ne peut apparaître après sa sortie.
    let direct = !plan.indirect && path_is_inside(&plan.program, &plan.root);
    // Lancement indirect : laisser le shell ou le lanceur démarrer le jeu.
    let mut grace_deadline = plan.indirect.then(|| Instant::now() + BOOTSTRAP_GRACE);

    loop {
        std::thread::sleep(poll);
        // Quitter le launcher pendant une partie : le moniteur rend la main
        // sans attendre la fin du jeu (la durée est créditée par quit_app).
        if stop_requested.load(Ordering::SeqCst) {
            break;
        }
        let now = Instant::now();
        let child_alive = !child_exited.load(Ordering::Relaxed);
        let matching = child_alive || find_game_process(&mut system, plan, initial_pid);
        if matching {
            observed = true;
            last_seen = now;
        }

        if !child_alive && !bootstrap_exited {
            bootstrap_exited = true;
            // Échec immédiat (code non nul) : aucun lanceur à attendre.
            if fast_failure.load(Ordering::Relaxed) && !matching {
                break;
            }
            // Sortie rapide : c'était un bootstrapper, le vrai jeu arrive.
            if now.duration_since(started) < QUICK_EXIT && grace_deadline.is_none() {
                grace_deadline = Some(now + BOOTSTRAP_GRACE);
            }
        }

        if matching || grace_deadline.is_some_and(|deadline| now < deadline) {
            continue;
        }
        // Rien n'a encore été vu : un lanceur lent peut encore démarrer le jeu.
        // Un jeu lancé directement n'a personne à attendre.
        if !observed && !direct && now.duration_since(started) < STARTUP_BUDGET {
            continue;
        }
        break;
    }

    // Session reconnue : dernière observation. Sinon, seule la durée du
    // processus réellement lancé est créditée (échec de démarrage).
    let elapsed = if stop_requested.load(Ordering::SeqCst) {
        // Arrêt demandé pendant que le jeu tourne encore.
        Instant::now().saturating_duration_since(started)
    } else if observed {
        last_seen.saturating_duration_since(started)
    } else {
        exit_at
            .lock()
            .ok()
            .and_then(|slot| *slot)
            .map(|at| at.saturating_duration_since(started))
            .unwrap_or_default()
    };
    let code = exit_code.lock().ok().and_then(|slot| *slot);
    (elapsed, code)
}

/// Payload de fin de session : le front crédite la durée au jeu concerné.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GameSessionEnded {
    game_id: String,
    duration_seconds: u64,
    /// Total cumulé déjà écrit sur le disque : le front n'a rien à additionner.
    total_playtime_seconds: u64,
    /// Date de la dernière session (ms epoch), pour le tri « Récents ».
    last_played: Option<u64>,
    exit_code: Option<i32>,
    crashed: bool,
}

/// Dossier d'installation du jeu : racine utile (dossier du bundle `.app`,
/// dossier parent de l'exécutable) où chercher AppID et succès locaux.
fn game_install_dir(game: &Game) -> Option<PathBuf> {
    if game.exe_path.trim().is_empty() {
        return None;
    }
    Some(game_root_dir(&PathBuf::from(game.exe_path.trim())))
}

/// Dossier d'un jeu déjà associé à un AppID (pour lire ses succès locaux).
pub(crate) fn game_dir_for_appid(app: &tauri::AppHandle, appid: &str) -> Option<PathBuf> {
    load_games(app)
        .ok()?
        .iter()
        .find(|game| game.steam_appid.as_deref() == Some(appid))
        .and_then(game_install_dir)
}

/// AppID d'un jeu : métadonnées, puis détection locale dans son dossier, puis
/// recherche Steam par titre normalisé. Le résultat est mémorisé sur disque.
async fn resolve_game_appid(app: &tauri::AppHandle, game: &Game) -> Option<String> {
    if let Some(appid) = game.steam_appid.as_ref().filter(|id| !id.is_empty()) {
        return Some(appid.clone());
    }

    let mut found = game_install_dir(game).and_then(|dir| find_steam_appid(&dir));
    if found.is_none() {
        let client = reqwest::Client::builder()
            .user_agent(concat!("ps4-launcher/", env!("CARGO_PKG_VERSION")))
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .ok()?;
        found = search_steam_appid(&client, &game.title).await.ok().flatten();
    }
    let appid = found?;

    if let Ok(mut games) = load_games(app) {
        if let Some(entry) = games.iter_mut().find(|entry| entry.id == game.id) {
            entry.steam_appid = Some(appid.clone());
        }
        if let Err(error) = save_games(app, &games) {
            eprintln!("[trophées] mémorisation de l'AppID impossible: {error}");
        }
    }
    Some(appid)
}

/// Résolution + synchronisation multi-sources d'un jeu, puis diffusion du
/// rapport complet au frontend (`trophies-updated`).
async fn sync_trophies_for_game(
    app: &tauri::AppHandle,
    game_id: &str,
) -> Result<trophies::TrophyReport, String> {
    let games = load_games(app)?;
    let game = games
        .iter()
        .find(|game| game.id == game_id)
        .ok_or_else(|| format!("jeu introuvable: {game_id}"))?;
    let appid = resolve_game_appid(app, game)
        .await
        .ok_or_else(|| format!("Steam AppID introuvable pour « {} »", game.title))?;
    let game_dir = game_install_dir(game);
    let report = trophies::build_report(app.clone(), appid, game_dir, true).await?;
    trophies::emit_updated(app, game_id, &report);
    Ok(report)
}

/// Action « Synchroniser les trophées » de l'écran Trophées.
#[tauri::command]
async fn sync_game_trophies(
    app: tauri::AppHandle,
    game_id: String,
) -> Result<trophies::TrophyReport, String> {
    sync_trophies_for_game(&app, &game_id).await
}

/// Synchronisation silencieuse : l'interface n'attend jamais le réseau.
/// Ignorée pendant une partie pour respecter le 0 % CPU/GPU en jeu.
fn trigger_trophy_sync(app: &tauri::AppHandle, game_id: String) {
    if GAME_LAUNCH_LOCK.load(Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = sync_trophies_for_game(&app, &game_id).await {
            eprintln!("[trophées] synchronisation de {game_id}: {error}");
        }
    });
}

/// Une seule passe au démarrage, en arrière-plan et sans jamais chevaucher une
/// partie lancée entre-temps.
fn sync_trophies_on_startup(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        // Laisse la WebView finir son premier rendu avant le réseau.
        std::thread::sleep(std::time::Duration::from_secs(3));
        let games = load_games(&app).unwrap_or_default();
        for game in games {
            if GAME_LAUNCH_LOCK.load(Ordering::SeqCst) {
                break;
            }
            let app_ref = app.clone();
            let game_id = game.id.clone();
            tauri::async_runtime::block_on(async move {
                if let Err(error) = sync_trophies_for_game(&app_ref, &game_id).await {
                    eprintln!("[trophées] démarrage, {game_id}: {error}");
                }
            });
        }
    });
}

/// Ramène le launcher au premier plan : réafficher, retirer le premier plan
/// forcé, restaurer, réimposer le plein écran puis prendre le focus. Ordre
/// Windows : `unminimize` seul ne suffit pas si la fenêtre a été masquée.
fn reveal_launcher_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_always_on_top(false);
        let _ = window.unminimize();
        let _ = window.set_fullscreen(true);
        let _ = window.set_focus();
    }
}

/// Coupe (ou rétablit) le son de la WebView2 elle-même pendant une session de
/// jeu. Le verrou audio du front coupe déjà tout, mais la WebView2 sous
/// Windows peut continuer à jouer un média ou un son Web Audio en arrière-plan
/// malgré la minimisation : la sourdine native garantit le silence. L'état
/// désiré est relu au moment de l'application, donc le dernier appel gagne
/// toujours, même si deux bascules se croisent.
#[cfg(target_os = "windows")]
fn set_launcher_audio_muted(app: &tauri::AppHandle, muted: bool) {
    use std::sync::atomic::AtomicBool;
    static WEBVIEW_MUTED: AtomicBool = AtomicBool::new(false);
    WEBVIEW_MUTED.store(muted, Ordering::SeqCst);
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("pulseps4-webview-mute".to_string())
        .spawn(move || {
            let Some(window) = app.get_webview_window("main") else {
                return;
            };
            let result = window.with_webview(move |webview| {
                use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
                use windows_core::Interface;
                let muted = WEBVIEW_MUTED.load(Ordering::SeqCst);
                let controller = webview.controller();
                let applied = unsafe {
                    controller
                        .CoreWebView2()
                        .and_then(|core| core.cast::<ICoreWebView2_8>())
                        .and_then(|core| core.SetIsMuted(muted))
                };
                if let Err(error) = applied {
                    eprintln!("[audio] sourdine de la WebView2 indisponible: {error}");
                }
            });
            if let Err(error) = result {
                eprintln!("[audio] accès à la WebView2 pour la sourdine impossible: {error}");
            }
        });
    if let Err(error) = spawned {
        eprintln!("[audio] fil de sourdine WebView2 impossible: {error}");
    }
}

#[cfg(not(target_os = "windows"))]
fn set_launcher_audio_muted(_app: &tauri::AppHandle, _muted: bool) {}

/// Rend la main au launcher : durée créditée et sauvegardée, fenêtre restaurée
/// au premier plan, plein écran réimposé, puis événements pour le front.
/// Crédite une session au jeu `game_id` : durée cumulée sans débordement et
/// date de la dernière partie. Renvoie le total et la date si le jeu existe.
fn credit_session_playtime(
    games: &mut [Game],
    game_id: &str,
    seconds: u64,
    played_at: u64,
) -> Option<(u64, u64)> {
    let game = games.iter_mut().find(|game| game.id == game_id)?;
    game.playtime_seconds = game.playtime_seconds.saturating_add(seconds);
    game.last_played = Some(played_at);
    Some((game.playtime_seconds, played_at))
}

/// Un jeu qui rend la main presque aussitôt avec un code non nul n'a pas
/// démarré correctement (mauvaise DLL, dépendance manquante, etc.).
fn session_crashed(elapsed: Duration, exit_code: Option<i32>) -> bool {
    elapsed < CRASH_WINDOW && exit_code.is_some_and(|code| code != 0)
}

fn finish_game_session(
    app: &tauri::AppHandle,
    game_id: &str,
    elapsed: Duration,
    exit_code: Option<i32>,
    finalized: &Arc<AtomicBool>,
    quitting: bool,
) {
    // Un seul crédit par session : le moniteur et `quit_app` peuvent tenter
    // de clôturer la même partie au même instant. Le second attend que le
    // premier ait fini d'écrire, puis ne fait rien.
    let _guard = SESSION_FINALIZE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if finalized.swap(true, Ordering::SeqCst) {
        return;
    }
    // Crédit immédiat côté Rust : la durée est écrite sur le disque même si la
    // WebView est suspendue, masquée ou en cours de rechargement. L'unité est
    // la seconde, donc les sessions de moins d'une minute restent comptées.
    let seconds = elapsed.as_secs();
    let mut total_playtime_seconds = 0u64;
    let mut last_played = None;
    match load_games(app) {
        Ok(mut games) => {
            if let Some((total, played_at)) =
                credit_session_playtime(&mut games, game_id, seconds, now_millis())
            {
                total_playtime_seconds = total;
                last_played = Some(played_at);
            }
            match save_games(app, &games) {
                Ok(()) => {
                    // Le front applique la liste telle quelle : accueil,
                    // bibliothèque et profil affichent le nouveau total.
                    if let Err(error) = app.emit("games-updated", &games) {
                        eprintln!("[session] émission de games-updated impossible: {error}");
                    }
                }
                Err(error) => {
                    eprintln!("[session] sauvegarde du temps de jeu impossible: {error}")
                }
            }
        }
        Err(error) => eprintln!("[session] lecture de la bibliothèque impossible: {error}"),
    }

    if !quitting {
        reveal_launcher_window(app);
        // Le jeu est terminé : la WebView2 redevient audible avant que le
        // lancement ne rouvre le verrou audio côté front.
        set_launcher_audio_muted(app, false);

        let crashed = session_crashed(elapsed, exit_code);
        if crashed {
            eprintln!(
                "[session] {game_id} s'est arrêté après {} ms (code {:?})",
                elapsed.as_millis(),
                exit_code
            );
        }
        let payload = GameSessionEnded {
            game_id: game_id.to_string(),
            duration_seconds: seconds,
            total_playtime_seconds,
            last_played,
            exit_code,
            crashed,
        };
        if let Err(error) = app.emit("game-session-ended", payload) {
            eprintln!("[session] émission de game-session-ended impossible: {error}");
        }
        let _ = app.emit("game-closed", game_id);
    }

    // La session est retirée avant de libérer le verrou : un relancement
    // immédiat ne peut pas voir sa nouvelle session effacée par l'ancienne.
    // La comparaison porte sur la session elle-même, pas sur l'identifiant.
    if let Ok(mut slot) = ACTIVE_SESSION.lock()
        && slot
            .as_ref()
            .is_some_and(|session| Arc::ptr_eq(&session.finalized, finalized))
    {
        *slot = None;
    }

    // La session est entièrement terminée et enregistrée : un nouveau lancement
    // est autorisé. Le verrou n'est libéré qu'après l'écriture disque, pour
    // qu'un lancement concurrent ne puisse pas écraser le total crédité.
    GAME_LAUNCH_LOCK.store(false, Ordering::SeqCst);

    // Succès obtenus pendant la partie : relus immédiatement après la fermeture.
    // Lors d'une fermeture du launcher, la passe de démarrage suivante s'en
    // charge : inutile de lancer une requête réseau pendant l'extinction.
    if !quitting {
        trigger_trophy_sync(app, game_id.to_string());
    }
}

/// Lance le jeu puis surveille sa session jusqu'à la fermeture complète. Le
/// processus est démarré ici (les erreurs remontent à l'appel), la suite se
/// fait dans des threads pour ne jamais bloquer l'interface.
fn run_game_session(
    app: tauri::AppHandle,
    exe: PathBuf,
    title: String,
    args: Vec<String>,
    game_id: String,
    started: Instant,
) -> Result<(), String> {
    let plan = LaunchPlan::build(&exe, &args);

    // Snapshot avant le lancement : seules les fenêtres apparues ensuite
    // peuvent être celle du jeu.
    #[cfg(target_os = "windows")]
    let snapshot = game_window::snapshot();

    let mut child = spawn_game(&plan, &title)?;
    let initial_pid = child.id();
    // Le jeu tourne : la WebView2 est muette côté natif pendant toute la
    // session, même si un son échappe au verrou audio du front.
    set_launcher_audio_muted(&app, true);

    // Le processus tourne : la session devient visible de `quit_app`.
    let session = register_active_session(&game_id, started);

    let stop = Arc::new(AtomicBool::new(false));

    #[cfg(target_os = "windows")]
    {
        let watcher_app = app.clone();
        let watcher_root = plan.root.clone();
        let watcher_game = game_id.clone();
        let watcher_stop = stop.clone();
        std::thread::spawn(move || {
            game_window::watch(
                watcher_app,
                watcher_root,
                watcher_game,
                snapshot,
                watcher_stop,
            );
        });
    }

    // Hors Windows, la fenêtre du jeu n'est pas détectable sans API système
    // supplémentaire : le splash est libéré dès le démarrage du processus.
    #[cfg(not(target_os = "windows"))]
    {
        let ready_app = app.clone();
        let ready_game = game_id.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(3));
            let payload = GameWindowReady {
                game_id: ready_game,
            };
            if let Err(error) = ready_app.emit("game-window-ready", payload) {
                eprintln!("[jeu] émission de game-window-ready impossible: {error}");
            }
        });
    }

    // Sortie du processus initial, observée sans bloquer la surveillance : un
    // lanceur intermédiaire rend la main bien avant la fin du jeu.
    let child_exited = Arc::new(AtomicBool::new(false));
    let fast_failure = Arc::new(AtomicBool::new(false));
    let exit_code = Arc::new(Mutex::new(None));
    let exit_at = Arc::new(Mutex::new(None));
    {
        let child_exited = child_exited.clone();
        let fast_failure = fast_failure.clone();
        let exit_code = exit_code.clone();
        let exit_at = exit_at.clone();
        std::thread::spawn(move || {
            let status = child.wait();
            let code = status.ok().and_then(|status| status.code());
            let failed = session_crashed(Instant::now().saturating_duration_since(started), code);
            if let Ok(mut slot) = exit_code.lock() {
                *slot = code;
            }
            if let Ok(mut slot) = exit_at.lock() {
                *slot = Some(Instant::now());
            }
            fast_failure.store(failed, Ordering::Relaxed);
            child_exited.store(true, Ordering::Relaxed);
        });
    }

    std::thread::spawn(move || {
        let (elapsed, code) = monitor_game_session(
            &plan,
            initial_pid,
            &child_exited,
            &fast_failure,
            &exit_code,
            &exit_at,
            started,
            &session.stop_requested,
        );
        // La session est finie : la surveillance de fenêtre ne doit plus
        // masquer le retour au launcher.
        stop.store(true, Ordering::Relaxed);
        finish_game_session(
            &app,
            &game_id,
            elapsed,
            code,
            &session.finalized,
            false,
        );
    });
    Ok(())
}

/// Découpe les options de lancement en arguments, en respectant les guillemets.
/// `-windowed -screen-width 1920` → `["-windowed", "-screen-width", "1920"]`,
/// `-mod-dir "C:\\Mods perso"` reste un seul argument.
fn parse_launch_options(raw: &str) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut started = false;

    for character in raw.chars() {
        match quote {
            Some(delimiter) => {
                if character == delimiter {
                    quote = None;
                } else {
                    current.push(character);
                }
                started = true;
            }
            None => {
                if character == '"' || character == '\'' {
                    quote = Some(character);
                    started = true;
                } else if character.is_whitespace() {
                    if started {
                        args.push(std::mem::take(&mut current));
                        started = false;
                    }
                } else {
                    current.push(character);
                    started = true;
                }
            }
        }
    }

    if started {
        args.push(current);
    }

    args
}

#[tauri::command]
fn get_games(app: tauri::AppHandle) -> Result<Vec<Game>, String> {
    load_games(&app)
}

/// Fermeture propre demandée par le bouton Alimentation : une partie encore
/// suivie est d'abord clôturée (durée créditée et écrite, surveillance
/// arrêtée), puis l'application quitte en laissant Tauri démonter ses fenêtres
/// et ses ressources.
#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    let session = ACTIVE_SESSION
        .lock()
        .ok()
        .and_then(|mut slot| slot.take());
    if let Some(session) = session {
        session.stop_requested.store(true, Ordering::SeqCst);
        let elapsed = session.started.elapsed();
        finish_game_session(
            &app,
            &session.game_id,
            elapsed,
            None,
            &session.finalized,
            true,
        );
        // Le jeu tourne encore : DS4Windows, lancé par PulsePS4, reste actif
        // pour lui et ne sera pas arrêté par la destruction de la fenêtre.
        ds4windows::keep_running_after_exit();
    } else {
        // Fermeture normale : arrête le DS4Windows que PulsePS4 avait lancé.
        ds4windows::shutdown_if_owned();
    }
    app.exit(0);
}

/// Entrée proposée par le scan d'un dossier : le front coche celles à garder.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScannedGame {
    path: String,
    title: String,
}

/// Utilitaires livrés avec les jeux : jamais de vraies entrées de bibliothèque.
const SCAN_IGNORED: [&str; 7] = [
    "unins000",
    "unitycrashhandler",
    "dxsetup",
    "vcredist",
    "redist",
    "crashreporter",
    "vc_redist",
];

/// Le dossier choisi, puis deux niveaux de sous-dossiers au maximum.
const SCAN_MAX_DEPTH: usize = 2;
/// Plafond de sécurité pour les dossiers fourre-tout (bibliothèque Steam…).
const SCAN_MAX_RESULTS: usize = 300;

#[cfg(target_os = "windows")]
const SCAN_EXTENSIONS: [&str; 1] = ["exe"];
#[cfg(not(target_os = "windows"))]
const SCAN_EXTENSIONS: [&str; 1] = ["app"];

fn scan_extension_matches(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            SCAN_EXTENSIONS
                .iter()
                .any(|allowed| ext.eq_ignore_ascii_case(allowed))
        })
}

fn scan_is_ignored(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    SCAN_IGNORED.iter().any(|needle| lower.contains(needle))
}

/// Sur macOS, le `.app` est un bundle : on pointe l'exécutable qu'il contient.
#[cfg(target_os = "macos")]
fn scan_executable(path: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(path.join("Contents").join("MacOS")).ok()?;
    entries
        .flatten()
        .map(|entry| entry.path())
        .find(|candidate| candidate.is_file())
}

#[cfg(not(target_os = "macos"))]
fn scan_executable(path: &Path) -> Option<PathBuf> {
    path.is_file().then(|| path.to_path_buf())
}

/// Titre propre : nom du bundle sur macOS, sinon nom de l'exécutable ou du
/// dossier parent quand l'exécutable porte un nom générique (`Game.exe`).
fn scan_title(path: &Path, exe: &Path) -> String {
    let is_bundle = path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("app"));
    if is_bundle {
        let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        let cleaned = clean_title(stem);
        if !cleaned.is_empty() {
            return cleaned;
        }
    }
    derive_title(exe, exe.parent().unwrap_or_else(|| Path::new(".")))
}

/// Parcourt un dossier (deux niveaux) et propose les exécutables trouvés. Les
/// jeux déjà présents dans la bibliothèque sont écartés : le front n'a plus
/// qu'à cocher, et l'import réutilise `add_game` + `fetch_game_artwork`.
#[tauri::command]
fn scan_games_directory(
    app: tauri::AppHandle,
    dir_path: String,
) -> Result<Vec<ScannedGame>, String> {
    let root = PathBuf::from(dir_path.trim());
    if !root.is_dir() {
        return Err(format!("dossier introuvable: {}", root.display()));
    }

    let mut seen: Vec<String> = load_games(&app)
        .map(|games| {
            games
                .into_iter()
                .map(|game| game.exe_path.to_ascii_lowercase())
                .collect()
        })
        .unwrap_or_default();

    let mut found: Vec<ScannedGame> = Vec::new();
    let mut pending = vec![(root, 0usize)];

    while let Some((dir, depth)) = pending.pop() {
        if found.len() >= SCAN_MAX_RESULTS {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if found.len() >= SCAN_MAX_RESULTS {
                break;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            // Dossiers cachés (`.git`, `.steam`…) : rien à lancer dedans.
            if name.starts_with('.') {
                continue;
            }

            let path = entry.path();
            let is_dir = path.is_dir();
            let is_bundle = is_dir && scan_extension_matches(&name);

            if scan_extension_matches(&name) && !scan_is_ignored(&name) {
                if let Some(exe) = scan_executable(&path) {
                    let key = exe.to_string_lossy().to_ascii_lowercase();
                    if !seen.contains(&key) {
                        seen.push(key);
                        found.push(ScannedGame {
                            path: exe.to_string_lossy().to_string(),
                            title: scan_title(&path, &exe),
                        });
                    }
                }
            }

            // Un bundle est une entrée, pas un dossier à explorer.
            if is_dir && !is_bundle && depth < SCAN_MAX_DEPTH {
                pending.push((path, depth + 1));
            }
        }
    }

    found.sort_by_key(|game| game.title.to_ascii_lowercase());
    Ok(found)
}

#[tauri::command]
fn add_game(app: tauri::AppHandle, exe_path: String) -> Result<Vec<Game>, String> {
    let exe = PathBuf::from(exe_path.trim());
    if !exe.is_file() {
        return Err(format!("fichier introuvable: {}", exe.display()));
    }

    let mut games = load_games(&app)?;
    let stored_path = exe.to_string_lossy().to_string();
    if games
        .iter()
        .any(|g| g.exe_path.eq_ignore_ascii_case(&stored_path))
    {
        return Ok(games);
    }

    let dir = exe.parent().unwrap_or_else(|| Path::new("."));
    let new_id = Uuid::new_v4().to_string();
    games.push(Game {
        id: new_id.clone(),
        title: derive_title(&exe, dir),
        exe_path: stored_path,
        steam_appid: find_steam_appid(dir),
        cover_url: None,
        bg_url: None,
        splash_url: None,
        splash_checked: false,
        last_played: None,
        playtime_seconds: 0,
        launch_options: String::new(),
        pinned: false,
        theme_audio_path: None,
    });

    save_games(&app, &games)?;
    // Trophées du jeu qui vient d'être ajouté, sans bloquer l'interface.
    trigger_trophy_sync(&app, new_id);
    Ok(games)
}

#[tauri::command]
fn update_launch_options(
    app: tauri::AppHandle,
    id: String,
    launch_options: String,
) -> Result<Vec<Game>, String> {
    let mut games = load_games(&app)?;
    {
        let game = games
            .iter_mut()
            .find(|g| g.id == id)
            .ok_or_else(|| format!("jeu introuvable: {id}"))?;
        game.launch_options = launch_options.trim().to_string();
    }
    save_games(&app, &games)?;
    Ok(games)
}

#[tauri::command]
fn set_game_pinned(app: tauri::AppHandle, id: String, pinned: bool) -> Result<Vec<Game>, String> {
    let mut games = load_games(&app)?;
    {
        let game = games
            .iter_mut()
            .find(|game| game.id == id)
            .ok_or_else(|| format!("jeu introuvable: {id}"))?;
        game.pinned = pinned;
    }
    save_games(&app, &games)?;
    Ok(games)
}

#[tauri::command]
fn remove_game(app: tauri::AppHandle, id: String) -> Result<Vec<Game>, String> {
    let mut games = load_games(&app)?;
    games.retain(|g| g.id != id);
    save_games(&app, &games)?;
    themes::remove_game_cache(&app, &id);
    Ok(games)
}

struct LaunchLockGuard {
    release_on_drop: bool,
}

impl LaunchLockGuard {
    fn acquire() -> Result<Self, String> {
        if GAME_LAUNCH_LOCK
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("un lancement de jeu est déjà en cours".to_string());
        }
        Ok(Self {
            release_on_drop: true,
        })
    }
}

impl Drop for LaunchLockGuard {
    fn drop(&mut self) {
        if self.release_on_drop {
            GAME_LAUNCH_LOCK.store(false, Ordering::SeqCst);
        }
    }
}

/// Données extraites d'un jeu juste avant son lancement.
#[derive(Debug)]
struct PreparedLaunch {
    exe: PathBuf,
    title: String,
    args: Vec<String>,
}

/// Prépare la bibliothèque pour un lancement : date la partie, extrait la
/// cible et les arguments, puis remonte le jeu en première position. Comme sur
/// PS4, le dernier jeu lancé passe en tête de la bibliothèque (le Store
/// permanent n'y figure pas : il apparaît juste à sa droite dans le ruban).
/// L'ordre relatif des autres jeux est conservé.
fn prepare_launch(
    games: &mut Vec<Game>,
    id: &str,
    launched_at: u64,
) -> Result<PreparedLaunch, String> {
    let index = games
        .iter()
        .position(|game| game.id == id)
        .ok_or_else(|| format!("jeu introuvable: {id}"))?;

    games[index].last_played = Some(launched_at);
    let game = &games[index];
    let prepared = PreparedLaunch {
        exe: PathBuf::from(&game.exe_path),
        title: game.title.clone(),
        args: parse_launch_options(&game.launch_options),
    };

    if index > 0 {
        let launched = games.remove(index);
        games.insert(0, launched);
    }
    Ok(prepared)
}

#[tauri::command]
fn launch_game(app: tauri::AppHandle, id: String) -> Result<Vec<Game>, String> {
    let mut launch_lock = LaunchLockGuard::acquire().map_err(|error| {
        eprintln!("[jeu] lancement de {id} refusé : {error}");
        error
    })?;

    let mut games = load_games(&app)?;
    let PreparedLaunch { exe, title, args } = prepare_launch(&mut games, &id, now_millis())?;
    save_games(&app, &games)?;

    // DS4Windows (si le lancement automatique est activé) : relancé avant le
    // jeu s'il a été fermé depuis le démarrage de PulsePS4.
    ds4windows::ensure_for_game(&app);

    // Instant exact du démarrage. Le splash reste au premier plan tant que le
    // jeu n'a pas affiché sa première image : le launcher n'est pas minimisé
    // ici, mais par le thread de surveillance une fois la fenêtre trouvée.
    let started = std::time::Instant::now();

    // Processus déjà actif (lancement manuel, ancienne session du launcher) :
    // on ne démarre jamais un second exemplaire. On ramène sa fenêtre au
    // premier plan et on adopte la session existante pour le suivi du temps.
    #[cfg(target_os = "windows")]
    if let Some(pid) = process_guard::find_pid(&exe) {
        eprintln!("[jeu] « {title} » déjà actif (PID {pid}) : second lancement bloqué");
        if !game_window::focus_pid(pid) {
            eprintln!("[jeu] fenêtre du processus {pid} introuvable pour le focus");
        }
        // Le processus tourne déjà : aucune attente de sortie à observer, la
        // session est reconnue par le dossier et le nom de l'exécutable.
        let plan = LaunchPlan::build(&exe, &[]);
        let session_app = app.clone();
        let session_id = id;
        let session = register_active_session(&session_id, started);
        set_launcher_audio_muted(&app, true);
        std::thread::spawn(move || {
            let _ = session_app.emit(
                "game-window-ready",
                GameWindowReady {
                    game_id: session_id.clone(),
                },
            );
            let exited = AtomicBool::new(true);
            let fast_failure = AtomicBool::new(false);
            let exit_code = Mutex::new(None);
            let exit_at = Mutex::new(Some(Instant::now()));
            let (elapsed, code) = monitor_game_session(
                &plan,
                0,
                &exited,
                &fast_failure,
                &exit_code,
                &exit_at,
                started,
                &session.stop_requested,
            );
            finish_game_session(
                &session_app,
                &session_id,
                elapsed,
                code,
                &session.finalized,
                false,
            );
        });
        // Le thread de session devient propriétaire du verrou et le libérera
        // dans finish_game_session.
        launch_lock.release_on_drop = false;
        return Ok(games);
    }

    if let Err(error) = run_game_session(app.clone(), exe, title, args, id, started) {
        // Échec du lancement : le launcher ne doit pas rester au premier plan.
        reveal_launcher_window(&app);
        return Err(error);
    }

    // La session (et son thread de surveillance) libérera le verrou à la
    // fermeture réelle du jeu.
    launch_lock.release_on_drop = false;
    Ok(games)
}

/// Télécharge le meilleur splash disponible et renvoie son URL cachetée.
/// L'ordre respecte la fiche Store (captures 16:9, fond brut), puis
/// SteamGridDB filtré sur les dimensions plein écran.
async fn acquire_splash_image(
    client: &reqwest::Client,
    api_key: &str,
    appid: Option<&str>,
    title: &str,
    directory: &Path,
    game_id: &str,
    stamp: u64,
) -> Option<String> {
    let file = covers_file(game_id, ArtworkKind::Splash);
    let destination = directory.join(&file);
    let mut saved = false;

    if let Some(appid) = appid {
        for candidate in steam_store_splash_candidates(client, appid).await {
            if download_splash_image(client, &candidate, &destination)
                .await
                .is_some()
            {
                saved = true;
                break;
            }
        }
    }

    if !saved && !api_key.is_empty() {
        if let Some(url) = steamgriddb_splash_url(client, api_key, appid, title).await {
            saved = download_splash_image(client, &url, &destination)
                .await
                .is_some();
        }
    }

    saved.then(|| cached_artwork_url(&file, stamp))
}

#[tauri::command]
async fn fetch_game_artwork(app: tauri::AppHandle, game_id: String) -> Result<Vec<Game>, String> {
    let games = load_games(&app)?;
    let index = games
        .iter()
        .position(|game| game.id == game_id)
        .ok_or_else(|| format!("jeu introuvable: {game_id}"))?;
    let title = games[index].title.clone();
    let had_cover = games[index].cover_url.is_some();
    let had_hero = games[index].bg_url.is_some();

    let client = reqwest::Client::builder()
        .user_agent(concat!("ps4-launcher/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("client HTTP indisponible: {e}"))?;

    let mut appid = games[index].steam_appid.clone();
    // AppID découvert pendant les requêtes : appliqué seulement à la relecture
    // finale, jamais sur la copie chargée avant le réseau.
    let mut discovered_appid: Option<String> = None;
    if appid.is_none() {
        if let Some(found) = search_steam_appid(&client, &title).await? {
            discovered_appid = Some(found.clone());
            appid = Some(found);
        }
    }

    // Clé SteamGridDB optionnelle : lue sur le profil, vide par défaut.
    let api_key = load_profile(&app)
        .map(|profile| profile.steamgriddb_api_key)
        .unwrap_or_default();
    let api_key = api_key.trim().to_string();

    let directory = covers_dir(&app)?;
    let stamp = now_millis();
    let appid_ref = appid.as_deref();

    // Jaquette carrée 1024×1024 (SteamGridDB) avec repli CDN Steam.
    let cover_file = covers_file(&game_id, ArtworkKind::Cover);
    let cover_path = directory.join(&cover_file);
    let mut cover_saved = false;
    if !api_key.is_empty() {
        if let Some(url) = steamgriddb_square_cover_url(&client, &api_key, appid_ref, &title).await
        {
            cover_saved = download_image(&client, &url, &cover_path).await.is_ok();
        }
    }
    if !cover_saved {
        if let Some(appid) = appid_ref {
            let fallback = format!("{STEAM_ARTWORK}/{appid}/library_600x900_2x.jpg");
            cover_saved = download_image(&client, &fallback, &cover_path)
                .await
                .is_ok();
        }
    }
    let mut cover_url_update: Option<String> = None;
    if cover_saved {
        cover_url_update = Some(cached_artwork_url(&cover_file, stamp));
    } else if !had_cover {
        if let Some(appid) = appid_ref {
            cover_url_update = Some(format!("{STEAM_ARTWORK}/{appid}/library_600x900_2x.jpg"));
        }
    }

    // Repli local : icône native du .exe quand Steam et SteamGridDB n'ont fourni
    // aucune jaquette (jeu indé inconnu, API absente ou mode hors-ligne).
    #[cfg(target_os = "windows")]
    {
        let cached_cover = games[index].cover_url.as_deref().is_some_and(|url| {
            url.starts_with(COVERS_SCHEME) || url.starts_with(&format!("http://{COVERS_SCHEME}."))
        });
        if !cover_saved && !cached_cover {
            if let (Ok(file), Ok(directory)) = (icon_file(&game_id), icons_dir(&app)) {
                if write_exe_icon(Path::new(&games[index].exe_path), &directory.join(&file)).is_ok()
                {
                    cover_url_update = Some(cached_icon_url(&file, stamp));
                }
            }
        }
    }

    // Fond héro : SteamGridDB par appid Steam, puis CDN Steam.
    let hero_file = covers_file(&game_id, ArtworkKind::Hero);
    let hero_path = directory.join(&hero_file);
    let mut hero_saved = false;
    let mut hero_url_update: Option<String> = None;
    if let Some(appid) = appid_ref {
        if !api_key.is_empty() {
            if let Some(url) = steamgriddb_hero_url(&client, &api_key, appid).await {
                hero_saved = download_image(&client, &url, &hero_path).await.is_ok();
            }
        }
        if !hero_saved {
            for candidate in steam_candidates(appid, ArtworkKind::Hero) {
                if download_image(&client, &candidate, &hero_path)
                    .await
                    .is_ok()
                {
                    hero_saved = true;
                    break;
                }
            }
        }
        if hero_saved {
            hero_url_update = Some(cached_artwork_url(&hero_file, stamp));
        } else if !had_hero {
            hero_url_update = Some(format!("{STEAM_ARTWORK}/{appid}/library_hero_2x.jpg"));
        }
    }

    // Splash plein écran dédié : 16:9 / 3:2 uniquement. Le cache ultra-large
    // existant (ancien héros) est détecté par ses dimensions réelles puis
    // remplacé ; un bon splash déjà en cache n'est pas retéléchargé.
    let splash_file = covers_file(&game_id, ArtworkKind::Splash);
    let splash_path = directory.join(&splash_file);
    let cached_splash_valid = splash_file_is_valid(&splash_path);
    let mut splash_url_update: Option<String> = None;
    let mut splash_attempted = false;
    if !cached_splash_valid {
        splash_attempted = true;
        splash_url_update = acquire_splash_image(
            &client,
            &api_key,
            appid_ref,
            &title,
            &directory,
            &game_id,
            stamp,
        )
        .await;
    } else if games[index].splash_url.is_none() {
        splash_url_update = Some(cached_artwork_url(&splash_file, stamp));
    }

    // Relecture juste avant d'écrire : une session terminée pendant les appels
    // réseau a pu créditer du temps de jeu ou changer l'ordre récent. Seuls les
    // champs d'artwork de ce jeu sont modifiés sur la version fraîche.
    let mut games = load_games(&app)?;
    let game = games
        .iter_mut()
        .find(|game| game.id == game_id)
        .ok_or_else(|| format!("jeu introuvable: {game_id}"))?;
    if let Some(found) = discovered_appid {
        if game.steam_appid.is_none() {
            game.steam_appid = Some(found);
        }
    }
    if let Some(url) = cover_url_update {
        game.cover_url = Some(url);
    }
    if let Some(url) = hero_url_update {
        game.bg_url = Some(url);
    }
    if let Some(url) = splash_url_update {
        game.splash_url = Some(url);
    }
    if splash_attempted {
        game.splash_checked = true;
    }
    save_games(&app, &games)?;
    // Actualisation des métadonnées : les trophées suivent le nouvel AppID.
    trigger_trophy_sync(&app, game_id.clone());
    Ok(games)
}

#[tauri::command]
async fn ensure_game_splash(app: tauri::AppHandle, game_id: String) -> Result<Vec<Game>, String> {
    let games = load_games(&app)?;
    let game = games
        .iter()
        .find(|game| game.id == game_id)
        .ok_or_else(|| format!("jeu introuvable: {game_id}"))?;
    let title = game.title.clone();
    let steam_appid = game.steam_appid.clone();
    let splash_url = game.splash_url.clone();
    let splash_checked = game.splash_checked;

    let directory = covers_dir(&app)?;
    let splash_file = covers_file(&game_id, ArtworkKind::Splash);
    let splash_path = directory.join(&splash_file);
    let cached_valid = splash_file_is_valid(&splash_path);

    if cached_valid {
        if splash_url.is_some() {
            return Ok(games);
        }
        let mut games = load_games(&app)?;
        if let Some(game) = games.iter_mut().find(|game| game.id == game_id) {
            game.splash_url = Some(cached_artwork_url(&splash_file, now_millis()));
        }
        save_games(&app, &games)?;
        return Ok(games);
    }

    // Une tentative déjà faite sans résultat n'est pas répétée à chaque
    // lancement ; l'actualisation explicite des jaquettes reste prioritaire.
    if splash_checked && splash_url.is_none() {
        return Ok(games);
    }

    let client = reqwest::Client::builder()
        .user_agent(concat!("ps4-launcher/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("client HTTP indisponible: {e}"))?;

    let mut appid = steam_appid;
    let mut discovered_appid: Option<String> = None;
    if appid.is_none() {
        if let Some(found) = search_steam_appid(&client, &title).await? {
            discovered_appid = Some(found.clone());
            appid = Some(found);
        }
    }
    let api_key = load_profile(&app)
        .map(|profile| profile.steamgriddb_api_key)
        .unwrap_or_default();
    let api_key = api_key.trim().to_string();

    let splash_update = acquire_splash_image(
        &client,
        &api_key,
        appid.as_deref(),
        &title,
        &directory,
        &game_id,
        now_millis(),
    )
    .await;

    let mut games = load_games(&app)?;
    let game = games
        .iter_mut()
        .find(|game| game.id == game_id)
        .ok_or_else(|| format!("jeu introuvable: {game_id}"))?;
    if let Some(found) = discovered_appid {
        if game.steam_appid.is_none() {
            game.steam_appid = Some(found);
        }
    }
    if let Some(url) = splash_update {
        game.splash_url = Some(url);
    }
    game.splash_checked = true;
    save_games(&app, &games)?;
    Ok(games)
}

#[tauri::command]
fn get_profile(app: tauri::AppHandle) -> Result<UserProfile, String> {
    load_profile(&app)
}

#[tauri::command]
fn update_profile(
    app: tauri::AppHandle,
    username: String,
    bio: String,
    steamgriddb_api_key: Option<String>,
    steam_id: Option<String>,
    steam_api_key: Option<String>,
) -> Result<UserProfile, String> {
    let username = username.trim();
    if username.is_empty() {
        return Err("le pseudo ne peut pas être vide".to_string());
    }
    let mut profile = load_profile(&app)?;
    profile.username = username.chars().take(40).collect();
    profile.bio = bio.trim().chars().take(80).collect();
    if let Some(key) = steamgriddb_api_key {
        profile.steamgriddb_api_key = key.trim().chars().take(64).collect();
    }
    if let Some(id) = steam_id {
        let id = id.trim().to_string();
        if !id.is_empty() && (id.len() != 17 || !id.chars().all(|c| c.is_ascii_digit())) {
            return Err("SteamID64 invalide : 17 chiffres attendus.".to_string());
        }
        profile.steam_id = id;
    }
    if let Some(key) = steam_api_key {
        profile.steam_api_key = key.trim().chars().take(64).collect();
    }
    save_profile(&app, &profile)?;
    Ok(profile)
}

/// Garde-fou : taille maximale de l'image source de l'avatar.
const MAX_AVATAR_BYTES: u64 = 8 * 1024 * 1024;

/// Un seul fichier d'avatar est conservé dans `app_data_dir`.
const AVATAR_EXTENSIONS: [&str; 3] = ["png", "jpg", "webp"];

#[tauri::command]
fn update_avatar(app: tauri::AppHandle, file_path: String) -> Result<UserProfile, String> {
    let path = PathBuf::from(&file_path);
    let size = fs::metadata(&path)
        .map_err(|e| format!("lecture de {} impossible: {e}", path.display()))?
        .len();
    if size > MAX_AVATAR_BYTES {
        return Err("image trop lourde (8 Mo maximum)".to_string());
    }
    let bytes =
        fs::read(&path).map_err(|e| format!("lecture de {} impossible: {e}", path.display()))?;

    // Le format réel vient des octets, pas du nom du fichier choisi.
    let extension = match image_mime(&bytes) {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        _ => return Err("format non pris en charge (png, jpg, jpeg, webp)".to_string()),
    };

    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir indisponible: {e}"))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("création de {} impossible: {e}", dir.display()))?;
    let target = dir.join(format!("avatar.{extension}"));
    fs::write(&target, &bytes)
        .map_err(|e| format!("écriture de {} impossible: {e}", target.display()))?;

    // L'ancien avatar d'une autre extension ne doit pas rester sur le disque.
    for stale_extension in AVATAR_EXTENSIONS {
        if stale_extension == extension {
            continue;
        }
        let stale = dir.join(format!("avatar.{stale_extension}"));
        if stale.is_file() {
            let _ = fs::remove_file(&stale);
        }
    }

    let mut profile = load_profile(&app)?;
    // Le champ garde son nom historique : Base64 pour les anciens profils,
    // chemin du fichier local pour les nouveaux (le frontend gère les deux).
    profile.avatar_data_url = Some(target.to_string_lossy().to_string());
    save_profile(&app, &profile)?;
    Ok(profile)
}

/* ────────────── Batterie de la manette ────────────── */

/// Niveau de batterie de la première manette connectée (0..100).
#[tauri::command]
fn get_controller_battery() -> Option<u8> {
    controller_battery()
}

/// Hors Windows, aucune API système fiable : le front masque l'indicateur.
#[cfg(not(target_os = "windows"))]
fn controller_battery() -> Option<u8> {
    None
}

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Default)]
#[allow(dead_code)]
struct XInputGamepad {
    buttons: u16,
    left_trigger: u8,
    right_trigger: u8,
    left_thumb_x: i16,
    left_thumb_y: i16,
    right_thumb_x: i16,
    right_thumb_y: i16,
}

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Default)]
#[allow(dead_code)]
struct XInputState {
    packet_number: u32,
    gamepad: XInputGamepad,
}

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Default)]
struct XInputBatteryInformation {
    battery_type: u8,
    battery_level: u8,
}

#[cfg(target_os = "windows")]
type XInputGetStateFn = unsafe extern "system" fn(user_index: u32, state: *mut XInputState) -> u32;
#[cfg(target_os = "windows")]
type XInputGetBatteryInformationFn = unsafe extern "system" fn(
    user_index: u32,
    device_type: u8,
    battery: *mut XInputBatteryInformation,
) -> u32;

/// `xinput1_4.lib` n'est pas fourni par tous les SDK Windows : les fonctions
/// sont résolues dans la DLL à l'exécution, sans dépendance à l'édition de liens.
#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
unsafe extern "system" {
    fn LoadLibraryA(name: *const u8) -> *mut std::ffi::c_void;
    fn GetProcAddress(module: *mut std::ffi::c_void, name: *const u8) -> *mut std::ffi::c_void;
}

#[cfg(target_os = "windows")]
fn load_xinput() -> Option<(XInputGetStateFn, XInputGetBatteryInformationFn)> {
    for dll in [
        b"xinput1_4.dll\0".as_slice(),
        b"xinput9_1_0.dll\0".as_slice(),
    ] {
        let module = unsafe { LoadLibraryA(dll.as_ptr()) };
        if module.is_null() {
            continue;
        }
        let get_state = unsafe { GetProcAddress(module, b"XInputGetState\0".as_ptr()) };
        let get_battery =
            unsafe { GetProcAddress(module, b"XInputGetBatteryInformation\0".as_ptr()) };
        if get_state.is_null() || get_battery.is_null() {
            continue;
        }
        // SAFETY: signatures documentées par XInput ; la DLL reste chargée.
        return Some(unsafe {
            (
                std::mem::transmute::<*mut std::ffi::c_void, XInputGetStateFn>(get_state),
                std::mem::transmute::<*mut std::ffi::c_void, XInputGetBatteryInformationFn>(
                    get_battery,
                ),
            )
        });
    }
    None
}

#[cfg(target_os = "windows")]
fn xinput_api() -> Option<(XInputGetStateFn, XInputGetBatteryInformationFn)> {
    static API: std::sync::OnceLock<Option<(XInputGetStateFn, XInputGetBatteryInformationFn)>> =
        std::sync::OnceLock::new();
    *API.get_or_init(load_xinput)
}

/// XInput expose la charge des manettes sans fil (Bluetooth inclus) et signale
/// les manettes filaires. Fonctions chargées dynamiquement depuis la DLL.
#[cfg(target_os = "windows")]
fn controller_battery() -> Option<u8> {
    const ERROR_SUCCESS: u32 = 0;
    const BATTERY_DEVTYPE_GAMEPAD: u8 = 0;
    const BATTERY_TYPE_DISCONNECTED: u8 = 0;
    const BATTERY_TYPE_WIRED: u8 = 1;

    // DualShock 4 lue en HID natif : sa batterie n'est pas visible par XInput.
    if let Some(level) = ds4::battery_level() {
        return Some(level);
    }

    let (xinput_get_state, xinput_get_battery) = xinput_api()?;

    for index in 0..4u32 {
        let mut state = XInputState::default();
        let connected = unsafe { xinput_get_state(index, &mut state) } == ERROR_SUCCESS;
        if !connected {
            continue;
        }

        let mut battery = XInputBatteryInformation::default();
        let known = unsafe { xinput_get_battery(index, BATTERY_DEVTYPE_GAMEPAD, &mut battery) }
            == ERROR_SUCCESS;
        if !known {
            // Manette connectée mais charge inconnue : on l'affiche pleine
            // plutôt que de faire disparaître l'indicateur.
            return Some(100);
        }

        if battery.battery_type == BATTERY_TYPE_DISCONNECTED {
            continue;
        }
        if battery.battery_type == BATTERY_TYPE_WIRED {
            return Some(100);
        }

        let level = (battery.battery_level as u16 * 100 + 127) / 255;
        return Some(level.min(100) as u8);
    }

    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Une seule instance : un second lancement réveille la fenêtre
        // existante au lieu d'ouvrir un launcher concurrent sur les mêmes
        // fichiers de données.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            reveal_launcher_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .register_uri_scheme_protocol(COVERS_SCHEME, |ctx, request| {
            let not_found = |status: u16| {
                tauri::http::Response::builder()
                    .status(status)
                    .header("Access-Control-Allow-Origin", "*")
                    .body(Vec::new())
                    .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
            };

            let file = request.uri().path().trim_start_matches('/').to_string();
            if file.is_empty() || file.contains('/') || file.contains('\\') || file.contains("..") {
                return not_found(400);
            }
            // `?kind=icon` sert les icônes de repli, le reste les jaquettes.
            let icon_request = request
                .uri()
                .query()
                .is_some_and(|query| query.split('&').any(|pair| pair == "kind=icon"));
            let folder = if icon_request { ICONS_DIR } else { COVERS_DIR };
            let Ok(directory) = ctx.app_handle().path().app_data_dir() else {
                return not_found(500);
            };
            let Ok(bytes) = fs::read(directory.join(folder).join(&file)) else {
                return not_found(404);
            };
            tauri::http::Response::builder()
                .status(200)
                .header("Content-Type", image_mime(&bytes))
                .header("Cache-Control", "public, max-age=31536000, immutable")
                .header("Access-Control-Allow-Origin", "*")
                .body(bytes)
                .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
        })
        .on_window_event(|_window, event| {
            // Fermeture de la fenêtre (croix, Alt+F4, fin de l'application) :
            // arrête le DS4Windows lancé par PulsePS4 s'il n'est plus utile.
            if let tauri::WindowEvent::Destroyed = event {
                ds4windows::shutdown_if_owned();
            }
        })
        .setup(|app| {
            // Plein écran natif imposé dès l'ouverture, quel que soit l'OS.
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_fullscreen(true);
                // Icône appliquée à chaud : gabarit squircle macOS sur tous les OS.
                let icon_bytes = include_bytes!("../icons/app-icon-macos.png");
                match tauri::image::Image::from_bytes(icon_bytes) {
                    Ok(icon) => {
                        if let Err(error) = window.set_icon(icon) {
                            eprintln!("[icône] application impossible: {error}");
                        }
                    }
                    Err(error) => eprintln!("[icône] décodage impossible: {error}"),
                }
            }
            // Purge des anciens thèmes / icônes sans bloquer le démarrage.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                if let Err(error) = themes::cleanup_orphan_cache(handle) {
                    eprintln!("[cache] nettoyage des orphelins impossible: {error}");
                }
            });
            // Une passe de trophées, différée et silencieuse.
            sync_trophies_on_startup(app.handle().clone());
            // DS4Windows : lancé avec PulsePS4 si le réglage est activé.
            ds4windows::autostart(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_games,
            quit_app,
            themes::fetch_game_theme_auto,
            themes::set_game_theme_audio,
            themes::read_theme_audio,
            themes::clear_game_theme,
            themes::revalidate_game_themes,
            themes::cancel_theme_fetch,
            themes::resume_theme_fetch,
            add_game,
            scan_games_directory,
            detect::detect_installed_pc_games,
            remove_game,
            update_launch_options,
            set_game_pinned,
            launch_game,
            themes::cleanup_orphan_cache,
            fetch_game_artwork,
            ensure_game_splash,
            get_profile,
            update_profile,
            update_avatar,
            get_controller_battery,
            ds4::native_gamepad_supported,
            ds4::native_gamepad_set_active,
            ds4::ds4_diagnostic,
            ds4::ds4_diagnostic_save,
            ds4::hidhide_allow_self,
            ds4windows::ds4windows_status,
            ds4windows::ds4windows_set_enabled,
            ds4windows::ds4windows_set_path,
            ds4windows::ds4windows_open,
            ds4windows::ds4windows_shutdown,
            trophies::get_game_trophies,
            sync_game_trophies
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
