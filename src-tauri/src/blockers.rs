/* Programmes en cours connus pour pouvoir garder la manette ouverte en
   exclusif (DS4Windows, Steam, navigateurs…). L'écran de diagnostic les
   montre pour dire quoi fermer quand Windows refuse l'accès à la manette.
   Liste relue au plus toutes les 3 s, seulement quand l'écran F8 est ouvert. */

#[cfg(target_os = "windows")]
use std::sync::Mutex;
#[cfg(target_os = "windows")]
use std::time::{Duration, Instant};

/// Programme en cours d'exécution connu pour pouvoir garder la manette
/// ouverte en exclusif, vu par l'écran de diagnostic.
#[derive(Clone, Debug, serde::Serialize)]
pub struct BlockerProgram {
    pub name: String,
    pub pid: u32,
    pub label: String,
    pub hint: String,
    pub priority: u8,
}

/// Règle de détection d'un logiciel : préfixe (ou nom exact) du nom
/// d'exécutable en minuscules, libellé affiché, conseil et priorité
/// (0 = logiciel de manette à fermer en premier, 1 = Steam, 2 = autre
/// application qui garde parfois la manette ouverte).
#[cfg(any(target_os = "windows", test))]
struct Rule {
    pattern: &'static str,
    exact: bool,
    label: &'static str,
    hint: &'static str,
    priority: u8,
}

#[cfg(any(target_os = "windows", test))]
const fn prefix(
    pattern: &'static str,
    label: &'static str,
    hint: &'static str,
    priority: u8,
) -> Rule {
    Rule {
        pattern,
        exact: false,
        label,
        hint,
        priority,
    }
}

#[cfg(any(target_os = "windows", test))]
const fn exact(
    pattern: &'static str,
    label: &'static str,
    hint: &'static str,
    priority: u8,
) -> Rule {
    Rule {
        pattern,
        exact: true,
        label,
        hint,
        priority,
    }
}

#[cfg(any(target_os = "windows", test))]
const BROWSER_HINT: &str =
    "Ce navigateur peut garder la manette ouverte. Ferme-le (icônes de notification comprises).";

#[cfg(any(target_os = "windows", test))]
const STEAM_HINT: &str =
    "Steam Input peut garder la manette. Ferme Steam (icône de notification, clic droit puis Quitter) ou désactive la prise en charge des manettes PlayStation (Paramètres, Manette).";

#[cfg(any(target_os = "windows", test))]
const NVIDIA_HINT: &str =
    "La superposition en jeu NVIDIA peut garder la manette. Ferme l'application NVIDIA ou désactive la superposition en jeu (Alt+Z).";

#[cfg(any(target_os = "windows", test))]
const DSX_HINT: &str = "Peut garder la manette pour l'émuler. Ferme DSX : la lecture reprend seule.";

#[cfg(any(target_os = "windows", test))]
const SCP_HINT: &str = "Peut garder la manette pour l'émuler. Ferme le serveur SCP.";

#[cfg(any(target_os = "windows", test))]
const UBISOFT_HINT: &str = "Le client Ubisoft peut garder la manette ouverte. Ferme-le.";

#[cfg(any(target_os = "windows", test))]
const RULES: &[Rule] = &[
    // Logiciels qui lisent la manette pour la remapper ou l'émuler.
    prefix(
        "ds4win",
        "DS4Windows",
        "Garde la manette en exclusif. Quitte-le entièrement (icône de notification, clic droit puis Quitter) : la lecture reprend seule.",
        0,
    ),
    prefix("dualsensex", "DSX (DualSenseX)", DSX_HINT, 0),
    prefix("dsx", "DSX (DualSenseX)", DSX_HINT, 0),
    prefix(
        "rewasd",
        "reWASD",
        "Garde la manette pour la remapper. Quitte reWASD et son service : la lecture reprend seule.",
        0,
    ),
    prefix(
        "playstationaccessories",
        "PlayStation Accessories",
        "L'application Sony peut garder la manette. Ferme-la : la lecture reprend seule.",
        0,
    ),
    prefix(
        "playstation accessories",
        "PlayStation Accessories",
        "L'application Sony peut garder la manette. Ferme-la : la lecture reprend seule.",
        0,
    ),
    prefix(
        "joytokey",
        "JoyToKey",
        "Peut garder la manette pour la remapper. Ferme JoyToKey.",
        0,
    ),
    prefix(
        "x360ce",
        "x360ce",
        "Peut garder la manette pour l'émuler. Ferme x360ce.",
        0,
    ),
    prefix(
        "xoutput",
        "XOutput",
        "Peut garder la manette pour l'émuler. Ferme XOutput.",
        0,
    ),
    prefix(
        "inputmapper",
        "InputMapper",
        "Garde la manette en exclusif. Ferme InputMapper.",
        0,
    ),
    prefix("scpserver", "SCP Toolkit", SCP_HINT, 0),
    prefix("scptoolkit", "SCP Toolkit", SCP_HINT, 0),
    prefix("scpdriver", "SCP Toolkit", SCP_HINT, 0),
    prefix(
        "antimicro",
        "AntiMicroX",
        "Peut garder la manette pour la remapper. Ferme AntiMicroX.",
        0,
    ),
    prefix(
        "pureds4",
        "PureDS4",
        "Garde la manette en exclusif. Quitte PureDS4 : la lecture reprend seule.",
        0,
    ),
    prefix(
        "dualsenseclient",
        "DualSense Client",
        "Peut garder la manette. Ferme DualSense Client : la lecture reprend seule.",
        0,
    ),
    // Steam ouvre la manette pour Steam Input.
    prefix("steam", "Steam", STEAM_HINT, 1),
    prefix("gameoverlayui", "Steam", STEAM_HINT, 1),
    // Applications qui gardent parfois une manette ouverte en arrière-plan.
    exact("chrome", "Google Chrome", BROWSER_HINT, 2),
    exact("msedge", "Microsoft Edge", BROWSER_HINT, 2),
    exact("opera", "Opera", BROWSER_HINT, 2),
    exact("brave", "Brave", BROWSER_HINT, 2),
    exact("vivaldi", "Vivaldi", BROWSER_HINT, 2),
    exact("firefox", "Firefox", BROWSER_HINT, 2),
    prefix("nvidia share", "NVIDIA (superposition en jeu)", NVIDIA_HINT, 2),
    prefix(
        "nvidia overlay",
        "NVIDIA (superposition en jeu)",
        NVIDIA_HINT,
        2,
    ),
    prefix("nvidia app", "NVIDIA (superposition en jeu)", NVIDIA_HINT, 2),
    prefix(
        "geforce experience",
        "NVIDIA (superposition en jeu)",
        NVIDIA_HINT,
        2,
    ),
    prefix(
        "gamebar",
        "Xbox Game Bar",
        "La barre de jeu Xbox peut garder la manette. Ferme GameBar.exe (Gestionnaire des tâches) ou désactive la barre de jeu Xbox.",
        2,
    ),
    exact("ubisoftconnect", "Ubisoft Connect", UBISOFT_HINT, 2),
    exact("upc", "Ubisoft Connect", UBISOFT_HINT, 2),
    exact("uplay", "Ubisoft Connect", UBISOFT_HINT, 2),
    prefix(
        "winstore",
        "Microsoft Store",
        "L'application Microsoft Store peut garder la manette ouverte. Ferme-la (Gestionnaire des tâches).",
        2,
    ),
    prefix(
        "remoteplay",
        "PS Remote Play",
        "Le client PS Remote Play peut garder la manette ouverte. Ferme-le.",
        2,
    ),
];

/// Règle correspondant à un nom d'exécutable, si le programme est connu pour
/// pouvoir garder la manette. `None` pour un processus ordinaire.
#[cfg(any(target_os = "windows", test))]
pub fn rule_for(process_name: &str) -> Option<(&'static str, &'static str, u8)> {
    let lower = process_name.to_ascii_lowercase();
    let stem = lower.strip_suffix(".exe").unwrap_or(&lower);
    RULES
        .iter()
        .find(|rule| {
            if rule.exact {
                stem == rule.pattern
            } else {
                stem.starts_with(rule.pattern)
            }
        })
        .map(|rule| (rule.label, rule.hint, rule.priority))
}

#[cfg(target_os = "windows")]
static CACHE: Mutex<Option<(Instant, Vec<BlockerProgram>)>> = Mutex::new(None);

#[cfg(target_os = "windows")]
const CACHE_TTL: Duration = Duration::from_secs(3);

/// Programmes en cours connus pour pouvoir garder la manette. Mise en cache
/// 3 s : seule la lecture du panneau F8 (4 fois par seconde) l'appelle, et
/// rien ne tourne quand le panneau est fermé ou que la fenêtre est en veille.
#[cfg(target_os = "windows")]
pub fn running() -> Vec<BlockerProgram> {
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
    // Seul le chemin des exécutables est relu, comme pour le suivi des jeux :
    // ni CPU ni mémoire pour l'ensemble de la table des processus.
    let mut system = sysinfo::System::new();
    system.refresh_processes_specifics(
        sysinfo::ProcessesToUpdate::All,
        true,
        sysinfo::ProcessRefreshKind::new().with_exe(sysinfo::UpdateKind::OnlyIfNotSet),
    );
    let mut all: Vec<BlockerProgram> = Vec::new();
    for (pid, process) in system.processes() {
        let name = process.name().to_string_lossy().to_string();
        let Some((label, hint, priority)) = rule_for(&name) else {
            continue;
        };
        all.push(BlockerProgram {
            name,
            pid: pid.as_u32(),
            label: label.to_string(),
            hint: hint.to_string(),
            priority,
        });
    }
    // Un seul représentant par logiciel (le processus principal a le plus
    // petit PID) : Steam, par exemple, lance plusieurs processus.
    all.sort_by_key(|entry| (entry.label.clone(), entry.pid));
    all.dedup_by(|next, kept| next.label == kept.label);
    all.sort_by_key(|entry| (entry.priority, entry.pid));
    let mut guard = match CACHE.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    *guard = Some((Instant::now(), all.clone()));
    all
}

#[cfg(not(target_os = "windows"))]
pub fn running() -> Vec<BlockerProgram> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::rule_for;

    #[test]
    fn known_blocker_programs_are_recognized() {
        let ds4 = rule_for("DS4Windows.exe").expect("DS4Windows");
        assert_eq!(ds4.0, "DS4Windows");
        assert_eq!(ds4.2, 0);
        // Variante du même logiciel : même nom affiché.
        assert_eq!(
            rule_for("DS4Win.exe").map(|rule| rule.0),
            Some("DS4Windows")
        );
        // Tous les processus Steam renvoient vers Steam, en priorité 1.
        for name in ["Steam.exe", "steamwebhelper.exe", "GameOverlayUI.exe"] {
            let rule = rule_for(name).expect("Steam");
            assert_eq!(rule.0, "Steam", "{name}");
            assert_eq!(rule.2, 1, "{name}");
        }
        assert_eq!(
            rule_for("DSX.exe").map(|rule| rule.0),
            Some("DSX (DualSenseX)")
        );
        assert_eq!(
            rule_for("chrome.exe").map(|rule| rule.0),
            Some("Google Chrome")
        );
        assert_eq!(
            rule_for("GameBar.exe").map(|rule| rule.0),
            Some("Xbox Game Bar")
        );
        assert_eq!(
            rule_for("NVIDIA Overlay.exe").map(|rule| rule.0),
            Some("NVIDIA (superposition en jeu)")
        );
        // Un processus ordinaire, ou la WebView de PulsePS4, n'est jamais
        // signalé.
        for name in [
            "explorer.exe",
            "svchost.exe",
            "msedgewebview2.exe",
            "pulseps4.exe",
            "",
        ] {
            assert!(rule_for(name).is_none(), "{name}");
        }
    }
}
