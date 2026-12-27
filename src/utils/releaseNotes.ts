/**
 * Notes de mise à jour affichées une fois au lancement, après l'installation
 * d'une nouvelle version. La version courante vient de package.json : ajouter
 * une entrée à RELEASE_NOTES à chaque nouvelle version publiée.
 */

import packageJson from "../../package.json";

export interface ReleaseNote {
  /** Version concernée, au format de package.json (ex. « 1.0.4 »). */
  version: string;
  /** Points clés présentés dans la note de mise à jour. */
  highlights: string[];
}

/** Version de l'application, lue dans package.json au moment du build. */
export const APP_VERSION: string = packageJson.version;

/** Clé localStorage de la dernière version dont la note a été vue. */
export const UPDATE_NOTE_STORAGE_KEY = "pulseps4:update-note-seen";

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: "1.1.1",
    highlights: [
      "DS4Windows : nouveau réglage « Lancer DS4Windows avec PulsePS4 » dans l'écran Diagnostic manette (F8). Activé, PulsePS4 ouvre DS4Windows en même temps que lui et l'arrête proprement à sa fermeture (sauf si un jeu tourne encore), pour que les jeux reçoivent une manette Xbox 360.",
      "Le réglage détecte DS4Windows tout seul (ou laisse choisir DS4Windows.exe). Un DS4Windows déjà lancé par l'utilisateur n'est jamais relancé ni arrêté, y compris lors d'une mise à jour de PulsePS4.",
    ],
  },
  {
    version: "1.1.0",
    highlights: [
      "DS4Windows : nouveau réglage « Lancer DS4Windows avec PulsePS4 » dans l'écran Diagnostic manette (F8). Activé, PulsePS4 ouvre DS4Windows en même temps que lui et l'arrête proprement à sa fermeture (sauf si un jeu tourne encore), pour que les jeux reçoivent une manette Xbox 360.",
      "Le réglage détecte DS4Windows tout seul (ou laisse choisir DS4Windows.exe). Un DS4Windows déjà lancé par l'utilisateur n'est jamais relancé ni arrêté, y compris lors d'une mise à jour de PulsePS4.",
      "Correction HidHide : le bouton « Autoriser PulsePS4 dans HidHide » écrivait un nom d'image coupé en deux. Ces entrées invalides empêchaient HidHide Configuration Client de s'ouvrir et PulsePS4 n'était toujours pas reconnu.",
      "Le bouton ajoute maintenant le bon nom et retire les entrées invalides ou en double de la liste HidHide.",
      "Si la liste HidHide contient des entrées invalides, le diagnostic manette (F8) l'indique et propose de la réparer, même quand PulsePS4 n'est pas bloqué.",
    ],
  },
  {
    version: "1.0.9",
    highlights: [
      "Diagnostic manette (F8) : nouveau bouton « Autoriser PulsePS4 dans HidHide » quand HidHide bloque la manette. PulsePS4 s'ajoute tout seul à la liste des applications autorisées du pilote, sans passer par HidHide Configuration Client.",
      "Après l'autorisation, le panneau se met à jour tout seul : la manette est lue dans les secondes qui suivent.",
    ],
  },
  {
    version: "1.0.8",
    highlights: [
      "Diagnostic manette : PulsePS4 détecte HidHide (installé avec DS4Windows), qui peut bloquer la manette avec une erreur d'accès (code 5), et indique comment l'autoriser ou désactiver le masquage.",
      "Le panneau F8 liste les programmes en cours qui gardent parfois la manette (DS4Windows, Steam, navigateurs, superposition NVIDIA…) et dit lequel fermer.",
      "L'accès refusé à la manette s'affiche maintenant dans le résumé du diagnostic.",
    ],
  },
  {
    version: "1.0.7",
    highlights: [
      "Nouvel écran de diagnostic manette : appuie sur F8 pour voir en direct ce que Windows expose, l'état de la lecture Bluetooth et les rapports reçus.",
      "En cas de souci, le panneau indique où ça bloque : manette non vue, accès refusé par un autre programme, calibrage refusé ou rapports illisibles.",
      "Le rapport se copie ou s'enregistre en un clic pour aider au dépannage.",
    ],
  },
  {
    version: "1.0.6",
    highlights: [
      "Le son du launcher est coupé dès le lancement d'un jeu : musique, thème et bruitages restent muets pendant toute la partie, même si tu reviens sur le launcher.",
      "La DualShock 4 native est prioritaire sur la copie de la WebView2 : la connexion Bluetooth est reconnue, la lecture reste stable et la batterie s'affiche.",
    ],
  },
  {
    version: "1.0.5",
    highlights: [
      "DualShock 4 en Bluetooth sous Windows : la batterie s'affiche maintenant dans le launcher, comme en USB.",
      "Dès l'ouverture de la manette, le launcher demande les rapports complets : boutons, sticks et batterie arrivent ensemble.",
    ],
  },
  {
    version: "1.0.4",
    highlights: [
      "DualShock 4 : la manette est maintenant lue directement sous Windows, sans DS4Windows (USB, Bluetooth et adaptateur sans fil).",
      "Le niveau de batterie de la DualShock 4 s'affiche dans le launcher.",
      "La lecture de la manette s'arrête quand un jeu est lancé ou quand le launcher est en arrière-plan.",
    ],
  },
  {
    version: "1.0.3",
    highlights: [
      "Une note de mise à jour s'affiche au lancement après chaque nouvelle version.",
      "Écran Trophées : le cadre blanc est corrigé pendant le chargement et la dernière ligne n'est plus coupée.",
      "Accueil réorganisé en composants plus légers, pour une navigation plus stable.",
      "Contrôles automatiques renforcés avant chaque publication : lint, tests frontend et tests Rust.",
      "Licence MIT et mentions légales ajoutées au projet.",
    ],
  },
];

/** Note correspondant à une version, ou null si aucune note n'est définie. */
export function getReleaseNote(version: string): ReleaseNote | null {
  return RELEASE_NOTES.find((note) => note.version === version) ?? null;
}

/** Vrai si la note de cette version a déjà été vue sur cet appareil. */
export function hasSeenUpdateNote(version: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(UPDATE_NOTE_STORAGE_KEY) === version;
  } catch {
    return false;
  }
}

/** Mémorise la version dont la note a été vue (localStorage si disponible). */
export function markUpdateNoteSeen(version: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(UPDATE_NOTE_STORAGE_KEY, version);
  } catch {
    // localStorage indisponible : la note reviendra au prochain lancement.
  }
}
