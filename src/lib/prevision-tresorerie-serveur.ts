/**
 * Lecture serveur des soldes de fin de mois (Trésorerie) pour la prévision :
 * partagée par la veille du matin et l'écran Conseiller financier.
 */
import { adminDb } from "@/lib/firebase-admin";
import { SEUIL_ALERTE_DEFAUT, type ReleveTresorerie } from "@/lib/prevision-tresorerie";

export async function lireTresoreriePrevision(): Promise<{ releves: ReleveTresorerie[]; horsTotal: string[]; seuil: number }> {
  const [rel, reglage] = await Promise.all([
    adminDb.collection("tresorerie-releves").get(),
    adminDb.collection("settings").doc("tresorerie").get(),
  ]);
  const d = reglage.exists ? (reglage.data() as any) : {};
  return {
    releves: rel.docs.map((doc) => {
      const r = doc.data() as any;
      return { mois: String(r.mois || ""), compte: String(r.compte || "Compte courant"), montant: Number(r.montant) || 0 };
    }),
    horsTotal: Array.isArray(d?.horsTotal) ? d.horsTotal.map(String) : [],
    seuil: Number(d?.seuilAlerte) > 0 ? Number(d.seuilAlerte) : SEUIL_ALERTE_DEFAUT,
  };
}
