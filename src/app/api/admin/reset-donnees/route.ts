import { refuserMutationMaintenancePendantPilote } from "@/lib/assistant-maintenance-pilote";
import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { isProdEnvironment } from "@/lib/reset-guard";
import {
  filtrerCollectionsEffacables,
  messageCollectionsProtegees,
} from "@/lib/collections-comptables";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST /api/admin/reset-donnees
 *
 * Remise à zéro des DONNÉES en conservant la STRUCTURE métier.
 *
 * Pourquoi une route serveur (et pas le nettoyage client existant) :
 *   le nettoyage de la page Paramètres s'exécute côté navigateur et est soumis
 *   aux règles Firestore. Or certaines collections (ex. "encaissements") ont
 *   `allow delete: if false` (immuabilité comptable NF525) : le deleteDoc client
 *   échoue SILENCIEUSEMENT. Le SDK Admin (adminDb) contourne les règles et peut
 *   donc réellement tout effacer.
 *
 * SÉCURITÉ :
 *   - verifyAuth adminOnly.
 *   - GARDE-FOU : mot-clé de confirmation EFFACER-PROD exigé pour tout
 *     effacement réel. Cette route s'appliquait autrefois à la seule base de
 *     test et l'en-tête l'annonçait encore : c'était faux, elle s'exécute sur
 *     la base courante quelle qu'elle soit. Un commentaire qui rassure à tort
 *     sur une route destructrice est pire que pas de commentaire.
 *   - DRY-RUN par défaut (?apply=true pour effacer réellement).
 *   - LISTE BLANCHE EXPLICITE : on n'efface QUE les collections listées dans
 *     COLLECTIONS_A_EFFACER. Toute collection non listée (= structure) est
 *     intouchée par construction, même si elle est ajoutée plus tard.
 *   - VERROU FISCAL : en PRODUCTION, les collections à valeur fiscale
 *     (encaissements, avoirs, clôtures de caisse, journal d'audit des
 *     factures, registre des espèces…) sont retirées du périmètre par
 *     construction — cf. src/lib/collections-comptables.ts. Le mot-clé
 *     EFFACER-PROD ne les débloque pas : leur conservation est une obligation
 *     légale (art. 286-I-3° bis du CGI, art. L102 B du LPF, art. L123-22 du
 *     Code de commerce), pas une préférence.
 */

// Collections de STRUCTURE et DONNÉES CONSERVÉES — jamais touchées par cette route.
const COLLECTIONS_STRUCTURE = [
  // Structure métier
  "activities", "creneaux", "settings", "saisons", "vacationPeriods",
  "equides", "moniteurs", "salaries", "modeles", "modeles-planning",
  "modeles_stages", "themes-stage", "taches-type", "email-templates",
  "doc_templates", "marees", "recurrences", "databases", "challenges",
  "rate_limits",
  // Données conservées (decision Nicolas) : familles, suivi cavalier, presences
  "families", "progressions", "pedagogie", "notes-seance", "passages", "soins",
];

// Collections de DONNÉES FINANCIÈRES uniquement — effacées.
// Tout le reste (structure, familles, suivi, réservations, planning) est conservé.
const COLLECTIONS_A_EFFACER = [
  "paiements", "payments",
  "encaissements", "comptabilite", "cartes", "fidelite", "avoirs", "forfaits",
  "remises", "rapprochements", "cloturesJournalieres", "fondsDeCaisse",
  "mouvements_registre", "invoice_audit", "devis", "bons-cadeaux",
  "payment_declarations", "cheques-differes",
  "mandats-sepa", "echeances-sepa", "remises-sepa",
  "cawl_confirmations", "cawl_sessions",
];

async function deleteCollection(colName: string): Promise<number> {
  const col = adminDb.collection(colName);
  let deleted = 0;
  // Suppression par lots de 400 (limite batch Firestore = 500).
  while (true) {
    const snap = await col.limit(400).get();
    if (snap.empty) break;
    const batch = adminDb.batch();
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    deleted += snap.size;
    if (snap.size < 400) break;
  }
  return deleted;
}

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || "";

  // Protection : pour effacer réellement (apply=true), il faut fournir le
  // mot-clé exact de confirmation. Empêche tout déclenchement accidentel,
  // y compris en prod. Le dry-run (comptage) reste libre.
  const apply = req.nextUrl.searchParams.get("apply") === "true";
  const refusPilote = refuserMutationMaintenancePendantPilote(apply);
  if (refusPilote) return refusPilote;
  const confirm = req.nextUrl.searchParams.get("confirm") || "";
  const MOT_CLE = "EFFACER-PROD";
  if (apply && confirm !== MOT_CLE) {
    return NextResponse.json({
      error: `Confirmation requise : pour effacer réellement, fournir le mot-clé exact (?confirm=${MOT_CLE}).`,
      projectId,
    }, { status: 403 });
  }

  // Verrou fiscal : en production, on retire les pièces à conserver.
  const { effacables, protegees } = filtrerCollectionsEffacables(
    COLLECTIONS_A_EFFACER,
    isProdEnvironment(),
  );

  const rapport: any = {
    projectId,
    mode: apply ? "APPLY (effacement réel)" : "DRY-RUN (comptage seul)",
    structure_conservee: COLLECTIONS_STRUCTURE,
    collections_protegees: protegees,
    avertissement: messageCollectionsProtegees(protegees) || undefined,
    par_collection: {} as Record<string, number>,
    total_documents: 0,
  };

  for (const colName of effacables) {
    try {
      if (apply) {
        const n = await deleteCollection(colName);
        rapport.par_collection[colName] = n;
        rapport.total_documents += n;
      } else {
        // Dry-run : on compte sans supprimer.
        const snap = await adminDb.collection(colName).count().get();
        const n = snap.data().count;
        rapport.par_collection[colName] = n;
        rapport.total_documents += n;
      }
    } catch (e: any) {
      rapport.par_collection[colName] = `ERREUR: ${e?.message || e}`;
    }
  }

  // NB : on conserve les réservations ET les inscrits des créneaux (enrolled).
  // Seul le financier pur est effacé. Le planning reste intact et cohérent.

  // Les récurrences sont de la structure : on les garde. Mais elles portent un
  // historique de facturation (`facturesGenerees`) qui désigne des paiements
  // qu'on vient d'effacer. Laissé tel quel, il annonçait des factures
  // introuvables ET interdisait de refacturer les mois concernés — le mois
  // restait impayé sans que rien ne le réclame. On vide donc cet historique,
  // et lui seul : le montant, la famille et le calendrier ne bougent pas.
  //
  // Uniquement si les factures ont réellement été effacées. En production
  // elles sont conservées (verrou fiscal) : vider l'historique rouvrirait des
  // mois déjà facturés et produirait des doublons de facturation.
  if (!effacables.includes("payments")) {
    rapport.recurrences_historique_vide =
      "ignoré — les factures sont conservées, l'historique de facturation reste valable";
    return NextResponse.json(rapport);
  }

  try {
    const recSnap = await adminDb.collection("recurrences").get();
    const aVider = recSnap.docs.filter((d) => ((d.data() as any).facturesGenerees || []).length > 0);
    if (apply && aVider.length > 0) {
      const batch = adminDb.batch();
      aVider.forEach((d) => batch.update(d.ref, { facturesGenerees: [], updatedAt: new Date() }));
      await batch.commit();
    }
    rapport.recurrences_historique_vide = aVider.length;
  } catch (e: any) {
    rapport.recurrences_historique_vide = `ERREUR: ${e?.message || e}`;
  }

  return NextResponse.json(rapport);
}
