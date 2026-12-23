import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initNativeGamepad } from "./utils/nativeGamepad";

// Le launcher n'a pas de navigation web : le clic droit reste au jeu.
document.addEventListener("contextmenu", (event) => event.preventDefault());

// Windows 11 : Ctrl+R, Ctrl+Shift+R et F5 rechargeraient la WebView et
// relanceraient le boot du launcher. Ctrl+P et Ctrl+F ouvriraient des boîtes
// de dialogue du navigateur. Aucun de ces raccourcis n'a de sens ici.
window.addEventListener(
  "keydown",
  (event) => {
    const key = event.key.toLowerCase();
    const ctrl = event.ctrlKey || event.metaKey;
    const reload = event.key === "F5" || (ctrl && key === "r");
    const browserDialog = ctrl && (key === "p" || key === "f");
    if (!reload && !browserDialog) return;
    event.preventDefault();
  },
  { capture: true },
);

// Windows : lit la manette PS4 en HID natif, sans DS4Windows.
initNativeGamepad();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
