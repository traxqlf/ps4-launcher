/* Profil utilisateur de l'accueil : chargement unique via Rust et miroir local
   mis à jour par la modale Profil. Aucune batterie, visibilité ni navigation. */

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { UserProfile } from "../types";

export interface ProfileController {
  profile: UserProfile | null;
  setProfile: (profile: UserProfile | null) => void;
}

export function useProfile(): ProfileController {
  const [profile, setProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    let disposed = false;
    invoke<UserProfile>("get_profile")
      .then((loaded) => {
        if (!disposed) setProfile(loaded);
      })
      .catch((cause) => console.error("Chargement du profil:", cause));
    return () => {
      disposed = true;
    };
  }, []);

  return { profile, setProfile };
}
