export interface GamepadHandlers {
  onLeft?: () => void;
  onRight?: () => void;
  onUp?: () => void;
  onDown?: () => void;
  onConfirm?: () => void;
  onBack?: () => void;
  onOptions?: () => void;
  /** Bouton PS / Home de la manette (standard W3C : bouton 16). */
  onPs?: () => void;
  onSquare?: () => void;
  onL1?: () => void;
  onR1?: () => void;
  onL2?: () => void;
  onR2?: () => void;
}

export type InputMode = "mouse" | "gamepad";

export interface GamepadOptions {
  /**
   * Hook global (App) : suspendu quand une zone locale (menu du haut) prend la
   * main, pour que Croix / Gauche / Droite n'agisse pas aussi sur le ruban.
   */
  suspendable?: boolean;
}
