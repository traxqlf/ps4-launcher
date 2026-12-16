/* Erreur locale d'une action du launcher : elle s'affiche puis s'efface
   automatiquement après 6 secondes. Une nouvelle erreur relance le délai. */

import {
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";

const LOCAL_ERROR_DURATION_MS = 6000;

export interface LocalErrorState {
  localError: string | null;
  setLocalError: Dispatch<SetStateAction<string | null>>;
}

export function useLocalError(): LocalErrorState {
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!localError) return;
    const timer = window.setTimeout(
      () => setLocalError(null),
      LOCAL_ERROR_DURATION_MS,
    );
    return () => window.clearTimeout(timer);
  }, [localError]);

  return { localError, setLocalError };
}
