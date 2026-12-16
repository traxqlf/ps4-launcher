use super::*;
use crate::themes::*;

#[test]
fn sha256_hex_matches_reference_vectors() {
    assert_eq!(
        sha256_hex(b"abc"),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    assert_eq!(
        sha256_hex(b""),
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
}

#[test]
fn yt_dlp_extraction_failures_are_reported_as_outdated() {
    assert!(yt_dlp_failure_is_outdated(
        "ERROR: Unable to extract nsig from player response"
    ));
    assert!(yt_dlp_failure_is_outdated(
        "ERROR: [youtube] abc: Sign in to confirm you are not a bot"
    ));
    assert!(yt_dlp_failure_is_outdated("HTTP Error 403: Forbidden"));
    // Une panne réseau n'est pas une version périmée.
    assert!(!yt_dlp_failure_is_outdated(
        "Unable to download webpage: connection timed out"
    ));
}

#[test]
fn outdated_prefix_is_the_one_the_frontend_matches() {
    // Contrat avec src/components/Ps4Home.tsx : le front cherche ce texte.
    assert!(YT_DLP_OUTDATED_PREFIX.contains("yt-dlp obsolète"));
}

#[test]
fn yt_dlp_digest_accepts_only_the_published_hash() {
    let expected = sha256_hex(b"contenu sain");
    assert!(yt_dlp_digest_matches(b"contenu sain", &expected));
    // La casse de l'empreinte publiée ne doit pas compter.
    assert!(yt_dlp_digest_matches(b"contenu sain", &expected.to_uppercase()));
    // Un octet différent doit refuser l'installation.
    assert!(!yt_dlp_digest_matches(b"contenu faux", &expected));
}

#[test]
fn local_yt_dlp_rejects_another_digest_or_missing_file() {
    let path = std::env::temp_dir().join(format!(
        "ps4-launcher-ytdlp-test-{}.bin",
        std::process::id()
    ));
    fs::write(&path, b"pas le binaire officiel").ok();
    assert!(!local_yt_dlp_is_valid(&path));
    let _ = fs::remove_file(&path);
    assert!(!local_yt_dlp_is_valid(&path));
}

#[test]
fn pinned_yt_dlp_constants_are_consistent() {
    assert_eq!(YT_DLP_SHA256.len(), 64);
    assert!(YT_DLP_SHA256.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(YT_DLP_SHA256, YT_DLP_SHA256.to_ascii_lowercase());
    assert!(YT_DLP_DOWNLOAD_URL.contains(YT_DLP_VERSION));
    assert!(!YT_DLP_DOWNLOAD_URL.contains("/latest/"));
}

#[test]
fn title_falls_back_to_folder_for_generic_names() {
    let dir = Path::new("/games/My_Game");
    assert_eq!(
        derive_title(Path::new("/games/My_Game/launcher.exe"), dir),
        "My Game"
    );
    assert_eq!(
        derive_title(Path::new("/games/My_Game/GTA V.exe"), dir),
        "GTA V"
    );
}

#[test]
fn old_games_json_defaults_playtime_to_zero() {
    let raw = r#"{"id":"1","title":"T","exe_path":"C:/Game/game.exe"}"#;
    let game: Game = serde_json::from_str(raw).unwrap();
    assert_eq!(game.playtime_seconds, 0);
}

#[test]
fn old_games_json_defaults_launch_options_to_empty() {
    let raw = r#"{"id":"1","title":"T","exe_path":"C:/Game/game.exe"}"#;
    let game: Game = serde_json::from_str(raw).unwrap();
    assert_eq!(game.launch_options, "");
}

fn temp_data_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "ps4-launcher-{name}-{}",
        Uuid::new_v4()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn atomic_save_keeps_the_previous_version_as_backup() {
    let dir = temp_data_dir("atomic-save");
    let path = dir.join("games.json");

    save_json_atomic(&path, r#"[{"v":1}]"#).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), r#"[{"v":1}]"#);
    // Aucun fichier précédent : pas de copie de secours vide.
    assert!(!path_with_suffix(&path, ".bak").exists());

    save_json_atomic(&path, r#"[{"v":2}]"#).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), r#"[{"v":2}]"#);
    assert_eq!(
        fs::read_to_string(path_with_suffix(&path, ".bak")).unwrap(),
        r#"[{"v":1}]"#
    );
    // Aucun temporaire ne reste après un enregistrement réussi.
    assert!(!path_with_suffix(&path, ".tmp").exists());
    assert!(!path_with_suffix(&path, ".bak.tmp").exists());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn damaged_primary_uses_backup_and_is_repaired() {
    let dir = temp_data_dir("atomic-fallback");
    let path = dir.join("profile.json");
    save_json_atomic(&path, r#"{"username":"Ancien"}"#).unwrap();
    save_json_atomic(&path, r#"{"username":"Nouveau"}"#).unwrap();
    // Simule une coupure : le fichier principal est tronqué.
    fs::write(&path, r#"{"username":"Nou"#).unwrap();

    // Le repli restaure la dernière version saine connue (la précédente).
    let loaded: UserProfile = load_json_with_backup(&path).unwrap().unwrap();
    assert_eq!(loaded.username, "Ancien");
    // Fichier principal réparé, copie de secours intacte.
    let repaired: UserProfile =
        serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(repaired.username, "Ancien");
    let backup: UserProfile = serde_json::from_str(
        &fs::read_to_string(path_with_suffix(&path, ".bak")).unwrap(),
    )
    .unwrap();
    assert_eq!(backup.username, "Ancien");
    assert!(!path_with_suffix(&path, ".tmp").exists());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn damaged_primary_never_overwrites_a_good_backup() {
    let dir = temp_data_dir("atomic-keep-backup");
    let path = dir.join("trophies_cache.json");
    save_json_atomic(&path, r#"{"games":{"1":{}}}"#).unwrap();
    save_json_atomic(&path, r#"{"games":{"2":{}}}"#).unwrap();
    assert_eq!(
        fs::read_to_string(path_with_suffix(&path, ".bak")).unwrap(),
        r#"{"games":{"1":{}}}"#
    );
    // Le principal est abîmé, puis une nouvelle sauvegarde arrive : la
    // copie de secours valide doit rester celle du dernier état sain.
    fs::write(&path, "{tronqué").unwrap();
    save_json_atomic(&path, r#"{"games":{"3":{}}}"#).unwrap();
    assert_eq!(
        fs::read_to_string(path_with_suffix(&path, ".bak")).unwrap(),
        r#"{"games":{"1":{}}}"#
    );
    let loaded: serde_json::Value = load_json_with_backup(&path).unwrap().unwrap();
    assert_eq!(loaded["games"]["3"], serde_json::json!({}));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn missing_or_empty_file_is_not_an_error() {
    let dir = temp_data_dir("atomic-missing");
    let path = dir.join("games.json");
    let missing: Option<Vec<Game>> = load_json_with_backup(&path).unwrap();
    assert!(missing.is_none());
    fs::write(&path, "   \n").unwrap();
    let empty: Option<Vec<Game>> = load_json_with_backup(&path).unwrap();
    assert!(empty.is_none());
    // Un principal vide avec une copie valide est réparé comme un abîmé.
    fs::write(
        path_with_suffix(&path, ".bak"),
        r#"[{"id":"1","title":"T","exe_path":"C:/g.exe"}]"#,
    )
    .unwrap();
    fs::write(&path, "").unwrap();
    let recovered: Vec<Game> = load_json_with_backup(&path).unwrap().unwrap();
    assert_eq!(recovered.len(), 1);
    assert_eq!(recovered[0].title, "T");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn concurrent_saves_never_leave_an_invalid_file() {
    let dir = temp_data_dir("atomic-concurrent");
    let path = dir.join("trophies_cache.json");
    let threads: Vec<_> = (0..8u64)
        .map(|worker| {
            let path = path.clone();
            std::thread::spawn(move || {
                for round in 0..10u64 {
                    let raw = format!(r#"{{"games":{{"{worker}":{{"ACH":{round}}}}}}}"#);
                    save_json_atomic(&path, &raw).expect("sauvegarde concurrente");
                }
            })
        })
        .collect();
    for thread in threads {
        thread.join().unwrap();
    }
    // Le fichier principal et sa copie de secours restent du JSON valide.
    let primary: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
    assert!(primary["games"].is_object());
    let backup: serde_json::Value = serde_json::from_str(
        &fs::read_to_string(path_with_suffix(&path, ".bak")).unwrap(),
    )
    .unwrap();
    assert!(backup["games"].is_object());
    assert!(!path_with_suffix(&path, ".tmp").exists());
    assert!(!path_with_suffix(&path, ".bak.tmp").exists());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn splits_launch_options_on_spaces_and_quotes() {
    assert!(parse_launch_options("  ").is_empty());
    assert_eq!(
        parse_launch_options("-dx11 -novid -windowed"),
        vec!["-dx11", "-novid", "-windowed"]
    );
    assert_eq!(
        parse_launch_options("-screen-width 1920  -screen-height=1080"),
        vec!["-screen-width", "1920", "-screen-height=1080"]
    );
    assert_eq!(
        parse_launch_options(r#"-mod-dir "C:\Mods perso" -novid"#),
        vec!["-mod-dir", r"C:\Mods perso", "-novid"]
    );
}

#[test]
fn launch_lock_rejects_concurrent_acquisition() {
    let first = LaunchLockGuard::acquire().expect("premier lancement accepté");
    assert!(LaunchLockGuard::acquire().is_err());
    drop(first);
    let second = LaunchLockGuard::acquire().expect("verrou libéré après la session");
    drop(second);
}

#[test]
fn normalizes_titles_for_steam_matching() {
    assert_eq!(
        normalize_title("Grand Theft Auto V"),
        normalize_title("Grand Theft Auto V™")
    );
}

#[test]
fn finds_steam_appid_down_to_depth_three() {
    let root = std::env::temp_dir().join(format!("ps4-launcher-test-{}", Uuid::new_v4()));
    let deep = root.join("a").join("b").join("c");
    fs::create_dir_all(&deep).unwrap();
    fs::write(deep.join("steam_appid.txt"), "730\r\n").unwrap();
    assert_eq!(find_steam_appid(&root).as_deref(), Some("730"));
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn finds_appid_in_emulator_config_files() {
    let root = std::env::temp_dir().join(format!("ps4-launcher-ini-{}", Uuid::new_v4()));
    fs::create_dir_all(root.join("Engine")).unwrap();
    fs::write(
        root.join("steam_emu.ini"),
        "[Settings]\r\nAppId=292030\r\nLanguage=french\r\n",
    )
    .unwrap();
    // Un `steam_appid.txt` reste prioritaire sur toute configuration.
    assert_eq!(find_steam_appid(&root).as_deref(), Some("292030"));
    fs::write(root.join("steam_appid.txt"), "489830").unwrap();
    assert_eq!(find_steam_appid(&root).as_deref(), Some("489830"));
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn finds_appid_from_steam_appmanifest() {
    let root = std::env::temp_dir().join(format!("ps4-launcher-acf-{}", Uuid::new_v4()));
    let steamapps = root.join("steamapps");
    let game = steamapps.join("common").join("Portal 2");
    fs::create_dir_all(game.join("bin")).unwrap();
    fs::write(
        steamapps.join("appmanifest_620.acf"),
        "\"AppState\"\n{\n\t\"appid\"\t\t\"620\"\n\t\"installdir\"\t\t\"Portal 2\"\n}\n",
    )
    .unwrap();
    // Même depuis un sous-dossier, le dossier de jeu reste le premier
    // segment sous `common`.
    assert_eq!(find_steam_appid(&game.join("bin")).as_deref(), Some("620"));
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn profile_json_missing_fields_falls_back_to_defaults() {
    let profile: UserProfile = serde_json::from_str(r#"{"username":"Alex"}"#).unwrap();
    assert_eq!(profile.username, "Alex");
    assert_eq!(profile.bio, "En ligne");
    assert_eq!(profile.avatar_data_url, None);
    assert_eq!(profile.steamgriddb_api_key, "");
    assert_eq!(profile.steam_id, "");
    assert_eq!(profile.steam_api_key, "");

    let empty = UserProfile::default();
    assert_eq!(empty.username, "Thibault");
    assert_eq!(empty.bio, "En ligne");
    assert_eq!(empty.steamgriddb_api_key, "");
    assert_eq!(empty.steam_id, "");
    assert_eq!(empty.steam_api_key, "");
}

#[test]
fn cleans_versions_tags_and_extensions_before_searching() {
    assert_eq!(clean_search_title("Cyberpunk_2077.exe"), "Cyberpunk 2077");
    assert_eq!(
        clean_search_title("Rocket League v1.2.3 [x64]"),
        "Rocket League"
    );
    assert_eq!(
        clean_search_title("The Witcher 3 (2023) Build 12345"),
        "The Witcher 3"
    );
    assert_eq!(clean_search_title("Hades.v1.0.0"), "Hades");
}

#[test]
fn normalizes_raw_installed_titles() {
    assert_eq!(clean_search_title("Cyberpunk2077"), "Cyberpunk 2077");
    assert_eq!(clean_search_title("witcher3"), "witcher 3");
    assert_eq!(clean_search_title("hollow knight"), "hollow knight");
    assert_eq!(clean_search_title("Hades-Win64-Shipping"), "Hades");
    assert_eq!(clean_search_title("Hades-Win64-Shipping.exe"), "Hades");
}

#[test]
fn reads_appid_from_emulator_config_files() {
    assert_eq!(
        appid_from_config("[Settings]\r\nAppId=292030\r\nUserName=Player\r\n"),
        Some("292030".to_string())
    );
    assert_eq!(appid_from_config("appid = 489830\n"), Some("489830".to_string()));
    assert_eq!(appid_from_config("AppId=0\n"), None);
    assert_eq!(appid_from_config("[Settings]\nUnlockAll=1\n"), None);
}

#[test]
fn strips_marketing_editions() {
    assert_eq!(
        clean_search_title("Elden Ring Deluxe Edition"),
        "Elden Ring"
    );
    assert_eq!(
        clean_search_title("Cyberpunk 2077 Game of the Year Edition"),
        "Cyberpunk 2077"
    );
    assert_eq!(clean_search_title("Skyrim GOTY"), "Skyrim");
}

#[test]
fn keeps_real_titles_intact() {
    assert_eq!(clean_search_title("Half-Life 2"), "Half-Life 2");
    assert_eq!(clean_search_title("Battlefield 1942"), "Battlefield 1942");
    assert_eq!(
        clean_search_title("Assassin's Creed IV Black Flag"),
        "Assassin's Creed IV Black Flag"
    );
    assert_eq!(clean_search_title("F1 23"), "F1 23");
    assert_eq!(clean_search_title("GOTY"), "GOTY");
}

#[test]
fn builds_safe_cover_file_names() {
    assert_eq!(
        covers_file("abc-123", ArtworkKind::Cover),
        "abc-123_cover.jpg"
    );
    assert_eq!(
        covers_file("abc-123", ArtworkKind::Hero),
        "abc-123_hero.jpg"
    );
    assert_eq!(
        covers_file("abc-123", ArtworkKind::Splash),
        "abc-123_splash.jpg"
    );
    assert_eq!(covers_file("a/../b", ArtworkKind::Hero), "a____b_hero.jpg");
}

#[test]
fn splash_accepts_only_fullscreen_ratios() {
    assert!(is_splash_ratio(1920, 1080));
    assert!(is_splash_ratio(3840, 2160));
    assert!(is_splash_ratio(2160, 1440));
    assert!(!is_splash_ratio(3840, 1240));
    assert!(!is_splash_ratio(1920, 620));
    assert!(!is_splash_ratio(0, 0));
}

#[test]
fn reads_dimensions_from_png_and_jpeg_headers() {
    let mut png = vec![0u8; 24];
    png[0..8].copy_from_slice(b"\x89PNG\r\n\x1a\n");
    png[12..16].copy_from_slice(b"IHDR");
    png[16..20].copy_from_slice(&1920u32.to_be_bytes());
    png[20..24].copy_from_slice(&1080u32.to_be_bytes());
    assert_eq!(image_dimensions(&png), Some((1920, 1080)));

    let mut jpeg = vec![0xFF, 0xD8];
    jpeg.extend_from_slice(&[0xFF, 0xE0, 0x00, 0x10]);
    jpeg.extend_from_slice(&[0u8; 14]);
    jpeg.extend_from_slice(&[0xFF, 0xC0, 0x00, 0x11, 0x08]);
    jpeg.extend_from_slice(&1440u16.to_be_bytes());
    jpeg.extend_from_slice(&2160u16.to_be_bytes());
    jpeg.extend_from_slice(&[0u8; 10]);
    assert_eq!(image_dimensions(&jpeg), Some((2160, 1440)));
}

#[test]
fn detects_image_mime_from_magic_bytes() {
    assert_eq!(image_mime(&[0xFF, 0xD8, 0xFF, 0x00]), "image/jpeg");
    assert_eq!(image_mime(b"\x89PNG\r\n"), "image/png");
    assert_eq!(image_mime(b"RIFF0000WEBPVP8 "), "image/webp");
    assert_eq!(image_mime(b"<html>"), "application/octet-stream");
}

#[test]
fn finds_game_root_above_binary_folders() {
    assert_eq!(
        game_root_dir(Path::new("C:/Jeux/Doom/Binaries/Win64/Doom.exe")),
        PathBuf::from("C:/Jeux/Doom")
    );
    assert_eq!(
        game_root_dir(Path::new("C:/Jeux/Doom/Doom.exe")),
        PathBuf::from("C:/Jeux/Doom")
    );
    assert_eq!(
        game_root_dir(Path::new("C:/Jeux/Doom/Bin64/Doom.exe")),
        PathBuf::from("C:/Jeux/Doom")
    );
}

#[test]
fn matches_processes_from_the_game_folder_only() {
    let root = Path::new("C:/Jeux/Doom");
    assert!(path_is_inside(
        Path::new("c:\\jeux\\doom\\binaries\\win64\\doom.exe"),
        root
    ));
    assert!(path_is_inside(
        Path::new("C:\\Jeux\\Doom\\Binaries\\Win64\\Doom.exe"),
        root
    ));
    assert!(!path_is_inside(
        Path::new("C:\\Jeux\\Doom Eternal\\Doom.exe"),
        root
    ));
    assert!(!path_is_inside(Path::new("C:\\Autre\\Doom.exe"), root));
    // Chemins canoniques `\\?\` et racine avec séparateur final.
    assert!(path_is_inside(
        Path::new("\\\\?\\C:\\Jeux\\Doom\\bin\\game.exe"),
        root
    ));
    assert!(path_is_inside(
        Path::new("C:\\Jeux\\Doom\\game.exe"),
        Path::new("C:\\Jeux\\Doom\\")
    ));
}

#[test]
fn prefers_hd_steam_assets() {
    let cover = steam_candidates("730", ArtworkKind::Cover);
    assert!(cover[0].ends_with("/730/library_600x900_2x.jpg"));
    let hero = steam_candidates("730", ArtworkKind::Hero);
    assert!(hero[0].ends_with("/730/library_hero_2x.jpg"));
    assert!(hero.last().unwrap().ends_with("/730/header.jpg"));
}

#[test]
fn theme_normalization_keeps_years_and_folds_accents() {
    assert_eq!(normalize_theme_text("Ragnarök™"), "ragnarok");
    assert_eq!(normalize_theme_text("DOOM (2016)"), "doom 2016");
    assert_eq!(
        normalize_theme_text("Assassin's Creed IV: Black Flag"),
        "assassins creed iv black flag"
    );
}

#[test]
fn theme_accepts_exact_official_track() {
    let score = validate_theme_candidate(
        "The Witcher 3: Wild Hunt",
        "The Witcher 3: Wild Hunt — Official Soundtrack",
        "CD PROJEKT RED",
        Some(245.0),
    );
    assert!(score.is_some_and(|score| score >= THEME_MIN_CONFIDENCE));
}

#[test]
fn theme_strips_marketing_editions() {
    assert!(
        validate_theme_candidate(
            "Elden Ring Deluxe Edition",
            "Elden Ring OST",
            "Bandai Namco",
            Some(180.0),
        )
        .is_some()
    );
}

#[test]
fn theme_rejects_partial_or_extended_title_collisions() {
    assert!(
        validate_theme_candidate("DOOM", "DOOM Eternal OST", "Bethesda", Some(200.0)).is_none()
    );
    assert!(
        validate_theme_candidate("DOOM Eternal", "DOOM OST", "Bethesda", Some(200.0)).is_none()
    );
    assert!(
        validate_theme_candidate("DOOM", "DOOM (2016) OST", "Bethesda", Some(200.0)).is_none()
    );
}

#[test]
fn theme_rejects_covers_remixes_and_trailers() {
    for title in [
        "DOOM OST (Piano Cover)",
        "DOOM OST Nightcore Remix",
        "DOOM OST - Gameplay Trailer",
    ] {
        assert!(
            validate_theme_candidate("DOOM", title, "Some Channel", Some(180.0)).is_none(),
            "{title}"
        );
    }
}

#[test]
fn theme_rejects_without_official_marker_or_with_bad_duration() {
    assert!(validate_theme_candidate("DOOM", "DOOM Theme", "Official", Some(180.0)).is_none());
    assert!(validate_theme_candidate("DOOM", "DOOM OST", "Official", Some(12.0)).is_none());
    assert!(validate_theme_candidate("DOOM", "DOOM OST", "Official", Some(601.0)).is_none());
    assert!(validate_theme_candidate("DOOM", "DOOM OST", "Official", None).is_none());
}

#[test]
fn theme_rejects_ambiguous_duplicates() {
    let candidates = vec![
        ThemeCandidate {
            video_id: "a".into(),
            title: "DOOM OST".into(),
            channel: "Topic".into(),
            duration: Some(200.0),
            source_url: "a".into(),
            score: 0,
        },
        ThemeCandidate {
            video_id: "b".into(),
            title: "DOOM OST".into(),
            channel: "Topic".into(),
            duration: Some(200.0),
            source_url: "b".into(),
            score: 0,
        },
    ];
    assert!(pick_best_theme("DOOM", &candidates).is_err());
}

#[test]
fn theme_picks_unique_high_confidence_result() {
    let candidates = vec![
        ThemeCandidate {
            video_id: "a".into(),
            title: "DOOM OST".into(),
            channel: "Bethesda Softworks".into(),
            duration: Some(200.0),
            source_url: "a".into(),
            score: 0,
        },
        ThemeCandidate {
            video_id: "b".into(),
            title: "DOOM OST (Piano Cover)".into(),
            channel: "Piano Covers".into(),
            duration: Some(200.0),
            source_url: "b".into(),
            score: 0,
        },
    ];
    let picked = pick_best_theme("DOOM", &candidates).expect("unique result");
    assert_eq!(picked.video_id, "a");
}

#[test]
fn skips_installers_and_crash_helpers_when_scanning() {
    let root = std::env::temp_dir().join(format!("ps4-launcher-scan-{}", Uuid::new_v4()));
    fs::create_dir_all(root.join("bin").join("deep").join("deeper")).unwrap();
    for name in [
        "Game.exe",
        "unins000.exe",
        "UnityCrashHandler64.exe",
        "REDprelauncher.exe",
    ] {
        fs::write(root.join(name), b"x").unwrap();
    }
    fs::write(root.join("bin").join("Helper.exe"), b"x").unwrap();
    fs::write(
        root.join("bin")
            .join("deep")
            .join("deeper")
            .join("Hidden.exe"),
        b"x",
    )
    .unwrap();

    let names: Vec<String> = scan_game_executables(&root)
        .iter()
        .filter_map(|path| path.file_name())
        .map(|name| name.to_string_lossy().to_string())
        .collect();
    assert!(names.iter().any(|name| name == "Game.exe"));
    assert!(names.iter().any(|name| name == "Helper.exe"));
    assert!(!names.iter().any(|name| name.starts_with("unins")));
    assert!(!names.iter().any(|name| name.contains("CrashHandler")));
    assert!(!names.iter().any(|name| name.starts_with("REDprelauncher")));
    // Quatrième niveau : hors du périmètre de recherche.
    assert!(!names.iter().any(|name| name == "Hidden.exe"));
    fs::remove_dir_all(&root).unwrap();
}

/// Vérifie la fenêtre de grâce et la durée créditée d'une session courte.
/// Volontairement ignoré : il dure le temps réel d'une session (≈15 s).
/// `cargo test short_direct_session -- --ignored`
#[cfg(unix)]
#[test]
#[ignore = "dure une quinzaine de secondes en temps réel"]
fn short_direct_session_stops_after_the_grace_window() {
    let root = std::env::temp_dir().join(format!("ps4-launcher-short-{}", Uuid::new_v4()));
    fs::create_dir_all(&root).unwrap();
    let plan = LaunchPlan {
        program: root.join("Game"),
        args: Vec::new(),
        workdir: root.clone(),
        root,
        names: HashSet::new(),
        indirect: false,
    };
    let started = Instant::now();
    let mut child = std::process::Command::new("/bin/sh")
        .arg("-c")
        .arg("exec sleep 2")
        .spawn()
        .unwrap();
    let pid = child.id();
    let child_exited = Arc::new(AtomicBool::new(false));
    let fast_failure = Arc::new(AtomicBool::new(false));
    let exit_code = Arc::new(Mutex::new(None));
    let exit_at = Arc::new(Mutex::new(None));
    {
        let child_exited = child_exited.clone();
        let exit_code = exit_code.clone();
        let exit_at = exit_at.clone();
        std::thread::spawn(move || {
            let status = child.wait();
            *exit_code.lock().unwrap() = status.ok().and_then(|status| status.code());
            *exit_at.lock().unwrap() = Some(Instant::now());
            child_exited.store(true, Ordering::Relaxed);
        });
    }

    let stop_requested = AtomicBool::new(false);
    let (elapsed, code) = monitor_game_session(
        &plan,
        pid,
        &child_exited,
        &fast_failure,
        &exit_code,
        &exit_at,
        started,
        &stop_requested,
    );
    assert_eq!(code, Some(0));
    assert!(
        elapsed.as_secs() >= 1 && elapsed.as_secs() <= 3,
        "durée inattendue: {elapsed:?}"
    );
    assert!(
        started.elapsed() < Duration::from_secs(30),
        "attente trop longue: {:?}",
        started.elapsed()
    );
}

#[cfg(unix)]
#[test]
fn finds_a_running_game_process_by_executable_name() {
    let root = std::env::temp_dir().join(format!("ps4-launcher-session-{}", Uuid::new_v4()));
    fs::create_dir_all(&root).unwrap();
    // Le nom est celui du vrai processus : `sleep`, lancé hors du dossier
    // du jeu, ne peut être reconnu que par son nom.
    let mut child = std::process::Command::new("/bin/sh")
        .arg("-c")
        .arg("exec sleep 30")
        .current_dir(&root)
        .spawn()
        .unwrap();
    std::thread::sleep(Duration::from_millis(800));

    let mut names = HashSet::new();
    names.insert("sleep".to_string());
    let plan = LaunchPlan {
        program: PathBuf::from("/bin/sh"),
        args: Vec::new(),
        workdir: root.clone(),
        root,
        names,
        indirect: false,
    };

    // PID 0 : session adoptée, aucune reconnaissance par PID possible.
    let mut system = System::new();
    assert!(find_game_process(&mut system, &plan, 0));

    let _ = child.kill();
    let _ = child.wait();
}

#[test]
fn treats_every_installer_helper_as_utility() {
    assert!(is_utility_executable("unins000.exe"));
    assert!(is_utility_executable("VC_redist.x64.exe"));
    assert!(is_utility_executable("dxsetup.exe"));
    assert!(is_utility_executable("REDprelauncher.exe"));
    assert!(!is_utility_executable("GTA5.exe"));
}

#[test]
fn resolves_url_shortcuts_to_local_targets() {
    let root = std::env::temp_dir().join(format!("ps4-launcher-url-{}", Uuid::new_v4()));
    fs::create_dir_all(&root).unwrap();
    let target = root.join("Game.exe");
    fs::write(&target, b"x").unwrap();
    let shortcut = root.join("Game.url");
    fs::write(
        &shortcut,
        format!("[InternetShortcut]\nURL={}\n", target.display()),
    )
    .unwrap();
    assert_eq!(resolve_shortcut(&shortcut), Some(target));
    // URL distante (Steam) : aucune cible locale à suivre.
    fs::write(
        &shortcut,
        "[InternetShortcut]\nURL=steam://rungameid/730\n",
    )
    .unwrap();
    assert_eq!(resolve_shortcut(&shortcut), None);
    fs::remove_dir_all(&root).unwrap();
}

fn test_game(id: &str, title: &str, playtime_seconds: u64) -> Game {
    Game {
        id: id.to_string(),
        title: title.to_string(),
        exe_path: format!("/games/{id}/Game.exe"),
        steam_appid: None,
        cover_url: None,
        bg_url: None,
        splash_url: None,
        splash_checked: false,
        last_played: None,
        playtime_seconds,
        launch_options: String::new(),
        pinned: false,
        theme_audio_path: None,
    }
}

#[test]
fn launch_plan_runs_the_executable_from_its_own_folder() {
    let root = temp_data_dir("launch-plan");
    let exe = root.join("Game.exe");
    fs::write(&exe, b"x").unwrap();
    let plan = LaunchPlan::build(&exe, &["-windowed".to_string(), "Mods perso".to_string()]);

    assert_eq!(plan.program, exe);
    assert_eq!(plan.workdir, root);
    assert_eq!(plan.root, root);
    assert_eq!(plan.args, vec!["-windowed", "Mods perso"]);
    assert!(plan.names.contains("game.exe"));
    assert!(!plan.indirect);
    assert!(path_is_inside(&plan.program, &plan.root));
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn launch_plan_resolves_a_url_shortcut_to_the_target_folder() {
    let base = temp_data_dir("launch-plan-url");
    let install = base.join("Game");
    fs::create_dir_all(&install).unwrap();
    let target = install.join("Game.exe");
    fs::write(&target, b"x").unwrap();
    let shortcut = base.join("Game.url");
    fs::write(
        &shortcut,
        format!("[InternetShortcut]\nURL={}\n", target.display()),
    )
    .unwrap();

    let plan = LaunchPlan::build(&shortcut, &[]);
    // Windows passe par le shell (`start`), macOS par LaunchServices (`open`),
    // les autres systèmes exécutent le raccourci résolu.
    if cfg!(target_os = "windows") {
        assert_eq!(plan.program, PathBuf::from("cmd"));
        assert_eq!(
            plan.args,
            vec![
                "/C".to_string(),
                "start".to_string(),
                String::new(),
                shortcut.to_string_lossy().to_string(),
            ]
        );
        assert!(plan.indirect);
    } else if cfg!(target_os = "macos") {
        assert_eq!(plan.program, PathBuf::from("open"));
        assert_eq!(plan.args, vec![shortcut.to_string_lossy().to_string()]);
        assert!(plan.indirect);
    } else {
        assert_eq!(plan.program, shortcut);
        assert!(!plan.indirect);
    }
    assert_eq!(plan.workdir, base);
    assert_eq!(plan.root, install);
    // La cible résolue donne le nom de l'exécutable à surveiller.
    assert!(plan.names.contains("game.exe"));
    assert!(path_is_inside(&plan.root, &plan.workdir));
    let _ = fs::remove_dir_all(&base);
}

#[test]
fn credits_session_playtime_without_overflow_and_updates_last_played() {
    let mut games = vec![test_game("a", "Alpha", 120), test_game("b", "Beta", 0)];

    assert_eq!(
        credit_session_playtime(&mut games, "a", 90, 1_700_000_000_000),
        Some((210, 1_700_000_000_000))
    );
    assert_eq!(games[0].playtime_seconds, 210);
    assert_eq!(games[0].last_played, Some(1_700_000_000_000));
    // Les autres jeux ne bougent pas.
    assert_eq!(games[1].playtime_seconds, 0);
    assert_eq!(games[1].last_played, None);

    // Un identifiant inconnu n'écrit rien.
    assert_eq!(credit_session_playtime(&mut games, "absent", 90, 1), None);

    // Débordement impossible : la durée est saturée.
    games[0].playtime_seconds = u64::MAX - 2;
    assert_eq!(
        credit_session_playtime(&mut games, "a", 10, 2),
        Some((u64::MAX, 2))
    );
    assert_eq!(games[0].playtime_seconds, u64::MAX);
}

#[test]
fn session_crash_detection_respects_window_and_exit_code() {
    assert!(session_crashed(Duration::from_secs(1), Some(1)));
    assert!(session_crashed(Duration::ZERO, Some(42)));
    assert!(!session_crashed(Duration::from_secs(1), Some(0)));
    assert!(!session_crashed(Duration::from_secs(1), None));
    // Code non nul mais après la fenêtre de démarrage : sortie normale.
    assert!(!session_crashed(CRASH_WINDOW, Some(1)));
    assert!(!session_crashed(CRASH_WINDOW + Duration::from_secs(1), Some(1)));
}

#[test]
fn library_round_trip_recovers_after_corrupt_file() {
    let dir = temp_data_dir("library-recovery");
    let path = dir.join("games.json");
    let first = vec![
        test_game("a", "Alpha", 120),
        test_game("b", "Beta", 0),
    ];
    let mut second = first.clone();
    second[0].playtime_seconds = 300;
    second[1].playtime_seconds = 60;

    save_json_atomic(&path, &serde_json::to_string(&first).unwrap()).unwrap();
    save_json_atomic(&path, &serde_json::to_string(&second).unwrap()).unwrap();

    // Coupure pendant l'écriture : le fichier principal est tronqué.
    fs::write(&path, r#"[{"id":"a","title":"Alph"#).unwrap();
    let recovered: Vec<Game> = load_json_with_backup(&path)
        .unwrap()
        .expect("la copie de secours doit être relue");
    assert_eq!(recovered.len(), 2);
    assert_eq!(recovered[0].id, "a");
    assert_eq!(recovered[0].title, "Alpha");
    assert_eq!(recovered[0].playtime_seconds, 120);
    assert_eq!(recovered[1].title, "Beta");

    // Le fichier principal est réparé et relu sans repli.
    let repaired: Vec<Game> = load_json_with_backup(&path).unwrap().unwrap();
    assert_eq!(repaired[0].title, "Alpha");
    assert_eq!(repaired[1].title, "Beta");

    // Principal et secours abîmés ensemble : l'erreur remonte, rien n'est inventé.
    fs::write(&path, "{abîmé").unwrap();
    fs::write(path_with_suffix(&path, ".bak"), "{abîmé aussi").unwrap();
    assert!(load_json_with_backup::<Vec<Game>>(&path).is_err());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn monitor_credits_active_session_until_stop_is_requested() {
    let root = temp_data_dir("monitor-stop");
    let plan = LaunchPlan {
        program: root.join("Game.exe"),
        args: Vec::new(),
        workdir: root.clone(),
        root,
        names: HashSet::from(["ps4-launcher-test-game-absent.exe".to_string()]),
        indirect: false,
    };
    let started = Instant::now();
    let child_exited = AtomicBool::new(false);
    let fast_failure = AtomicBool::new(false);
    let exit_code = Mutex::new(None);
    let exit_at = Mutex::new(None);
    let stop_requested = Arc::new(AtomicBool::new(false));
    {
        let stop_requested = stop_requested.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            stop_requested.store(true, Ordering::SeqCst);
        });
    }

    let (elapsed, code) = monitor_game_session_with_interval(
        &plan,
        424_242,
        &child_exited,
        &fast_failure,
        &exit_code,
        &exit_at,
        started,
        &stop_requested,
        Duration::from_millis(10),
    );
    assert_eq!(code, None);
    assert!(
        elapsed >= Duration::from_millis(60) && elapsed < Duration::from_secs(3),
        "durée inattendue: {elapsed:?}"
    );
    assert!(
        started.elapsed() < Duration::from_secs(3),
        "la surveillance devait rendre la main vite: {:?}",
        started.elapsed()
    );
}

#[test]
fn monitor_credits_only_the_short_failed_launch_duration() {
    let root = temp_data_dir("monitor-fast-failure");
    let plan = LaunchPlan {
        program: root.join("Game.exe"),
        args: Vec::new(),
        workdir: root.clone(),
        root,
        names: HashSet::from(["ps4-launcher-test-game-absent.exe".to_string()]),
        indirect: false,
    };
    let started = Instant::now();
    let child_exited = AtomicBool::new(true);
    let fast_failure = AtomicBool::new(true);
    let exit_code = Mutex::new(Some(1));
    let exit_at = Mutex::new(Some(started + Duration::from_millis(1_500)));
    let stop_requested = AtomicBool::new(false);

    let before = Instant::now();
    let (elapsed, code) = monitor_game_session_with_interval(
        &plan,
        424_242,
        &child_exited,
        &fast_failure,
        &exit_code,
        &exit_at,
        started,
        &stop_requested,
        Duration::from_millis(10),
    );
    assert_eq!(code, Some(1));
    assert_eq!(elapsed, Duration::from_millis(1_500));
    assert!(session_crashed(elapsed, code));
    assert!(
        before.elapsed() < Duration::from_secs(2),
        "échec rapide non détecté immédiatement: {:?}",
        before.elapsed()
    );
}

#[test]
fn prepare_launch_dates_the_game_and_moves_it_first() {
    let mut games = vec![
        test_game("a", "Alpha", 10),
        test_game("b", "Beta", 20),
        test_game("c", "Gamma", 30),
    ];
    games[1].launch_options = "-dx11 -mod-dir \"Mods perso\"".to_string();

    let prepared = prepare_launch(&mut games, "b", 1_700_000_000_000).unwrap();
    assert_eq!(prepared.title, "Beta");
    assert_eq!(prepared.exe, PathBuf::from("/games/b/Game.exe"));
    assert_eq!(prepared.args, vec!["-dx11", "-mod-dir", "Mods perso"]);
    assert_eq!(
        games.iter().map(|game| game.id.as_str()).collect::<Vec<_>>(),
        vec!["b", "a", "c"]
    );
    assert_eq!(games[0].last_played, Some(1_700_000_000_000));
    assert_eq!(games[1].last_played, None);
    assert_eq!(games[2].last_played, None);

    // Déjà en tête : pas de réordonnancement, seule la date change.
    let prepared = prepare_launch(&mut games, "b", 1_700_000_000_999).unwrap();
    assert_eq!(prepared.title, "Beta");
    assert_eq!(
        games.iter().map(|game| game.id.as_str()).collect::<Vec<_>>(),
        vec!["b", "a", "c"]
    );
    assert_eq!(games[0].last_played, Some(1_700_000_000_999));

    // Identifiant inconnu : erreur claire, bibliothèque intacte.
    let error = prepare_launch(&mut games, "absent", 5).unwrap_err();
    assert_eq!(error, "jeu introuvable: absent");
    assert_eq!(games.len(), 3);
}
