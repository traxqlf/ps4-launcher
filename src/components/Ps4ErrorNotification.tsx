/* Notification d'erreur PS4, en haut à droite de l'écran.
   L'erreur locale (action en cours) est prioritaire sur l'erreur globale. */

interface Ps4ErrorNotificationProps {
  /** Erreur remontée par App (liste des jeux, lancement…). */
  error: string | null;
  /** Erreur d'une action locale : trophées, jaquette, etc. */
  localError: string | null;
}

export function Ps4ErrorNotification({
  error,
  localError,
}: Ps4ErrorNotificationProps) {
  if (!localError && !error) return null;
  const message = localError ?? error;

  return (
    <div className="ps4-notification" role="alert">
      <span className="ps4-notification-icon" aria-hidden="true">
        !
      </span>
      <div>
        <p className="ps4-notification-title">Erreur</p>
        <p className="ps4-notification-detail">{message}</p>
      </div>
    </div>
  );
}
