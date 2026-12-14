import { suspensionMaintenanceReelle } from "./assistant-bureau-controle-nominatif";
import { NextResponse } from "next/server";

// La fenêtre d'admission peut expirer avant la fin du suivi du dossier.
// Le même réglage serveur qui conserve le suivi maintient ces opérations
// de maintenance en lecture seule. Pas de mot-clé de contournement.
// Cette garde doit être en place sur toutes les versions servies avant
// d'ouvrir une admission. Elle ne s'applique pas aux parcours courants.
export function refuserMutationMaintenancePendantPilote(mutation = true): NextResponse | null {
  if (!mutation || (process.env.ASSISTANT_BUREAU_SUIVI_DURABLE_TEST !== "1" && !suspensionMaintenanceReelle())) return null;
  return NextResponse.json({
    erreur: "maintenance_pilote_suspendue",
    message: "Cette opération de maintenance est suspendue pendant le suivi du dossier pilote. Aucune modification effectuée.",
  }, { status: 409 });
}
