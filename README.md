# 🎮 PulsePS4 (Tutorial in English below🇬🇧)

Un launcher de jeux PC moderne, fluide et ultra-léger développé avec **Tauri v2**, **Rust** et **React**, reproduisant fidèlement l'interface dynamique **Orbis OS** de la PlayStation 4.

---

## 📥 Téléchargement (Download)
Vous ne souhaitez pas compiler le code ? Téléchargez directement la dernière version :
* **[👉 Télécharger l'installateur Windows (.exe)](https://github.com/traxqlf/ps4-launcher/releases/latest)** *(Ou récupérez la dernière build dans l'onglet [Actions](https://github.com/traxqlf/ps4-launcher/actions))*

## ⚠️ Note importante
Si Windows SmartScreen affiche un avertissement lors de l'ouverture de l'application :
1. Cliquez sur **Informations complémentaires** dans la fenêtre bleue.
2. Cliquez ensuite sur **Exécuter quand même** pour démarrer le launcher.
*(Cette manipulation n'est à faire qu'au tout premier lancement, l'exécutable n'étant pas signé numériquement).*

---

## ⚖️ Licence et actifs tiers

Le code de PulsePS4 est publié sous **licence MIT** (voir `LICENSE`).

Ce projet n'est **pas affilié à Sony Interactive Entertainment**. « PlayStation », « PS4 » et « PlayStation Store » sont des marques déposées de Sony.

Les fichiers de `public/` ne sont pas couverts par la MIT : la police **SST**, les **sons** du système PS4, les **icônes de boutons** et les **visuels** PS4 restent la propriété de Sony. Ils sont présents ici pour un usage personnel de reproduction d'interface.

Avant une distribution publique du dépôt ou d'un exécutable, remplacez ces fichiers par des équivalents libres (police sous SIL OFL, sons et icônes créés par vous) ou retirez-les. La licence MIT ne couvre que le code.

## ✨ Fonctionnalités
* 🌟 Interface dynamique **Orbis OS** authentique avec fond animé *Flow*, typographie officielle **SST** et sons système PS4.
* 🎮 Navigation **100 % manette** (DualShock 4, DualSense, Xbox) avec vibrations haptiques, niveau de batterie et clavier virtuel intégré.
* 🔍 Détection automatique des jeux installés (**Steam**, **Epic Games**, **GOG**) avec récupération des jaquettes HD et musiques de thème.
* 🏆 Système de trophées intégré (avec gestion des trophées masqués) et notifications système en jeu.
* 🍃 Ultra-léger : mise en veille automatique du moteur audio, des animations et de la manette dès qu'un jeu est lancé (`0 %` de CPU/GPU en arrière-plan).

## 🛠️ Prérequis (Pour les développeurs)
Pour compiler et exécuter ce projet depuis le code source :
* **Node.js** (v20 ou version supérieure).
* **Rust** (`rustup` et Cargo).
* **Windows** : Microsoft Visual Studio C++ Build Tools & WebView2.
* **macOS** *(tests de développement)* : Xcode Command Line Tools.

## 🚀 Installation & Utilisation (Via le code source)

1. **Cloner le dépôt sur votre machine :**
   ```bash
   git clone https://github.com/traxqlf/ps4-launcher.git
   cd ps4-launcher
   ```

2. **Installer les dépendances et lancer en mode développement :**
   ```bash
   npm install
   npm run tauri dev
   ```

3. **Compiler l'exécutable final (`.exe` / `.app`) :**
   ```bash
   npm run tauri build
   ```

<br>
<br>



## 🎵 Musiques de thème (yt-dlp)

Les musiques de thème sont téléchargées par **yt-dlp**, figé dans le launcher. Quand YouTube change ses pages, cette version peut cesser de fonctionner. Le launcher affiche alors une notification : **« Musiques de thème indisponibles — mettez PulsePS4 à jour »**.

Tout se règle dans `src-tauri/src/lib.rs`, au-dessus de `fn yt_dlp_name` :

1. Choisir un tag sur [yt-dlp releases](https://github.com/yt-dlp/yt-dlp/releases).
2. Télécharger le fichier `SHA2-256SUMS` de ce tag : il contient les empreintes.
3. Remplacer `YT_DLP_VERSION`, les trois `YT_DLP_DOWNLOAD_URL` et les trois `YT_DLP_SHA256` (Windows, macOS, Linux).
4. Lancer `cargo test` dans `src-tauri` : le test `pinned_yt_dlp_constants_are_consistent` vérifie la cohérence du tag, des URL et des empreintes.

<br>
<br>



# 🎮 PulsePS4 (English🇬🇧)

A modern, smooth, and ultra-lightweight PC game launcher built with **Tauri v2**, **Rust**, and **React**, faithfully recreating the PlayStation 4 **Orbis OS** dynamic menu.

---

## 📥 Download
Don't want to compile the code? Download the latest release directly:
* **[👉 Download Windows Installer (.exe)](https://github.com/traxqlf/ps4-launcher/releases/latest)** *(Or grab the latest build from the [Actions](https://github.com/traxqlf/ps4-launcher/actions) tab)*

## ⚠️ Important Note (Windows Security)
If Windows SmartScreen blocks the app from opening:
1. Click **More info** on the warning popup.
2. Click **Run anyway** to launch the application.
*(You only need to do this the very first time you run the app).*

---

## ⚖️ License and third-party assets

The PulsePS4 code is released under the **MIT license** (see `LICENSE`).

This project is **not affiliated with Sony Interactive Entertainment**. "PlayStation", "PS4" and "PlayStation Store" are trademarks of Sony.

The files in `public/` are not covered by the MIT license: the **SST** font, the PS4 **sounds**, the **button icons** and the PS4 **artwork** stay Sony property. They are present here to reproduce the interface for personal use.

Before publishing the repository or an executable, replace these files with free equivalents (an SIL OFL font, sounds and icons you made) or remove them. The MIT license covers the code only.

## ✨ Features
* 🌟 Authentic **Orbis OS** dynamic interface featuring the animated *Flow* background, official **SST** typography, and PS4 system sound effects.
* 🎮 **100% Controller navigation** (DualShock 4, DualSense, Xbox) with haptic feedback, battery indicator, and built-in on-screen keyboard.
* 🔍 Automatic detection of installed PC games (**Steam**, **Epic Games**, **GOG**) with HD artwork and theme music fetching.
* 🏆 Built-in trophy viewer (including hidden trophies) and authentic system toast notifications.
* 🍃 Featherlight footprint: automatically suspends audio, animations, and controller polling while playing (`0%` background CPU/GPU usage).

## 🛠️ Prerequisites (For Developers)
To build and run this project from the source code, you will need:
* **Node.js** (v20 or newer).
* **Rust** (`rustup` and Cargo).
* **Windows**: Microsoft Visual Studio C++ Build Tools & WebView2.
* **macOS** *(development testing)*: Xcode Command Line Tools.

## 🚀 Installation & Usage (From Source Code)

1. **Clone the repository to your machine:**
   ```bash
   git clone https://github.com/traxqlf/ps4-launcher.git
   cd ps4-launcher
   ```

2. **Install dependencies and run in development mode:**
   ```bash
   npm install
   npm run tauri dev
   ```

3. **Build the production executable (`.exe` / `.app`):**
   ```bash
   npm run tauri build
   ```

## 🎵 Theme music (yt-dlp)

Theme music is downloaded by **yt-dlp**, pinned inside the launcher. YouTube changes can break that version. The launcher then shows a notification: **"Theme music unavailable — update PulsePS4"**.

Everything lives in `src-tauri/src/lib.rs`, above `fn yt_dlp_name`:

1. Pick a tag on [yt-dlp releases](https://github.com/yt-dlp/yt-dlp/releases).
2. Download the `SHA2-256SUMS` file of that tag: it holds the hashes.
3. Replace `YT_DLP_VERSION`, the three `YT_DLP_DOWNLOAD_URL` and the three `YT_DLP_SHA256` (Windows, macOS, Linux).
4. Run `cargo test` in `src-tauri`: `pinned_yt_dlp_constants_are_consistent` checks the tag, the URLs and the hashes.

