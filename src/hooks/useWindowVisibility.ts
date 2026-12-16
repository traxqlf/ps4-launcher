/* Visibilité de la fenêtre du launcher : vrai quand la fenêtre est masquée ou
   minimisée. Sert à couper le fond animé et les minuteries en arrière-plan. */

import { useEffect, useState } from "react";

export function useWindowVisibility(): boolean {
  // Le launcher minimisé pour un jeu ne doit pas animer le fond en arrière-plan.
  const [windowHidden, setWindowHidden] = useState(() => document.hidden);

  useEffect(() => {
    const onVisibilityChange = () => setWindowHidden(document.hidden);
    onVisibilityChange();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  return windowHidden;
}
