use super::*;

/* ────────── Détection des jeux déjà installés (Steam / Epic / GOG) ────────── */

/// Entrée proposée par la détection automatique : le front coche celles à
/// importer, comme pour le scan manuel d'un dossier.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DetectedGame {
    pub(crate) path: String,
    pub(crate) title: String,
    pub(crate) platform: String,
    pub(crate) steam_appid: Option<String>,
}

/// Détecte les jeux des launchers installés, puis écarte les doublons et ceux
/// déjà présents dans `games.json`.
#[tauri::command]
pub async fn detect_installed_pc_games(app: tauri::AppHandle) -> Result<Vec<DetectedGame>, String> {
    let known: Vec<String> = load_games(&app)
        .map(|games| {
            games
                .into_iter()
                .map(|game| game.exe_path.to_ascii_lowercase())
                .collect()
        })
        .unwrap_or_default();

    let detected = tauri::async_runtime::spawn_blocking(detect_installed_games)
        .await
        .map_err(|error| format!("détection interrompue: {error}"))??;

    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut found: Vec<DetectedGame> = detected
        .into_iter()
        .filter(|game| {
            let key = game.path.to_ascii_lowercase();
            if key.is_empty() || known.contains(&key) {
                return false;
            }
            seen.insert(key)
        })
        .collect();
    found.sort_by_key(|game| game.title.to_ascii_lowercase());
    Ok(found)
}

#[cfg(target_os = "windows")]
pub(crate) fn detect_installed_games() -> Result<Vec<DetectedGame>, String> {
    let mut found = Vec::new();
    found.extend(detect_steam_games());
    found.extend(detect_epic_games());
    found.extend(detect_gog_games());
    Ok(found)
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn detect_installed_games() -> Result<Vec<DetectedGame>, String> {
    Ok(detect_application_bundles())
}

/// `.app` de `~/Applications` et `/Applications` : simulation de développement
/// hors Windows, les launchers Steam / Epic / GOG n'existant pas sur macOS.
#[cfg(not(target_os = "windows"))]
pub(crate) const MAC_NON_GAME_APPS: [&str; 23] = [
    "activity monitor",
    "app store",
    "calculator",
    "calendar",
    "discord",
    "epic games launcher",
    "facetime",
    "finder",
    "firefox",
    "gog galaxy",
    "google chrome",
    "iterm",
    "mail",
    "music",
    "notes",
    "safari",
    "slack",
    "spotify",
    "steam",
    "terminal",
    "visual studio code",
    "xcode",
    "zoom",
];

#[cfg(not(target_os = "windows"))]
pub(crate) fn detect_application_bundles() -> Vec<DetectedGame> {
    let mut roots = vec![PathBuf::from("/Applications")];
    if let Some(home) = std::env::var_os("HOME") {
        roots.push(PathBuf::from(home).join("Applications"));
    }

    let mut found = Vec::new();
    for root in roots {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().to_string();
            if !file_name.to_ascii_lowercase().ends_with(".app") {
                continue;
            }
            let title = scan_title(&path, &path);
            let lower = title.to_ascii_lowercase();
            if MAC_NON_GAME_APPS.iter().any(|app| lower == *app) {
                continue;
            }
            let Some(exe) = scan_executable(&path) else {
                continue;
            };
            found.push(DetectedGame {
                path: exe.to_string_lossy().to_string(),
                title,
                platform: "macos".to_string(),
                steam_appid: None,
            });
        }
    }
    found
}

/* ────────────────────────────── Windows ────────────────────────────── */

/// Jetons entre guillemets d'une ligne VDF/ACF, échappements `\\` et `\"`
/// dépliés (les chemins Steam sont stockés avec des doubles antislashs).
pub(crate) fn vdf_tokens(line: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars();

    while let Some(character) = chars.next() {
        match character {
            '"' => {
                if in_quotes {
                    tokens.push(std::mem::take(&mut current));
                }
                in_quotes = !in_quotes;
            }
            '\\' if in_quotes => {
                if let Some(escaped) = chars.next() {
                    current.push(escaped);
                }
            }
            _ if in_quotes => current.push(character),
            _ => {}
        }
    }
    tokens
}

pub(crate) fn vdf_value(content: &str, key: &str) -> Option<String> {
    content.lines().find_map(|line| {
        let tokens = vdf_tokens(line);
        (tokens.len() >= 2 && tokens[0].eq_ignore_ascii_case(key)).then(|| tokens[1].clone())
    })
}

#[cfg(target_os = "windows")]
pub(crate) fn vdf_quoted_values(content: &str, key: &str) -> Vec<String> {
    content
        .lines()
        .filter_map(|line| {
            let tokens = vdf_tokens(line);
            (tokens.len() >= 2 && tokens[0].eq_ignore_ascii_case(key)).then(|| tokens[1].clone())
        })
        .collect()
}

#[cfg(target_os = "windows")]
pub(crate) fn steam_path_from_registry() -> Option<PathBuf> {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};

    let key = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags("Software\\Valve\\Steam", KEY_READ)
        .ok()?;
    let path: String = key.get_value("SteamPath").ok()?;
    let path = path.trim();
    (!path.is_empty()).then(|| PathBuf::from(path))
}

/// Racines Steam : installation standard 32/64 bits + chemin du registre.
#[cfg(target_os = "windows")]
pub(crate) fn steam_install_roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    for variable in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Some(base) = std::env::var_os(variable) {
            let candidate = PathBuf::from(base).join("Steam");
            if candidate.join("steamapps").is_dir() {
                roots.push(candidate);
            }
        }
    }
    if let Some(from_registry) = steam_path_from_registry() {
        if from_registry.join("steamapps").is_dir()
            && !roots.iter().any(|root| root == &from_registry)
        {
            roots.push(from_registry);
        }
    }
    roots
}

/// Toutes les bibliothèques déclarées dans `libraryfolders.vdf`, plus la racine
/// d'installation elle-même (elle n'y figure pas toujours).
#[cfg(target_os = "windows")]
pub(crate) fn steam_library_roots(steam_root: &Path) -> Vec<PathBuf> {
    let mut roots = vec![steam_root.to_path_buf()];
    let vdf = steam_root.join("steamapps").join("libraryfolders.vdf");
    let Ok(content) = fs::read_to_string(&vdf) else {
        return roots;
    };

    // Format récent : "path" "D:\\SteamLibrary". Format historique : "1" "D:\\SteamLibrary".
    let mut libraries = vdf_quoted_values(&content, "path");
    for line in content.lines() {
        let tokens = vdf_tokens(line);
        if tokens.len() >= 2 && tokens[0].parse::<u32>().is_ok() {
            libraries.push(tokens[1].clone());
        }
    }

    for value in libraries {
        let candidate = PathBuf::from(value);
        // Le VDF référence la racine de la bibliothèque, parfois son steamapps.
        let candidate = if candidate
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.eq_ignore_ascii_case("steamapps"))
        {
            candidate
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or(candidate)
        } else {
            candidate
        };
        if candidate.join("steamapps").is_dir() && !roots.iter().any(|root| root == &candidate) {
            roots.push(candidate);
        }
    }
    roots
}

#[cfg(target_os = "windows")]
pub(crate) fn detect_steam_games() -> Vec<DetectedGame> {
    let mut found = Vec::new();
    for steam_root in steam_install_roots() {
        for library in steam_library_roots(&steam_root) {
            let steamapps = library.join("steamapps");
            let Ok(entries) = fs::read_dir(&steamapps) else {
                continue;
            };
            for entry in entries.flatten() {
                let file_name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if !file_name.starts_with("appmanifest_") || !file_name.ends_with(".acf") {
                    continue;
                }
                let Ok(content) = fs::read_to_string(entry.path()) else {
                    continue;
                };
                let appid = vdf_value(&content, "appid").unwrap_or_default();
                let title = vdf_value(&content, "name").unwrap_or_default();
                let Some(installdir) = vdf_value(&content, "installdir") else {
                    continue;
                };
                let installdir = installdir.trim();
                if installdir.is_empty() {
                    continue;
                }
                let install = steamapps.join("common").join(installdir);
                let Some(exe) = find_main_executable(&install) else {
                    continue;
                };
                found.push(DetectedGame {
                    path: exe.to_string_lossy().to_string(),
                    title: if title.trim().is_empty() {
                        derive_title(&exe, &install)
                    } else {
                        title.trim().to_string()
                    },
                    platform: "steam".to_string(),
                    steam_appid: (!appid.trim().is_empty()).then(|| appid.trim().to_string()),
                });
            }
        }
    }
    found
}

#[cfg(target_os = "windows")]
#[derive(Deserialize)]
pub(crate) struct EpicManifest {
    #[serde(rename = "DisplayName", default)]
    pub(crate) display_name: String,
    #[serde(rename = "InstallLocation", default)]
    pub(crate) install_location: String,
    #[serde(rename = "LaunchExecutable", default)]
    pub(crate) launch_executable: String,
}

#[cfg(target_os = "windows")]
pub(crate) fn detect_epic_games() -> Vec<DetectedGame> {
    let manifests = std::env::var_os("ProgramData")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"))
        .join("Epic")
        .join("EpicGamesLauncher")
        .join("Data")
        .join("Manifests");

    let Ok(entries) = fs::read_dir(&manifests) else {
        return Vec::new();
    };

    let mut found = Vec::new();
    for entry in entries.flatten() {
        if !entry
            .file_name()
            .to_string_lossy()
            .to_ascii_lowercase()
            .ends_with(".item")
        {
            continue;
        }
        let Ok(content) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let Ok(manifest) = serde_json::from_str::<EpicManifest>(&content) else {
            continue;
        };

        let install = PathBuf::from(manifest.install_location.trim());
        if manifest.install_location.trim().is_empty() || !install.is_dir() {
            continue;
        }

        let executable = manifest.launch_executable.trim();
        let exe = if executable.is_empty() {
            find_main_executable(&install)
        } else {
            let candidate = PathBuf::from(executable);
            let candidate = if candidate.is_absolute() {
                candidate
            } else {
                install.join(candidate)
            };
            candidate
                .is_file()
                .then_some(candidate)
                .or_else(|| find_main_executable(&install))
        };
        let Some(exe) = exe else {
            continue;
        };

        let title = manifest.display_name.trim();
        found.push(DetectedGame {
            path: exe.to_string_lossy().to_string(),
            title: if title.is_empty() {
                derive_title(&exe, &install)
            } else {
                title.to_string()
            },
            platform: "epic".to_string(),
            steam_appid: find_steam_appid(&install),
        });
    }
    found
}

#[cfg(target_os = "windows")]
pub(crate) fn detect_gog_games() -> Vec<DetectedGame> {
    let mut found = detect_gog_registry();
    // Certaines installations ne sont plus référencées au registre : les
    // fichiers `goggame-*.info` restent une source fiable.
    found.extend(detect_gog_info_files());
    found
}

#[cfg(target_os = "windows")]
pub(crate) fn detect_gog_registry() -> Vec<DetectedGame> {
    use winreg::RegKey;
    use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ};

    let Ok(container) = RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags(r"SOFTWARE\WOW6432Node\GOG.com\Games", KEY_READ)
    else {
        return Vec::new();
    };

    let mut found = Vec::new();
    for key_name in container.enum_keys().flatten() {
        let Ok(key) = container.open_subkey(&key_name) else {
            continue;
        };
        let title: String = key.get_value("gameName").unwrap_or_default();
        let install: String = key.get_value("path").unwrap_or_default();
        let executable: String = key.get_value("exe").unwrap_or_default();

        let install = install.trim().trim_matches('"');
        if install.is_empty() {
            continue;
        }
        let install = PathBuf::from(install);
        if !install.is_dir() {
            continue;
        }

        let executable = executable.trim().trim_matches('"');
        let exe = if executable.is_empty() {
            find_main_executable(&install)
        } else {
            let candidate = PathBuf::from(executable);
            let candidate = if candidate.is_absolute() {
                candidate
            } else {
                install.join(candidate)
            };
            candidate
                .is_file()
                .then_some(candidate)
                .or_else(|| find_main_executable(&install))
        };
        let Some(exe) = exe else {
            continue;
        };

        found.push(DetectedGame {
            path: exe.to_string_lossy().to_string(),
            title: if title.trim().is_empty() {
                derive_title(&exe, &install)
            } else {
                title.trim().to_string()
            },
            platform: "gog".to_string(),
            steam_appid: find_steam_appid(&install),
        });
    }
    found
}

#[cfg(target_os = "windows")]
#[derive(Deserialize)]
pub(crate) struct GogInfo {
    #[serde(default)]
    pub(crate) name: String,
    #[serde(default, rename = "playTasks")]
    pub(crate) play_tasks: Vec<GogPlayTask>,
}

#[cfg(target_os = "windows")]
#[derive(Deserialize)]
pub(crate) struct GogPlayTask {
    #[serde(default, rename = "type")]
    pub(crate) kind: String,
    #[serde(default)]
    pub(crate) path: String,
    #[serde(default, rename = "isPrimary")]
    pub(crate) is_primary: bool,
}

#[cfg(target_os = "windows")]
pub(crate) fn detect_gog_info_files() -> Vec<DetectedGame> {
    let mut roots: Vec<PathBuf> = Vec::new();
    for variable in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Some(base) = std::env::var_os(variable) {
            let base = PathBuf::from(base);
            roots.push(base.join("GOG Galaxy").join("Games"));
            roots.push(base.join("GOG.com").join("Games"));
            roots.push(base.join("GOG Games"));
        }
    }
    roots.push(PathBuf::from(r"C:\GOG Games"));
    roots.push(PathBuf::from(r"C:\Program Files (x86)\GOG Games"));

    let mut found = Vec::new();
    for root in roots {
        scan_gog_infos(&root, 0, &mut found);
    }
    found
}

#[cfg(target_os = "windows")]
pub(crate) fn scan_gog_infos(dir: &Path, depth: usize, found: &mut Vec<DetectedGame>) {
    if depth > 2 || !dir.is_dir() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            scan_gog_infos(&path, depth + 1, found);
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if !file_name.starts_with("goggame-") || !file_name.ends_with(".info") {
            continue;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(info) = serde_json::from_str::<GogInfo>(&content) else {
            continue;
        };

        let task = info
            .play_tasks
            .iter()
            .find(|task| task.kind.eq_ignore_ascii_case("FileTask") && task.is_primary)
            .or_else(|| {
                info.play_tasks
                    .iter()
                    .find(|task| task.kind.eq_ignore_ascii_case("FileTask"))
            });
        let Some(task) = task else {
            continue;
        };
        let executable = task.path.trim();
        if executable.is_empty() {
            continue;
        }

        let parent = path.parent().unwrap_or_else(|| Path::new("."));
        let exe = parent.join(executable);
        if !exe.is_file() {
            continue;
        }

        found.push(DetectedGame {
            path: exe.to_string_lossy().to_string(),
            title: if info.name.trim().is_empty() {
                derive_title(&exe, parent)
            } else {
                info.name.trim().to_string()
            },
            platform: "gog".to_string(),
            steam_appid: find_steam_appid(parent),
        });
    }
}

/// Exécutable principal d'un dossier de jeu : parcours de deux niveaux, les
/// utilitaires (`unins000`, `UnityCrashHandler`, `redist`, `dxsetup`…) écartés.
#[cfg(target_os = "windows")]
pub(crate) fn find_main_executable(root: &Path) -> Option<PathBuf> {
    if !root.is_dir() {
        return None;
    }

    let mut candidates: Vec<(u16, PathBuf)> = Vec::new();
    let mut pending = vec![(root.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = pending.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().to_string();
            if path.is_dir() {
                if depth < 2 {
                    pending.push((path, depth + 1));
                }
                continue;
            }

            let lower = file_name.to_ascii_lowercase();
            if !lower.ends_with(".exe") || scan_is_ignored(&file_name) {
                continue;
            }
            if lower.contains("setup")
                || lower.contains("install")
                || lower.contains("unins")
                || lower.contains("launcher")
            {
                continue;
            }

            candidates.push((executable_score(&file_name, depth), path));
        }
    }

    candidates.sort_by(|left, right| left.0.cmp(&right.0));
    candidates.into_iter().next().map(|(_, path)| path)
}

#[cfg(target_os = "windows")]
pub(crate) fn executable_score(name: &str, depth: usize) -> u16 {
    let lower = name.to_ascii_lowercase();
    let stem = lower.strip_suffix(".exe").unwrap_or(lower.as_str());
    let mut score = (depth as u16) * 10;
    if GENERIC_STEMS
        .iter()
        .any(|generic| generic.eq_ignore_ascii_case(stem))
    {
        score += 6;
    }
    if lower.contains("helper") || lower.contains("crash") || lower.contains("report") {
        score += 5;
    }
    score
}
