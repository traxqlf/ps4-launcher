/* File d'attente et bandeau des trophées PS4.
   Le composant écoute le bus de trophées, ajoute chaque nouveau trophée à
   l'historique des notifications, puis affiche les bandeaux un par un :
   entrée opaque 0,4 s, sortie à 4,6 s, trophée suivant à 5 s. Ps4Home garde
   seulement les rapports pour l'écran Trophées. */

import { useEffect, useRef, useState } from "react";
import { onTrophyUpdate, type TrophyUpdate } from "../utils/trophyBus";
import { playTrophy } from "../utils/ps4Audio";
import { recordNotification } from "./Ps4Notification";
import {
  Ps4TrophyToast,
  trophyGradeLabel,
  type TrophyToast,
} from "./Ps4TrophyToast";

interface TrophyToastQueueProps {
  /** La file attend la fin du boot : rien ne s'affiche derrière le splash. */
  ready: boolean;
  /** Transmet le rapport complet au parent pour l'écran Trophées. */
  onTrophyReport: (update: TrophyUpdate) => void;
}

export function TrophyToastQueue({
  ready,
  onTrophyReport,
}: TrophyToastQueueProps) {
  const [queue, setQueue] = useState<TrophyToast[]>([]);
  const [toast, setToast] = useState<TrophyToast | null>(null);
  const [visible, setVisible] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const onTrophyReportRef = useRef(onTrophyReport);
  onTrophyReportRef.current = onTrophyReport;

  // Le back synchronise les trophées (fin de session, ajout de jeu, démarrage)
  // et publie le rapport complet. L'abonnement est pris dès le chargement de
  // l'application (trophyBus), avant le boot : un rapport arrivé pendant le
  // démarrage est rejoué ici au lieu d'être perdu.
  useEffect(() => {
    return onTrophyUpdate((payload) => {
      onTrophyReportRef.current(payload);
      const fresh = payload.report.new_trophies ?? [];
      if (fresh.length === 0) return;
      // Chaque trophée entre dans l'historique des notifications (silencieux :
      // le bandeau de trophée dédié reste le seul popup).
      for (const trophy of fresh) {
        recordNotification({
          icon: "trophy",
          title: "Trophée débloqué",
          subtitle: `${trophy.name} · ${trophyGradeLabel(trophy.rank)}`,
        });
      }
      setQueue((previous) => [
        ...previous,
        ...fresh.map((trophy) => ({
          id: trophy.id,
          name: trophy.name,
          rank: trophy.rank,
          icon: trophy.icon || "",
        })),
      ]);
    });
  }, []);

  // Une notification à la fois, cinq secondes chacune (comme sur PS4).
  useEffect(() => {
    if (!ready || toast || queue.length === 0) return;
    setToast(queue[0]);
    setQueue((previous) => previous.slice(1));
  }, [ready, queue, toast]);

  useEffect(() => {
    if (!toast) {
      setVisible(false);
      setLeaving(false);
      return;
    }
    playTrophy();
    setLeaving(false);
    const frame = requestAnimationFrame(() => setVisible(true));
    // Entrée opaque (0,4 s), sortie à 4,6 s (glissement et fondu de 0,4 s),
    // puis trophée suivant à 5 s, comme sur PS4.
    const exitTimer = window.setTimeout(() => {
      setLeaving(true);
      setVisible(false);
    }, 4600);
    const removeTimer = window.setTimeout(() => setToast(null), 5000);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(exitTimer);
      window.clearTimeout(removeTimer);
    };
  }, [toast]);

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {toast ? `Trophée obtenu : ${toast.name}` : ""}
      </div>
      <Ps4TrophyToast toast={toast} visible={visible} leaving={leaving} />
    </>
  );
}
