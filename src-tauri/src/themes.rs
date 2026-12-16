use super::*;

/* ────────────── Musiques de thème automatiques (yt-dlp) ────────────── */

pub(crate) const THEMES_DIR: &str = "themes";
pub(crate) const YTDLP_DIR: &str = "bin";
pub(crate) const THEME_EXTENSIONS: [&str; 6] = ["m4a", "webm", "mp3", "opus", "ogg", "aac"];

pub(crate) fn themes_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir indisponible: {e}"))?
        .join(THEMES_DIR);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("création de {} impossible: {e}", dir.display()))?;
    Ok(dir)
}

/// Lit un fichier de thème et le renvoie en base64 : repli du front quand
/// `fetch` sur `asset://` est refusé par la WebView (WKWebView sur macOS).
#[tauri::command]
pub fn read_theme_audio(app: tauri::AppHandle, theme_path: String) -> Result<String, String> {
    let themes = themes_dir(&app)?;
    let root = themes
        .canonicalize()
        .map_err(|e| format!("dossier des thèmes introuvable: {e}"))?;
    let path = PathBuf::from(&theme_path)
        .canonicalize()
        .map_err(|e| format!("thème introuvable: {e}"))?;
    if !path.starts_with(&root) {
        return Err("chemin de thème hors du dossier autorisé".to_string());
    }
    let bytes = fs::read(&path).map_err(|e| format!("lecture du thème impossible: {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

pub(crate) fn existing_theme(themes: &Path, game_id: &str) -> Option<PathBuf> {
    THEME_EXTENSIONS
        .iter()
        .map(|ext| themes.join(format!("{game_id}.{ext}")))
        .find(|path| path.is_file())
}

/* ── Correspondance stricte des bandes-son ── */

/// Incrémenté à chaque durcissement des règles : un cache dont la provenance
/// n'a pas été validée par cette version est purgé, jamais rejoué.
pub(crate) const THEME_VALIDATION_VERSION: u32 = 2;
pub(crate) const THEME_MIN_DURATION: f64 = 30.0;
pub(crate) const THEME_MAX_DURATION: f64 = 600.0;
pub(crate) const THEME_MIN_CONFIDENCE: u32 = 75;
pub(crate) const THEME_SEARCH_RESULTS: usize = 10;
pub(crate) const THEME_MIN_FILE_BYTES: u64 = 64 * 1024;

/// Pause demandée par le front (jeu en cours, fenêtre masquée, lancement).
pub(crate) static THEME_FETCH_ENABLED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(true);
pub(crate) static THEME_TEMP_COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[tauri::command]
pub fn cancel_theme_fetch() {
    THEME_FETCH_ENABLED.store(false, std::sync::atomic::Ordering::SeqCst);
}

#[tauri::command]
pub fn resume_theme_fetch() {
    THEME_FETCH_ENABLED.store(true, std::sync::atomic::Ordering::SeqCst);
}

pub(crate) fn theme_fetch_cancelled() -> bool {
    !THEME_FETCH_ENABLED.load(std::sync::atomic::Ordering::SeqCst)
}

/// Provenance du fichier audio : sans elle, impossible de re-vérifier qu'une
/// musique mise en cache correspond encore réellement au jeu.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct ThemeMetadata {
    pub(crate) version: u32,
    pub(crate) game_title: String,
    pub(crate) match_title: String,
    pub(crate) channel: String,
    pub(crate) video_id: String,
    pub(crate) source_url: String,
    pub(crate) duration: Option<f64>,
}

#[derive(Debug, Clone)]
pub(crate) struct ThemeCandidate {
    pub(crate) video_id: String,
    pub(crate) title: String,
    pub(crate) channel: String,
    pub(crate) duration: Option<f64>,
    pub(crate) source_url: String,
    pub(crate) score: u32,
}

pub(crate) fn theme_metadata_path(themes: &Path, game_id: &str) -> PathBuf {
    themes.join(format!("{game_id}.json"))
}

pub(crate) fn read_theme_metadata(themes: &Path, game_id: &str) -> Option<ThemeMetadata> {
    let bytes = fs::read(theme_metadata_path(themes, game_id)).ok()?;
    serde_json::from_slice(&bytes).ok()
}

pub(crate) fn write_theme_metadata(
    themes: &Path,
    game_id: &str,
    metadata: &ThemeMetadata,
) -> Result<(), String> {
    let path = theme_metadata_path(themes, game_id);
    let temp = themes.join(format!("{game_id}.json.tmp"));
    let bytes = serde_json::to_vec_pretty(metadata)
        .map_err(|error| format!("métadonnées du thème illisibles: {error}"))?;
    fs::write(&temp, bytes)
        .map_err(|error| format!("écriture de {} impossible: {error}", temp.display()))?;
    // Windows refuse le renommage par-dessus un fichier existant.
    if path.exists() {
        let _ = fs::remove_file(&path);
    }
    fs::rename(&temp, &path).map_err(|error| {
        let _ = fs::remove_file(&temp);
        format!("installation de {} impossible: {error}", path.display())
    })
}

/// Supprime le fichier audio, ses parties interrompues et le sidecar JSON.
pub(crate) fn remove_theme_artifacts(themes: &Path, game_id: &str) {
    let prefix = format!("{game_id}.");
    let Ok(entries) = fs::read_dir(themes) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if name == game_id || name.starts_with(&prefix) {
            if let Err(error) = fs::remove_file(&path) {
                eprintln!(
                    "[thème] suppression de {} impossible: {error}",
                    path.display()
                );
            }
        }
    }
}

pub(crate) fn cached_theme_is_valid(themes: &Path, game_id: &str, game_title: &str) -> bool {
    let Some(audio) = existing_theme(themes, game_id) else {
        return false;
    };
    let size = fs::metadata(&audio).map(|meta| meta.len()).unwrap_or(0);
    if size < THEME_MIN_FILE_BYTES {
        return false;
    }
    let Some(metadata) = read_theme_metadata(themes, game_id) else {
        return false;
    };
    metadata.version == THEME_VALIDATION_VERSION
        && validate_theme_candidate(
            game_title,
            &metadata.match_title,
            &metadata.channel,
            metadata.duration,
        )
        .is_some()
}

/// Minuscules, accents repliés, ponctuation retirée. Le contenu entre
/// parenthèses est conservé : « DOOM (2016) » ne doit pas devenir « DOOM ».
pub(crate) fn normalize_theme_text(raw: &str) -> String {
    let mut output = String::with_capacity(raw.len());
    let mut pending_space = false;
    for character in raw.chars() {
        // Les apostrophes sont supprimées sans espace : « Assassin's » et
        // « Assassins » doivent produire la même clé de comparaison.
        if matches!(character, '\'' | '\u{2019}' | '\u{02BC}' | '`') {
            continue;
        }
        let folded = fold_latin(character.to_lowercase().next().unwrap_or(character));
        if folded.is_alphanumeric() {
            if pending_space && !output.is_empty() {
                output.push(' ');
            }
            output.push(folded);
            pending_space = false;
        } else {
            pending_space = true;
        }
    }
    output
}

/// Repli ASCII des accents latins courants : « Ragnarök » et « Ragnarok »
/// doivent produire le même titre comparable.
pub(crate) fn fold_latin(character: char) -> char {
    match character {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' => 'a',
        'ç' | 'ć' | 'č' => 'c',
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ė' | 'ę' => 'e',
        'ì' | 'í' | 'î' | 'ï' | 'ī' | 'į' => 'i',
        'ñ' | 'ń' => 'n',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' | 'ő' => 'o',
        'ù' | 'ú' | 'û' | 'ü' | 'ū' | 'ů' | 'ű' | 'ų' => 'u',
        'ý' | 'ÿ' => 'y',
        'ß' => 's',
        'æ' => 'a',
        'œ' => 'o',
        _ => character,
    }
}

pub(crate) fn squash_spaces(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Éditions commerciales retirées du titre du jeu : « GOTY », « Definitive
/// Edition », etc. ne doivent pas empêcher de reconnaître la bande-son.
pub(crate) const THEME_EDITION_SUFFIXES: [&str; 14] = [
    "game of the year edition",
    "game of the year",
    "goty edition",
    "goty",
    "definitive edition",
    "complete edition",
    "deluxe edition",
    "ultimate edition",
    "enhanced edition",
    "special edition",
    "collector s edition",
    "gold edition",
    "anniversary edition",
    "legendary edition",
];

pub(crate) fn strip_editions(normalized: &str) -> String {
    let mut text = format!(" {normalized} ");
    loop {
        let mut changed = false;
        for suffix in THEME_EDITION_SUFFIXES {
            let needle = format!(" {suffix} ");
            if text.contains(&needle) {
                text = text.replace(&needle, " ");
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    squash_spaces(&text)
}

/// Résultats sans rapport avec une bande-son officielle.
pub(crate) const BLOCKED_TERMS: [&str; 20] = [
    "cover",
    "remix",
    "nightcore",
    "8 bit",
    "8bit",
    "piano",
    "gameplay",
    "review",
    "trailer",
    "reaction",
    "karaoke",
    "parody",
    "fan made",
    "fanmade",
    "mashup",
    "medley",
    "slowed",
    "reverb",
    "bass boosted",
    "type beat",
];

pub(crate) fn has_blocked_term(normalized: &str) -> bool {
    if normalized.is_empty() {
        return false;
    }
    let padded = format!(" {normalized} ");
    BLOCKED_TERMS
        .iter()
        .any(|term| padded.contains(&format!(" {term} ")))
}

/// Marqueurs acceptés, du plus spécifique au plus générique. « theme » seul
/// n'est volontairement pas accepté : trop souvent utilisé par des reprises.
pub(crate) const OFFICIAL_MARKERS: [&[&str]; 9] = [
    &["original", "soundtrack"],
    &["official", "soundtrack"],
    &["original", "game", "soundtrack"],
    &["soundtrack"],
    &["ost"],
    &["main", "menu", "theme"],
    &["main", "theme"],
    &["theme", "music"],
    &["title", "theme"],
];

pub(crate) const SUBJECT_FILLERS: [&str; 15] = [
    "official",
    "video",
    "audio",
    "ps4",
    "ps5",
    "playstation",
    "pc",
    "steam",
    "hd",
    "4k",
    "hq",
    "full",
    "album",
    "version",
    "edition",
];

pub(crate) fn find_official_marker(tokens: &[String]) -> Option<(usize, &'static [&'static str])> {
    let mut best: Option<(usize, usize, &'static [&'static str])> = None;
    for index in 0..tokens.len() {
        for marker in OFFICIAL_MARKERS.iter().copied() {
            if index + marker.len() > tokens.len() {
                continue;
            }
            let matches = marker
                .iter()
                .zip(&tokens[index..])
                .all(|(needle, token)| token.as_str() == *needle);
            if !matches {
                continue;
            }
            let better = match best {
                None => true,
                Some((best_index, best_len, _)) => {
                    index < best_index || (index == best_index && marker.len() > best_len)
                }
            };
            if better {
                best = Some((index, marker.len(), marker));
            }
        }
    }
    best.map(|(index, _, marker)| (index, marker))
}

/// Seuil élevé obligatoire : titre exact (éditions retirées), marqueur officiel,
/// aucun mot-clé parasite, durée plausible. Le score départage les sources.
pub(crate) fn validate_theme_candidate(
    game_title: &str,
    candidate_title: &str,
    channel: &str,
    duration: Option<f64>,
) -> Option<u32> {
    let game_base = strip_editions(&normalize_theme_text(game_title));
    if game_base.is_empty() {
        return None;
    }

    let title = normalize_theme_text(candidate_title);
    let channel_normalized = normalize_theme_text(channel);
    if title.is_empty() || has_blocked_term(&title) || has_blocked_term(&channel_normalized) {
        return None;
    }

    let duration = duration?;
    if !(THEME_MIN_DURATION..=THEME_MAX_DURATION).contains(&duration) {
        return None;
    }

    let tokens: Vec<String> = title.split_whitespace().map(str::to_string).collect();
    let (marker_index, marker) = find_official_marker(&tokens)?;
    let subject = tokens[..marker_index]
        .iter()
        .map(String::as_str)
        .filter(|token| !SUBJECT_FILLERS.contains(token))
        .collect::<Vec<_>>()
        .join(" ");

    // Correspondance stricte : ni titre partiel, ni suffixe supplémentaire
    // (DOOM ne doit pas accepter DOOM Eternal, et inversement).
    if subject.is_empty() || subject != game_base {
        return None;
    }

    let mut score = 60;
    if marker
        .iter()
        .any(|token| *token == "soundtrack" || *token == "ost")
    {
        score += 10;
    }
    if title.split_whitespace().any(|token| token == "official") {
        score += 5;
    }
    if channel_normalized.split_whitespace().any(|token| {
        matches!(
            token,
            "soundtrack" | "ost" | "official" | "records" | "topic" | "music"
        )
    }) {
        score += 15;
    }
    if (60.0..=420.0).contains(&duration) {
        score += 5;
    }

    Some(score)
}

pub(crate) fn pick_best_theme(
    game_title: &str,
    candidates: &[ThemeCandidate],
) -> Result<ThemeCandidate, &'static str> {
    let mut scored: Vec<ThemeCandidate> = candidates
        .iter()
        .filter_map(|candidate| {
            validate_theme_candidate(
                game_title,
                &candidate.title,
                &candidate.channel,
                candidate.duration,
            )
            .map(|score| ThemeCandidate {
                score,
                ..candidate.clone()
            })
        })
        .collect();

    scored.sort_by(|left, right| {
        right
            .score
            .cmp(&left.score)
            .then_with(|| left.video_id.cmp(&right.video_id))
    });

    let best = scored
        .first()
        .ok_or("aucun résultat ne correspond exactement au titre du jeu")?;
    if best.score < THEME_MIN_CONFIDENCE {
        return Err("score de confiance insuffisant");
    }
    if scored
        .get(1)
        .is_some_and(|second| best.score.saturating_sub(second.score) < 10)
    {
        return Err("correspondance ambiguë entre plusieurs résultats");
    }
    Ok(best.clone())
}

/// Version figée de `yt-dlp` : le binaire vient toujours de ce tag exact, jamais
/// de `latest`. Chaque empreinte SHA-256 est celle du fichier `SHA2-256SUMS`
/// publié avec la release (release GitHub marquée « immutable »).
///
/// Mise à jour, en quatre étapes :
/// 1. Choisir un tag sur https://github.com/yt-dlp/yt-dlp/releases et remplacer
///    `YT_DLP_VERSION` ci-dessous.
/// 2. Télécharger le fichier `SHA2-256SUMS` de ce tag : il donne les empreintes.
/// 3. Remplacer les trois URL `YT_DLP_DOWNLOAD_URL` (Windows, macOS, autres) et
///    les trois `YT_DLP_SHA256` correspondantes, juste en dessous.
/// 4. Lancer `cargo test` : `pinned_yt_dlp_constants_are_consistent` vérifie
///    que le tag, les URL et les empreintes restent cohérents.
pub(crate) const YT_DLP_VERSION: &str = "2026.12.12";

/// Début du message renvoyé au front quand le binaire figé n'arrive plus à lire
/// YouTube. L'interface le reconnaît et affiche une notification système : sans
/// cette remontée, les musiques de thème disparaîtraient sans explication.
/// La chaîne est reprise mot pour mot dans `src/components/Ps4Home.tsx`.
pub(crate) const YT_DLP_OUTDATED_PREFIX: &str =
    "yt-dlp obsolète, YouTube a changé ses pages : mettez PulsePS4 à jour";

#[cfg(target_os = "windows")]
pub(crate) const YT_DLP_DOWNLOAD_URL: &str =
    "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe";
#[cfg(target_os = "windows")]
pub(crate) const YT_DLP_SHA256: &str =
    "4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6";

#[cfg(target_os = "macos")]
pub(crate) const YT_DLP_DOWNLOAD_URL: &str =
    "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp_macos";
#[cfg(target_os = "macos")]
pub(crate) const YT_DLP_SHA256: &str =
    "1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619";

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub(crate) const YT_DLP_DOWNLOAD_URL: &str =
    "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp";
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub(crate) const YT_DLP_SHA256: &str =
    "64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf";

/// Empreinte SHA-256 d'un bloc d'octets, en hexadécimal minuscule.
pub(crate) fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    const HEX: [u8; 16] = *b"0123456789abcdef";
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        out.push(char::from(HEX[usize::from(byte >> 4)]));
        out.push(char::from(HEX[usize::from(byte & 0x0f)]));
    }
    out
}

/// Vrai quand le binaire téléchargé correspond exactement à l'empreinte publiée.
pub(crate) fn yt_dlp_digest_matches(bytes: &[u8], expected: &str) -> bool {
    sha256_hex(bytes).eq_ignore_ascii_case(expected.trim())
}

/// Vrai quand l'échec vient d'un changement côté YouTube : extraction de l'URL
/// de flux, confirmation d'âge, réponse HTTP refusée. Ce sont les symptômes
/// d'un binaire figé devenu trop vieux, pas d'une panne réseau passagère.
pub(crate) fn yt_dlp_failure_is_outdated(stderr: &str) -> bool {
    const MARKERS: [&str; 5] = [
        "unable to extract",
        "nsig extraction failed",
        "sign in to confirm",
        "precondition check failed",
        "requested format is not available",
    ];
    let lower = stderr.to_ascii_lowercase();
    MARKERS.iter().any(|marker| lower.contains(marker))
        || lower.contains("http error 400")
        || lower.contains("http error 403")
}

/// Message d'erreur prêt pour l'interface : un échec d'extraction est annoncé
/// comme une mise à jour à faire, avec la sortie brute conservée en détail.
pub(crate) fn theme_command_error(
    prefix: &str,
    status: std::process::ExitStatus,
    stderr: &str,
) -> String {
    let detail = stderr.trim().chars().take(400).collect::<String>();
    let base = if detail.is_empty() {
        format!("{prefix} ({status})")
    } else {
        format!("{prefix} ({status}) : {detail}")
    };
    if yt_dlp_failure_is_outdated(&base) {
        format!("{YT_DLP_OUTDATED_PREFIX} — {base}")
    } else {
        base
    }
}

/// Vrai quand le binaire local correspond à l'empreinte figée. Un fichier
/// illisible, tronqué ou d'une autre version est ignoré : `ensure_yt_dlp`
/// installe alors le binaire du tag épinglé à la place.
pub(crate) fn local_yt_dlp_is_valid(path: &Path) -> bool {
    const MAX_CHECKED_BYTES: u64 = 128 * 1024 * 1024;
    match fs::metadata(path) {
        Ok(meta) if meta.is_file() && meta.len() <= MAX_CHECKED_BYTES => {}
        _ => return false,
    }
    match fs::read(path) {
        Ok(bytes) => yt_dlp_digest_matches(&bytes, YT_DLP_SHA256),
        Err(_) => false,
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn yt_dlp_name() -> &'static str {
    "yt-dlp.exe"
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn yt_dlp_name() -> &'static str {
    "yt-dlp"
}

/// `yt-dlp` local (téléchargé par le launcher) ou présent dans le PATH.
pub(crate) fn find_yt_dlp(app: &tauri::AppHandle) -> Option<PathBuf> {
    if let Ok(local) = app.path().app_data_dir() {
        let candidate = local.join(YTDLP_DIR).join(yt_dlp_name());
        // Le binaire du cache n'est réutilisé que s'il correspond à l'empreinte
        // du tag épinglé : un reste d'ancienne version est remplacé.
        if candidate.is_file() && local_yt_dlp_is_valid(&candidate) {
            return Some(candidate);
        }
    }

    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join(yt_dlp_name()))
        .find(|candidate| candidate.is_file())
}

/// Installe `yt-dlp` dans `app_data_dir()/bin/` s'il n'est disponible nulle part.
pub(crate) async fn ensure_yt_dlp(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Some(found) = find_yt_dlp(app) {
        return Ok(found);
    }

    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir indisponible: {e}"))?
        .join(YTDLP_DIR);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("création de {} impossible: {e}", dir.display()))?;
    let target = dir.join(yt_dlp_name());

    // URL du tag figé : aucune résolution `latest` au moment de l'installation.
    let url = YT_DLP_DOWNLOAD_URL;

    let client = reqwest::Client::builder()
        .user_agent(concat!("ps4-launcher/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|e| format!("client HTTP indisponible: {e}"))?;

    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("téléchargement de yt-dlp impossible: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("yt-dlp: HTTP {}", response.status()));
    }
    // Lecture par blocs : une pause demandée pendant l'installation coupe le
    // réseau au lieu d'attendre la fin du téléchargement complet.
    const MAX_YT_DLP_BYTES: usize = 256 * 1024 * 1024;
    let mut bytes = Vec::with_capacity(4 * 1024 * 1024);
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("lecture de yt-dlp impossible: {e}"))?
    {
        if theme_fetch_cancelled() {
            return Err("thème: téléchargement annulé".to_string());
        }
        if bytes.len().saturating_add(chunk.len()) > MAX_YT_DLP_BYTES {
            return Err("yt-dlp: téléchargement anormalement volumineux".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    if theme_fetch_cancelled() {
        return Err("thème: téléchargement annulé".to_string());
    }

    // Téléchargement dans un fichier temporaire, puis renommage atomique : un
    // binaire tronqué (réseau coupé) ne remplace jamais une installation saine.
    const MIN_YT_DLP_BYTES: u64 = 1024 * 1024;
    let tmp = dir.join("yt-dlp.tmp");
    let _ = fs::remove_file(&tmp);
    if bytes.len() as u64 <= MIN_YT_DLP_BYTES {
        return Err(format!(
            "yt-dlp: téléchargement incomplet ({} octets reçus)",
            bytes.len()
        ));
    }
    // Contrôle d'intégrité avant toute écriture : un binaire qui ne correspond
    // pas à l'empreinte publiée n'est jamais installé ni exécuté.
    if !yt_dlp_digest_matches(&bytes, YT_DLP_SHA256) {
        return Err(format!(
            "yt-dlp {YT_DLP_VERSION}: empreinte SHA-256 inattendue, installation refusée"
        ));
    }
    if let Err(error) = fs::write(&tmp, &bytes) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("écriture de {} impossible: {error}", tmp.display()));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut permissions = match fs::metadata(&tmp) {
            Ok(metadata) => metadata.permissions(),
            Err(error) => {
                let _ = fs::remove_file(&tmp);
                return Err(format!("accès à {} impossible: {error}", tmp.display()));
            }
        };
        permissions.set_mode(0o755);
        if let Err(error) = fs::set_permissions(&tmp, permissions) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("chmod de {} impossible: {error}", tmp.display()));
        }
    }

    // Windows refuse le renommage si la cible existe déjà.
    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    if let Err(error) = fs::rename(&tmp, &target) {
        let _ = fs::remove_file(&tmp);
        return Err(format!(
            "installation de {} impossible: {error}",
            target.display()
        ));
    }

    println!(
        "[thème] yt-dlp {YT_DLP_VERSION} installé dans {}",
        target.display()
    );
    Ok(target)
}

// Sous Windows, pas de fenêtre de console qui clignote par-dessus le jeu.
pub(crate) fn hide_process_window(command: &mut std::process::Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = command;
    }
}

/// Exécute yt-dlp sans pipe bloquant (sorties dans des fichiers temporaires),
/// avec un contrôle de pause toutes les 100 ms : un jeu qui démarre tue
/// immédiatement le téléchargement au lieu de le laisser tourner en fond.
pub(crate) fn run_theme_command(mut command: std::process::Command) -> Result<std::process::Output, String> {
    if theme_fetch_cancelled() {
        return Err("thème: téléchargement annulé".to_string());
    }

    let serial = THEME_TEMP_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let base = std::env::temp_dir().join(format!(
        "ps4-launcher-theme-{}-{serial}",
        std::process::id()
    ));
    let stdout_path = base.with_extension("out");
    let stderr_path = base.with_extension("err");
    let cleanup = || {
        let _ = fs::remove_file(&stdout_path);
        let _ = fs::remove_file(&stderr_path);
    };

    let stdout = match fs::File::create(&stdout_path) {
        Ok(file) => file,
        Err(error) => {
            cleanup();
            return Err(format!("fichier temporaire stdout impossible: {error}"));
        }
    };
    let stderr = match fs::File::create(&stderr_path) {
        Ok(file) => file,
        Err(error) => {
            cleanup();
            return Err(format!("fichier temporaire stderr impossible: {error}"));
        }
    };
    command.stdout(stdout).stderr(stderr);

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            cleanup();
            return Err(format!("exécution de yt-dlp impossible: {error}"));
        }
    };

    let status = loop {
        if theme_fetch_cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            cleanup();
            return Err("thème: téléchargement annulé".to_string());
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(100)),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                cleanup();
                return Err(format!("attente de yt-dlp impossible: {error}"));
            }
        }
    };

    let stdout = fs::read(&stdout_path).unwrap_or_default();
    let stderr = fs::read(&stderr_path).unwrap_or_default();
    cleanup();
    Ok(std::process::Output {
        status,
        stdout,
        stderr,
    })
}

#[derive(Debug, Deserialize)]
pub(crate) struct YtDlpEntry {
    #[serde(default)]
    pub(crate) id: Option<String>,
    #[serde(default)]
    pub(crate) title: Option<String>,
    #[serde(default)]
    pub(crate) channel: Option<String>,
    #[serde(default)]
    pub(crate) uploader: Option<String>,
    #[serde(default)]
    pub(crate) duration: Option<f64>,
    #[serde(default)]
    pub(crate) live_status: Option<String>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct YtDlpSearch {
    pub(crate) entries: Option<Vec<YtDlpEntry>>,
}

pub(crate) fn merge_candidates(target: &mut Vec<ThemeCandidate>, incoming: Vec<ThemeCandidate>) {
    for candidate in incoming {
        if !target
            .iter()
            .any(|existing| existing.video_id == candidate.video_id)
        {
            target.push(candidate);
        }
    }
}

/// Recherche large (10 résultats) mais aucune sélection ici : tous les
/// candidats sont renvoyés au validateur strict.
pub(crate) fn search_theme_candidates(binary: &Path, query: &str) -> Result<Vec<ThemeCandidate>, String> {
    let mut command = std::process::Command::new(binary);
    command
        .arg("--no-playlist")
        .arg("--flat-playlist")
        .arg("--dump-single-json")
        .arg("--no-warnings")
        .arg("--socket-timeout")
        .arg("20")
        .arg(format!("ytsearch{THEME_SEARCH_RESULTS}:{query}"));
    hide_process_window(&mut command);

    let output = run_theme_command(command)?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr)
            .trim()
            .chars()
            .take(400)
            .collect::<String>();
        return Err(theme_command_error(
            "recherche yt-dlp échouée",
            output.status,
            &stderr,
        ));
    }

    let parsed: YtDlpSearch = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("réponse yt-dlp illisible: {error}"))?;

    let mut candidates = Vec::new();
    for entry in parsed.entries.unwrap_or_default() {
        let Some(id) = entry.id.filter(|id| !id.trim().is_empty()) else {
            continue;
        };
        let Some(title) = entry.title else {
            continue;
        };
        if entry
            .live_status
            .as_deref()
            .is_some_and(|status| status != "not_live")
        {
            continue;
        }
        let channel = entry.channel.or(entry.uploader).unwrap_or_default();
        candidates.push(ThemeCandidate {
            source_url: format!("https://www.youtube.com/watch?v={id}"),
            video_id: id,
            title,
            channel,
            duration: entry.duration,
            score: 0,
        });
    }
    Ok(candidates)
}

pub(crate) fn download_theme(
    binary: &Path,
    themes: &Path,
    game_id: &str,
    candidate: &ThemeCandidate,
) -> Result<PathBuf, String> {
    remove_theme_artifacts(themes, game_id);
    let output_path = themes.join(format!("{game_id}.%(ext)s"));
    let mut command = std::process::Command::new(binary);
    command
        .arg("--no-playlist")
        .arg("--no-warnings")
        .arg("--no-progress")
        .arg("--socket-timeout")
        .arg("20")
        .arg("--retries")
        .arg("2")
        .arg("-f")
        .arg("bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio")
        .arg("-o")
        .arg(&output_path)
        .arg(&candidate.source_url);
    hide_process_window(&mut command);

    let output = match run_theme_command(command) {
        Ok(output) => output,
        Err(error) => {
            remove_theme_artifacts(themes, game_id);
            return Err(error);
        }
    };
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr)
            .trim()
            .chars()
            .take(400)
            .collect::<String>();
        remove_theme_artifacts(themes, game_id);
        return Err(theme_command_error(
            "téléchargement yt-dlp échoué",
            output.status,
            &stderr,
        ));
    }

    let Some(path) = existing_theme(themes, game_id) else {
        remove_theme_artifacts(themes, game_id);
        return Err("yt-dlp n'a produit aucun format audio lisible".to_string());
    };
    let size = fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
    if size < THEME_MIN_FILE_BYTES {
        remove_theme_artifacts(themes, game_id);
        return Err(format!("fichier audio invalide ou tronqué ({size} octets)"));
    }
    Ok(path)
}

/// Musique de thème d'un jeu : cache re-validé, sinon recherche YouTube
/// strictement filtrée. Aucun fichier n'est conservé si la correspondance
/// n'atteint pas le seuil de confiance.
#[tauri::command]
pub async fn fetch_game_theme_auto(
    app: tauri::AppHandle,
    game_id: String,
    game_title: String,
) -> Result<String, String> {
    if game_id.trim().is_empty() {
        return Err("identifiant de jeu manquant".to_string());
    }
    let themes = themes_dir(&app)?;

    if existing_theme(&themes, &game_id).is_some() {
        if cached_theme_is_valid(&themes, &game_id, &game_title) {
            if let Some(existing) = existing_theme(&themes, &game_id) {
                return Ok(existing.to_string_lossy().to_string());
            }
        }
        // Ancien cache sans provenance, ou musique devenue non conforme : on
        // la supprime avant toute nouvelle recherche.
        eprintln!("[thème] cache non conforme purgé pour « {game_title} »");
        remove_theme_artifacts(&themes, &game_id);
    } else {
        // Sidecar ou fichier partiel laissé par une tentative interrompue.
        remove_theme_artifacts(&themes, &game_id);
    }

    if theme_fetch_cancelled() {
        return Err("thème: téléchargement annulé".to_string());
    }

    let binary = ensure_yt_dlp(&app).await?;
    if theme_fetch_cancelled() {
        return Err("thème: téléchargement annulé".to_string());
    }

    let queries = [
        format!("{game_title} original soundtrack"),
        format!("{game_title} main theme"),
    ];
    let mut candidates = Vec::new();
    let mut last_error = String::new();

    for query in queries {
        if theme_fetch_cancelled() {
            return Err("thème: téléchargement annulé".to_string());
        }
        let binary_for_task = binary.clone();
        let query_for_task = query.clone();
        let result = tauri::async_runtime::spawn_blocking(move || {
            search_theme_candidates(&binary_for_task, &query_for_task)
        })
        .await
        .map_err(|error| format!("tâche yt-dlp interrompue: {error}"))?;

        match result {
            Ok(found) => merge_candidates(&mut candidates, found),
            Err(error) => {
                last_error = error;
                eprintln!("[thème] recherche pour « {game_title} »: {last_error}");
            }
        }
    }

    if theme_fetch_cancelled() {
        return Err("thème: téléchargement annulé".to_string());
    }

    let best = match pick_best_theme(&game_title, &candidates) {
        Ok(best) => best,
        Err(reason) => {
            return Err(if last_error.is_empty() {
                format!("aucune bande-son fiable pour « {game_title} » : {reason}")
            } else {
                format!("aucune bande-son fiable pour « {game_title} » : {reason} ({last_error})")
            });
        }
    };

    eprintln!(
        "[thème] « {game_title} » → « {} » ({}, score {})",
        best.title, best.channel, best.score
    );

    let binary_for_task = binary.clone();
    let themes_for_task = themes.clone();
    let id_for_task = game_id.clone();
    let candidate_for_task = best.clone();
    let downloaded = tauri::async_runtime::spawn_blocking(move || {
        download_theme(
            &binary_for_task,
            &themes_for_task,
            &id_for_task,
            &candidate_for_task,
        )
    })
    .await
    .map_err(|error| format!("tâche yt-dlp interrompue: {error}"))?;

    let path = downloaded?;
    // Un jeu a pu démarrer pendant le téléchargement : on ne conserve pas un
    // fichier obtenu après la demande de pause.
    if theme_fetch_cancelled() {
        remove_theme_artifacts(&themes, &game_id);
        return Err("thème: téléchargement annulé".to_string());
    }
    let metadata = ThemeMetadata {
        version: THEME_VALIDATION_VERSION,
        game_title: game_title.clone(),
        match_title: best.title,
        channel: best.channel,
        video_id: best.video_id,
        source_url: best.source_url,
        duration: best.duration,
    };
    if let Err(error) = write_theme_metadata(&themes, &game_id, &metadata) {
        remove_theme_artifacts(&themes, &game_id);
        return Err(error);
    }
    Ok(path.to_string_lossy().to_string())
}

/// Enregistre (ou efface) le chemin de la musique de thème d'un jeu.
#[tauri::command]
pub fn set_game_theme_audio(
    app: tauri::AppHandle,
    game_id: String,
    theme_audio_path: Option<String>,
) -> Result<Vec<Game>, String> {
    if let Some(path) = theme_audio_path.as_deref() {
        let themes = themes_dir(&app)?;
        let root = themes
            .canonicalize()
            .map_err(|error| format!("dossier des thèmes introuvable: {error}"))?;
        let file = PathBuf::from(path)
            .canonicalize()
            .map_err(|error| format!("thème introuvable: {error}"))?;
        if !file.starts_with(&root) {
            return Err("chemin de thème hors du dossier autorisé".to_string());
        }
    }

    let mut games = load_games(&app)?;
    if let Some(game) = games.iter_mut().find(|game| game.id == game_id) {
        game.theme_audio_path = theme_audio_path;
    }
    save_games(&app, &games)?;
    Ok(games)
}

/// Supprime le fichier de thème (et sa provenance) d'un jeu et oublie son
/// chemin : la prochaine génération repart d'une recherche neuve.
#[tauri::command]
pub fn clear_game_theme(app: tauri::AppHandle, game_id: String) -> Result<Vec<Game>, String> {
    let themes = themes_dir(&app)?;
    remove_theme_artifacts(&themes, &game_id);

    let mut games = load_games(&app)?;
    if let Some(game) = games.iter_mut().find(|game| game.id == game_id) {
        game.theme_audio_path = None;
    }
    save_games(&app, &games)?;
    Ok(games)
}

/// Purge les caches audio antérieurs au durcissement des règles, les fichiers
/// sans provenance et les associations devenues invalides. Ne touche jamais au
/// réseau : appelé au démarrage, avant la file de téléchargement.
#[tauri::command]
pub fn revalidate_game_themes(app: tauri::AppHandle) -> Result<Vec<Game>, String> {
    let themes = themes_dir(&app)?;
    let mut games = load_games(&app)?;
    let mut changed = false;

    for game in games.iter_mut() {
        let Some(path) = existing_theme(&themes, &game.id) else {
            let had_path = game.theme_audio_path.take().is_some();
            changed |= had_path;
            // Supprime un sidecar orphelin ou un fichier partiel.
            remove_theme_artifacts(&themes, &game.id);
            continue;
        };

        if !cached_theme_is_valid(&themes, &game.id, &game.title) {
            eprintln!("[thème] cache invalide purgé pour « {} »", game.title);
            remove_theme_artifacts(&themes, &game.id);
            if game.theme_audio_path.take().is_some() {
                changed = true;
            }
            continue;
        }

        let path = path.to_string_lossy().to_string();
        if game.theme_audio_path.as_deref() != Some(path.as_str()) {
            game.theme_audio_path = Some(path);
            changed = true;
        }
    }

    if changed {
        save_games(&app, &games)?;
    }
    Ok(games)
}

/// Supprime tous les fichiers dont le nom, sans extension, vaut `stem`.
pub(crate) fn remove_cache_files(directory: &Path, stem: &str) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let matches = path
            .file_stem()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name == stem);
        if matches {
            if let Err(error) = fs::remove_file(&path) {
                eprintln!(
                    "[cache] suppression de {} impossible: {error}",
                    path.display()
                );
            }
        }
    }
}

/// Nettoie le thème audio et l'icône locale d'un jeu retiré de la bibliothèque.
pub(crate) fn remove_game_cache(app: &tauri::AppHandle, game_id: &str) {
    let Ok(data_dir) = app.path().app_data_dir() else {
        return;
    };
    remove_theme_artifacts(&data_dir.join(THEMES_DIR), game_id);
    if let Ok(file) = icon_file(game_id) {
        if let Some(stem) = Path::new(&file).file_stem().and_then(|name| name.to_str()) {
            remove_cache_files(&data_dir.join(ICONS_DIR), stem);
        }
    }
}

/// Purge un dossier de cache de tous les fichiers dont l'identifiant n'est plus
/// présent dans `games.json`.
pub(crate) fn cleanup_cache_dir(directory: &Path, allowed: &HashSet<String>) -> Result<(), String> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => {
            return Err(format!(
                "lecture de {} impossible: {error}",
                directory.display()
            ));
        }
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|name| name.to_str()) else {
            continue;
        };
        if allowed.contains(stem) {
            continue;
        }
        if let Err(error) = fs::remove_file(&path) {
            eprintln!(
                "[cache] suppression de {} impossible: {error}",
                path.display()
            );
        }
    }
    Ok(())
}

/// Supprime les thèmes audio et icônes dont le jeu n'existe plus.
#[tauri::command]
pub fn cleanup_orphan_cache(app: tauri::AppHandle) -> Result<(), String> {
    let games = load_games(&app)?;
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir indisponible: {e}"))?;

    let theme_ids: HashSet<String> = games.iter().map(|game| game.id.clone()).collect();
    let icon_ids: HashSet<String> = games
        .iter()
        .filter_map(|game| {
            let file = icon_file(&game.id).ok()?;
            Path::new(&file)
                .file_stem()
                .and_then(|stem| stem.to_str())
                .map(str::to_string)
        })
        .collect();

    cleanup_cache_dir(&data_dir.join(THEMES_DIR), &theme_ids)?;
    cleanup_cache_dir(&data_dir.join(ICONS_DIR), &icon_ids)?;
    Ok(())
}
