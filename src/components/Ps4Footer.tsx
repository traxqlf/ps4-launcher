/* Pied de page PS4 : rappel des commandes disponibles selon la zone active
   (menu système, tiroir d'informations ou ruban). Purement informatif : aucun
   élément interactif, la navigation clavier / manette reste gérée par Ps4Home
   et les composants de zone. */

import type { RibbonMode } from "./Ps4Ribbon";

interface Ps4FooterProps {
  level: RibbonMode;
  /** Tuile permanente : ni Informations (Bas) ni Options (Triangle). */
  selectedIsPermanent: boolean;
}

// Icônes officielles des boutons PS4, alignées sur la taille du pied de page.
const HINT_ICON =
  "h-[calc(38*var(--u))] w-[calc(38*var(--u))] shrink-0 object-contain";

function Hint({ icon, label }: { icon: string; label: string }) {
  return (
    <span className="ps4-hint">
      <img src={icon} alt="" className={HINT_ICON} />
      {label}
    </span>
  );
}

export function Ps4Footer({ level, selectedIsPermanent }: Ps4FooterProps) {
  return (
    <footer className="ps4-footer">
      <div className="ps4-hints">
        {level === "system" ? (
          <>
            <Hint icon="/buttons/PS4_Cross.png" label="Sélectionner" />
            <Hint icon="/buttons/PS4_Dpad.png" label="Naviguer" />
            <Hint icon="/buttons/PS4_Circle.png" label="Retour" />
          </>
        ) : level === "info" ? (
          <>
            <Hint icon="/buttons/PS4_Cross.png" label="Sélectionner" />
            <Hint icon="/buttons/PS4_Circle.png" label="Retour" />
          </>
        ) : selectedIsPermanent ? (
          <Hint icon="/buttons/PS4_Cross.png" label="Démarrer" />
        ) : (
          <>
            <Hint icon="/buttons/PS4_Cross.png" label="Démarrer" />
            <Hint icon="/buttons/PS4_Dpad_Down.png" label="Informations" />
            <Hint icon="/buttons/PS4_Triangle.png" label="Options" />
          </>
        )}
        <span className="ps4-hint">
          <span className="ps4-ps-button" aria-hidden="true">
            PS
          </span>
          Menu rapide
        </span>
      </div>
    </footer>
  );
}
