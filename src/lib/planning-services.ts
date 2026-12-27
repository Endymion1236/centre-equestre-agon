/**
 * Planning Services — Logique métier extraite du composant Planning
 * 
 * Fonctions :
 * - enrollStage() : inscription stage multi-enfants multi-jours
 * - enrollAnnual() : inscription annuelle avec forfait
 * - unenrollWithFinance() : désinscription avec gestion avoir
 * - findStageCreneaux() : trouve tous les créneaux d'un stage sur la semaine
 * - computeStageReductions() : calcule les réductions fratrie
 * - duplicateWeek() : duplique les créneaux sur N semaines
 */

import { champsNiveauApresRetrait } from "@/lib/promenade-niveau";
import { trouverLigneLiee } from "@/lib/ligne-seance";
import { memeStage } from "@/lib/meme-stage";
import { creneauxEnConflit, type CreneauHoraire } from "@/lib/conflit-horaire";
import { demanderNumeroAvoir } from "@/lib/numero-avoir-client";
import { collection, getDocs, getDoc, addDoc, updateDoc, deleteDoc, doc, query, where, serverTimestamp, runTransaction } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { authFetch } from "@/lib/auth-fetch";
import { createEncaissement } from "@/lib/compta-encaissement";

// ═══ TYPES ═══
export interface EnrolledChild {
  childId: string;
  childName: string;
  familyId: string;
  familyName: string;
  enrolledAt: string;
}

export interface StageLine {
  childId: string;
  childName: string;
  prixBase: number;
  remiseEuros: number;
  rang: number;
  prixReduit: number;
  // Nouveaux champs (via applyDiscounts) — optionnels pour rétrocompat
  discountPercent?: number;
  discountReasons?: string[];
  originalPriceTTC?: number;
}

// ═══ UTILITAIRES ═══
export const fmtDate = (d: Date) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
export const safeNumber = (v: any) => Number.isFinite(Number(v)) ? Number(v) : 0;

export function getWeekBounds(dateStr: string) {
  const d = new Date(dateStr);
  const dow = d.getDay();
  const monday = new Date(d);
  monday.setDate(monday.getDate() - ((dow + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  return { monday, sunday };
}

// ═══ STAGES ═══

/** Trouve tous les créneaux d'un stage sur la même semaine */
export async function findStageCreneaux(activityTitle: string, dateStr: string, ref?: any) {
  // Avec le créneau de référence, on ne garde que les jours de CE stage :
  // deux stages du même nom la même semaine (10 h et 16 h 30) faisaient
  // proposer la désinscription de 10 jours au lieu de 5.
  const duStage = (c: any) => !ref || memeStage(c, ref);
  const { monday, sunday } = getWeekBounds(dateStr);
  const mondayStr = fmtDate(monday);
  const sundayStr = fmtDate(sunday);

  // Log diagnostic (retirer une fois qu'on a compris le bug de désinscription
  // Simone Thibault qui laissait des traces dans le montoir après unenroll).
  // Voir aussi handleUnenroll dans planning/page.tsx qui logge la suite.
  console.log("[findStageCreneaux] Recherche", {
    activityTitle,
    dateRef: dateStr,
    bounds: `${mondayStr} → ${sundayStr}`,
  });

  try {
    // Requête optimale (nécessite index composite: activityTitle + date)
    const snap = await getDocs(query(
      collection(db, "creneaux"),
      where("activityTitle", "==", activityTitle),
      where("date", ">=", mondayStr),
      where("date", "<=", sundayStr),
    ));
    const result = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(duStage)
      .sort((a: any, b: any) => a.date.localeCompare(b.date));
    console.log("[findStageCreneaux] Trouvés (requête indexée)", result.length, "créneaux :",
      result.map((c: any) => ({ id: c.id, date: c.date, startTime: c.startTime, nbInscrits: (c.enrolled || []).length })));
    return result;
  } catch (e) {
    // Fallback si index manquant : charger par date et filtrer côté client
    console.warn("[findStageCreneaux] Index Firestore manquant (activityTitle+date). Fallback client-side.", e);
    const snap = await getDocs(query(
      collection(db, "creneaux"),
      where("date", ">=", mondayStr),
      where("date", "<=", sundayStr),
    ));
    const allInWeek = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const result = allInWeek
      .filter((c: any) => c.activityTitle === activityTitle && duStage(c))
      .sort((a: any, b: any) => a.date.localeCompare(b.date));
    console.log("[findStageCreneaux] Trouvés (fallback client)", result.length, "créneaux (sur",
      allInWeek.length, "de la semaine) :",
      result.map((c: any) => ({ id: c.id, date: c.date, startTime: c.startTime, nbInscrits: (c.enrolled || []).length })));
    // Log aussi les activityTitle présents dans la semaine mais qui n'ont pas matché,
    // utile si le nom du stage a été modifié entre temps
    const autresTitres = Array.from(new Set(allInWeek.map((c: any) => c.activityTitle)))
      .filter((t: any) => t !== activityTitle);
    if (autresTitres.length > 0) {
      console.log("[findStageCreneaux] Autres titres dans la semaine :", autresTitres);
    }
    return result;
  }
}

/** Compte les inscriptions stage uniques (enfant + titre stage) pour une famille */
export function countExistingStageInscriptions(
  allCreneaux: any[],
  familyId: string,
  excludeActivityTitle?: string,
): number {
  const uniqueInscriptions = new Set<string>();
  allCreneaux
    .filter(c => c.activityType === "stage" || c.activityType === "stage_journee")
    .forEach(c => {
      if (excludeActivityTitle && c.activityTitle === excludeActivityTitle) return;
      (c.enrolled || [])
        .filter((e: any) => e.familyId === familyId)
        .forEach((e: any) => { uniqueInscriptions.add(`${e.childId}_${c.activityTitle}`); });
    });
  return uniqueInscriptions.size;
}

/** Calcule les réductions pour chaque enfant d'un stage */
export function computeStageReductions(
  selectedChildren: string[],
  children: any[],
  prixBase: number,
  existingStageCount: number,
): StageLine[] {
  return selectedChildren.map((childId, idx) => {
    const child = children.find((c: any) => c.id === childId);
    const rang = existingStageCount + idx;
    const remiseEuros = rang === 0 ? 0 : rang === 1 ? 10 : rang === 2 ? 20 : 20 + (rang - 2) * 10;
    const prixReduit = Math.max(0, Math.round((prixBase - remiseEuros) * 100) / 100);
    return {
      childId,
      childName: child?.firstName || "?",
      prixBase,
      remiseEuros,
      rang: rang + 1,
      prixReduit,
    };
  });
}

/**
 * Version async qui utilise applyDiscounts (réductions famille + multi-stages
 * sur la période de vacances scolaires). Remplace progressivement la version
 * synchrone figée (10€/20€/30€) pour les stages en période de vacances.
 *
 * Appelle applyDiscounts une fois par enfant. Chaque appel simule l'inscription
 * de CE enfant en plus des précédents déjà traités dans la boucle, pour que
 * les rangs famille/multi-stages soient correctement incrémentés.
 */
export async function computeStageReductionsAsync(params: {
  selectedChildren: string[];
  children: any[];
  prixBase: number;
  familyId: string;
  stageDate: string;
  stageType: string;
  creneauId: string; // à exclure (déjà inscrit en amont)
  settings: import("./discounts").DiscountSettings;
  periods: import("./discounts").VacationPeriod[];
  jourRatio?: number; // jours facturés / total jours du stage (1 = stage complet)
}): Promise<StageLine[]> {
  const { applyDiscounts, fetchFamilyStagesInPeriod, getPeriodForDate } = await import("./discounts");
  const {
    selectedChildren, children, prixBase, familyId,
    stageDate, stageType, creneauId, settings, periods,
  } = params;
  // Ratio de jours (mode "ce jour" = fraction du stage). Le prix plancher est
  // pensé pour un stage COMPLET → on le proratise au prorata des jours pour ne
  // pas facturer 1 jour au plancher d'un stage entier (bug 1 jour = 155€).
  const jourRatio = params.jourRatio != null && params.jourRatio > 0 ? params.jourRatio : 1;

  // 1. Identifier la période — si hors vacances, pas de réduction (prix plein)
  const periodId = getPeriodForDate(stageDate, periods);
  const period = periodId ? periods.find((p) => p.id === periodId) : null;

  if (!period) {
    // Hors vacances → fallback prix plein, sans réduction
    return selectedChildren.map((childId, idx) => {
      const child = children.find((c: any) => c.id === childId);
      return {
        childId,
        childName: child?.firstName || "?",
        prixBase,
        remiseEuros: 0,
        rang: idx + 1,
        prixReduit: prixBase,
      };
    });
  }

  // 2. Charger les stages déjà inscrits (sans la résa en cours)
  const existingStages = await fetchFamilyStagesInPeriod(familyId, period, creneauId);

  // 3. Pour chaque enfant sélectionné, calculer sa réduction en tenant compte
  //    des enfants précédents dans la boucle (simuler l'ordre d'inscription)
  const results: StageLine[] = [];
  const simulatedStages = [...existingStages];
  const plancherProratise =
    Math.round(((settings as any).prixPlancherStage || 0) * jourRatio * 100) / 100;

  for (let idx = 0; idx < selectedChildren.length; idx++) {
    const childId = selectedChildren[idx];
    const child = children.find((c: any) => c.id === childId);
    const childName = child?.firstName || "?";

    // Une seule source de vérité : lib/discounts. Ce bloc recalculait les
    // barèmes pour son compte — additif au lieu d'en cascade, et le rang
    // multi-stages compté en lignes de réservation. Le panneau affichait donc
    // un prix que le module central n'aurait jamais produit (cas JUVET
    // FRASER, 22/09/2026). Les enfants déjà traités dans cette sélection
    // partent avec, puisqu'ils ne sont pas encore en base.
    const result = await applyDiscounts({
      familyId,
      newChildId: childId,
      stageDate,
      stageType,
      originalPriceTTC: prixBase,
      // Le plancher vise un stage COMPLET : on le proratise au nombre de
      // jours facturés, sinon une journée seule se facturerait au plancher
      // d'une semaine entière.
      settings: { ...settings, prixPlancherStage: plancherProratise },
      periods,
      excludeCreneauId: creneauId,
      stagesSupplementaires: simulatedStages.slice(existingStages.length),
    });

    results.push({
      childId,
      childName,
      prixBase,
      remiseEuros: result.discountAmount,
      rang: result.nthFamille || 1,
      prixReduit: result.finalPriceTTC,
      discountPercent: result.discountPercent,
      discountReasons: result.reasons,
      originalPriceTTC: prixBase,
    });

    // Ajouter cet enfant aux stages "simulés" pour le prochain enfant de la boucle
    simulatedStages.push({
      childId,
      childName,
      familyId,
      stageDate,
      stageTitle: "",
      creneauId,
      priceTTC: prixBase,
    });
  }

  // Log debug si activé
  if (typeof window !== "undefined" && (window as any).__DEBUG_DISCOUNTS__) {
    console.log("[computeStageReductionsAsync]", {
      familyId,
      period: period.name,
      existingStagesCount: existingStages.length,
      results: results.map((r) => ({ child: r.childName, reduction: r.discountPercent + "%", prix: r.prixReduit })),
    });
  }

  return results;
}


/**
 * Les créneaux du même jour, relus en base, où ce cavalier est déjà inscrit
 * à une heure qui chevauche `creneau` (lib/conflit-horaire). Relu en base et
 * non pris à l'écran : la vue du planning ne montre qu'un jour ou qu'une
 * semaine, et ce qu'elle montre peut dater.
 */
export async function creneauxEnConflitEnBase(
  creneau: CreneauHoraire,
  childId: string,
  ignorer: Iterable<string> = [],
): Promise<(CreneauHoraire & { id: string })[]> {
  if (!creneau?.date) return [];
  const snap = await getDocs(query(collection(db, "creneaux"), where("date", "==", creneau.date)));
  const memeJour = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })) as (CreneauHoraire & { id: string })[];
  return creneauxEnConflit(childId, creneau, memeJour, ignorer) as (CreneauHoraire & { id: string })[];
}

/** Inscrit un enfant dans un créneau (lecture fraîche Firestore) */
type ResultatInscriptionCreneau = "inscrit" | "complet" | "refuse";

async function inscrireSurCreneau(
  creneauId: string, child: EnrolledChild, respecteCapacite: boolean,
): Promise<ResultatInscriptionCreneau> {
  try {
    const result = await runTransaction(db, async (transaction): Promise<ResultatInscriptionCreneau> => {
      const creneauRef = doc(db, "creneaux", creneauId);
      const snap = await transaction.get(creneauRef);
      if (!snap.exists()) return "refuse";
      const c = snap.data();
      const enrolled: any[] = c.enrolled || [];
      // Déjà inscrit : on ne double pas (et on ne refacture pas). Une simple
      // pré-inscription n'est pas une inscription : l'inscription définitive
      // la remplace, sinon le drapeau « pré-inscrit » restait posé sur ce
      // créneau alors que le cavalier est inscrit (et payé) partout ailleurs.
      // Une pré-inscription qu'on re-pose par-dessus une pré-inscription reste
      // un doublon : on n'écrit rien.
      const existante = enrolled.find((e: any) => e.childId === child.childId);
      if (existante && (!existante.preinscription || (child as any).preinscription)) return "refuse";
      const sans = existante ? enrolled.filter((e: any) => e.childId !== child.childId) : enrolled;
      if (respecteCapacite && sans.length >= (c.maxPlaces || 0)) return "complet";
      transaction.update(creneauRef, {
        enrolled: [...sans, child],
        enrolledCount: sans.length + 1,
      });
      return "inscrit";
    });
    return result;
  } catch (e) {
    console.error("Transaction enrollChildInCreneau failed:", e);
    return "refuse";
  }
}

// En recette uniquement, les deux ajouts courants vérifient l'index privé
// dans la même transaction que l'écriture. Ne jamais retomber sur le writer
// client si le contrôle serveur est indisponible dans cette configuration.
const inscriptionProtegeeRecette = () => process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === "demo-club-assistant" &&
  process.env.NEXT_PUBLIC_DIAGNOSTIC_REPRISE_DEMO === "1";

async function inscrireBureauProtege(
  creneauId: string, child: EnrolledChild, origine: "planning-test" | "montoir-test",
): Promise<ResultatInscriptionCreneau> {
  try {
    const r = await authFetch("/api/admin/inscrire-cavalier", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creneauId, childId: child.childId, familyId: child.familyId, origine, meta: child }),
    });
    const data = await r.json();
    return r.ok && data.ok === true ? "inscrit" : data.code === "complet" ? "complet" : "refuse";
  } catch {
    return "refuse";
  }
}

// Le bureau garde son dépassement délibéré ; le Montoir n'a pas cette option.
// Le changement de groupe transactionnel est une recette distincte.
export async function enrollChildInCreneau(creneauId: string, child: EnrolledChild, viaPlanning = false): Promise<boolean> {
  const resultat = viaPlanning && inscriptionProtegeeRecette()
    ? await inscrireBureauProtege(creneauId, child, "planning-test")
    : await inscrireSurCreneau(creneauId, child, false);
  return resultat === "inscrit";
}

/**
 * Recette bureau : vérifier en transaction le lot complet avant le premier
 * ajout. Le parcours normal reste inchangé hors de l'émulateur de recette.
 * Réservations, commande et notifications ne font pas partie de cette
 * transaction ; l'appelant ne doit pas les traiter après un refus.
 */
export async function rejoindreLotPourChangementBureauRecette(
  idsTouches: string[], idsARejoindre: string[], child: EnrolledChild,
): Promise<"hors_recette" | "inscrit" | "pilote_protege" | "refuse"> {
  if (!inscriptionProtegeeRecette()) return "hors_recette";
  const ids = [...new Set(idsTouches)];
  const ajouts = new Set(idsARejoindre);
  if (!ids.length || ids.length > 32 || ids.some(id => !id || id.includes("/")) ||
      [...ajouts].some(id => !ids.includes(id)) || !child.childId)
    return "refuse";
  try {
    return await runTransaction(db, async tx => {
      const snaps = await Promise.all(ids.map(id => tx.get(doc(db, "creneaux", id))));
      const joins: { snap: (typeof snaps)[number]; enrolled: unknown[] }[] = [];
      for (const snap of snaps) {
        const c = snap.data();
        if (!c || !Array.isArray(c.enrolled)) return "refuse";
        if (c.enrolled.some(row => row && Object.hasOwn(row, "occupationBureau"))) return "pilote_protege";
        if (!ajouts.has(snap.id)) continue;
        if (c.status === "cancelled" || !Number.isInteger(c.maxPlaces) ||
            Math.max(c.enrolled.length, Number(c.enrolledCount) || 0) >= c.maxPlaces ||
            c.enrolled.some(row => row?.childId === child.childId)) return "refuse";
        joins.push({ snap, enrolled: c.enrolled });
      }
      for (const { snap, enrolled } of joins) {
        tx.update(snap.ref, { enrolled: [...enrolled, child], enrolledCount: enrolled.length + 1 });
      }
      return "inscrit";
    });
  } catch {
    return "refuse";
  }
}

export function inscrireCreneauSansDepassement(creneauId: string, child: EnrolledChild) {
  return inscriptionProtegeeRecette()
    ? inscrireBureauProtege(creneauId, child, "montoir-test")
    : inscrireSurCreneau(creneauId, child, true);
}

/** Ne modifie que les métadonnées d'une inscription existante. */
export async function modifierMetaInscription(
  creneauId: string,
  childId: string,
  meta: { type: "carte"; cardId: string } | { type: "stage"; stageKey: string },
): Promise<boolean> {
  if (!childId) return false;
  const ref = doc(db, "creneaux", creneauId);
  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    const enrolled: EnrolledChild[] | undefined = snap.data()?.enrolled;
    if (!Array.isArray(enrolled) || !enrolled.some(e => e?.childId === childId)) return false;
    const champs = meta.type === "carte"
      ? { paymentSource: "card", cardId: meta.cardId }
      : { stageKey: meta.stageKey };
    // Au rejeu, la transaction conserve les inscriptions ajoutées depuis la première lecture.
    // Les marqueurs anonymes ne sont jamais ciblés, et le nombre de places ne change pas.
    tx.update(ref, { enrolled: enrolled.map(e => e?.childId === childId ? { ...e, ...champs } : e) });
    return true;
  });
}

/** Crée une réservation pour un enfant */
export async function createReservation(
  child: EnrolledChild,
  creneau: any,
) {
  const priceTTC = creneau.priceTTC || (creneau.priceHT || 0) * (1 + (creneau.tvaTaux ?? 5.5) / 100);
  await addDoc(collection(db, "reservations"), {
    familyId: child.familyId,
    familyName: child.familyName,
    childId: child.childId,
    childName: child.childName,
    activityTitle: creneau.activityTitle,
    activityType: creneau.activityType,
    creneauId: creneau.id,
    date: creneau.date,
    startTime: creneau.startTime,
    endTime: creneau.endTime,
    priceTTC: Math.round(priceTTC * 100) / 100,
    status: "confirmed",
    source: "admin",
    createdAt: serverTimestamp(),
  });
}

// ═══ DÉSINSCRIPTION ═══

/** Retire un enfant d'un créneau */
export async function removeChildFromCreneau(creneauId: string, childId: string) {
  try {
    await runTransaction(db, async (transaction) => {
      const creneauRef = doc(db, "creneaux", creneauId);
      const snap = await transaction.get(creneauRef);
      if (!snap.exists()) return;
      const donnees = snap.data();
      const enrolled = donnees.enrolled || [];
      const newEnrolled = enrolled.filter((e: any) => e.childId !== childId);
      transaction.update(creneauRef, {
        enrolled: newEnrolled,
        enrolledCount: newEnrolled.length,
        // Promenade « niveau à définir » vidée : le niveau redevient libre.
        ...champsNiveauApresRetrait(donnees as any, newEnrolled),
      });
    });
  } catch (e) {
    console.error("Transaction removeChildFromCreneau failed:", e);
  }
}

/** Supprime les réservations d'un enfant pour un créneau */
export async function deleteReservations(creneauId: string, childId: string) {
  const snap = await getDocs(query(
    collection(db, "reservations"),
    where("creneauId", "==", creneauId),
    where("childId", "==", childId),
  ));
  for (const d of snap.docs) await deleteDoc(doc(db, "reservations", d.id));
}

/** Trouve le paiement lié à un enfant + activité */
export async function findLinkedPayment(familyId: string, childId: string, activityTitle: string, creneauId?: string, _activityId?: string, date?: string) {
  // La règle est dans lib/ligne-seance (testée) : le créneau exact d'abord,
  // sur toutes les commandes ; le titre seulement pour une ligne sans créneau
  // (stage, ancien format), à la bonne date. Avant, une préinscription sans
  // commande prenait la séance réglée d'une autre semaine (avoir à tort).
  const paySnap = await getDocs(query(collection(db, "payments"), where("familyId", "==", familyId)));
  const commandes = paySnap.docs.map((d) => ({ id: d.id, ...(d.data() as any), _doc: d }));
  const r = trouverLigneLiee(commandes, { childId, creneauId: creneauId || null, activityTitle, date: date || null });
  if (!r) return null;
  const { _doc, ...paymentData } = r.commande as any;
  // matchItem est l'objet même de paymentData.items : l'appelant le retire
  // de la liste par identité (i !== matchItem).
  return { paymentDoc: _doc, paymentData, matchItem: r.item };
}

/** Calcule le trop-perçu pour un paiement après retrait d'une ligne */
export async function computeTropPercu(paymentId: string, newTotal: number): Promise<number> {
  const encSnap = await getDocs(query(collection(db, "encaissements"), where("paymentId", "==", paymentId)));
  const totalEncaisse = encSnap.docs.reduce((s, d) => s + safeNumber(d.data().montant), 0);
  return Math.max(0, totalEncaisse - safeNumber(newTotal));
}

/** Crée un avoir famille, en fusionnant automatiquement avec les avoirs
 * actifs existants de la même famille pour éviter la dispersion
 * (politique : 1 avoir par famille, plus simple à utiliser).
 *
 * Stratégie :
 *  1. On cherche tous les avoirs 'actif' ou 'actif_partiel' de la famille
 *  2. Si on en trouve, on additionne leur remainingAmount au nouveau montant
 *  3. On marque les anciens en status 'fusionne' (champ mergedInto pour audit)
 *  4. Le nouvel avoir contient _audit.mergedFrom avec la liste des fusionnés
 *  5. La raison du NOUVEAU est gardée (la plus récente) + lister les autres
 *     dans _audit.mergedReasons (pour ne rien perdre)
 *
 * Ainsi, après chaque création d'avoir, la famille n'a qu'UN avoir actif.
 */
/**
 * Échéance d'un avoir : fin de la SAISON EN COURS, soit le 30 juin à 23h59.
 *
 * La saison équestre court de septembre à fin juin. On rattache donc l'avoir
 * à la saison dans laquelle il naît :
 *   - créé de juillet à décembre → saison qui démarre, fin le 30 juin suivant
 *     (ex. annulation d'un stage d'août 2026 → valable jusqu'au 30/06/2027) ;
 *   - créé de janvier à juin → saison déjà entamée, fin le 30 juin de la
 *     même année (ex. créé en février 2027 → valable jusqu'au 30/06/2027).
 *
 * Remplace l'ancien « +1 an glissant », qui faisait expirer les avoirs en
 * plein milieu d'une saison.
 */
export function echeanceAvoir(from: Date = new Date()): Date {
  // getMonth() : 0 = janvier … 5 = juin, 6 = juillet.
  const annee = from.getMonth() >= 6 ? from.getFullYear() + 1 : from.getFullYear();
  return new Date(annee, 5, 30, 23, 59, 59);
}

export async function createAvoir(
  familyId: string,
  familyName: string,
  montant: number,
  reason: string,
  sourcePaymentId?: string,
  sourceType?: string,
) {
  const newRef = await demanderNumeroAvoir({
    paymentId: sourcePaymentId,
    familyId,
    motif: reason,
  });
  const expiry = echeanceAvoir();
  const baseAmount = Math.round(montant * 100) / 100;

  // ── Fusion silencieuse avec les avoirs actifs existants ─────────────
  // Évite à la famille de jongler avec plusieurs avoirs au moment de
  // les utiliser. Logique idempotente : on ne touche qu'aux avoirs
  // dont remainingAmount > 0 (donc utilisables).
  let mergedAmount = 0;
  const toMerge: { id: string; data: any }[] = [];
  try {
    const activeSnap = await getDocs(query(
      collection(db, "avoirs"),
      where("familyId", "==", familyId),
      where("status", "in", ["actif", "actif_partiel"]),
    ));
    for (const d of activeSnap.docs) {
      const data = d.data();
      const remaining = Math.round((data.remainingAmount || 0) * 100) / 100;
      if (remaining <= 0) continue; // déjà épuisé, on ignore
      mergedAmount += remaining;
      toMerge.push({ id: d.id, data });
    }
  } catch (e) {
    // En cas d'erreur de lecture (index manquant par ex), on continue
    // sans fusion : c'est dégradé mais pas bloquant. Le helper reste
    // fonctionnel comme avant le fix.
    console.warn("[createAvoir] Lecture avoirs actifs:", e);
  }

  const finalAmount = Math.round((baseAmount + mergedAmount) * 100) / 100;

  // Construire le doc avoir final (avec audit des fusions le cas échéant)
  const avoirDoc: any = {
    familyId,
    familyName,
    type: "avoir",
    amount: finalAmount,
    usedAmount: 0,
    remainingAmount: finalAmount,
    reason, // raison du nouveau (la plus récente) — politique métier
    reference: newRef,
    sourcePaymentId: sourcePaymentId || "",
    sourceType: sourceType || "desinscription",
    expiryDate: expiry,
    status: "actif",
    usageHistory: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (toMerge.length > 0) {
    // _audit : audit trail des avoirs fusionnés (pour traçabilité comptable)
    avoirDoc._audit = {
      mergedAt: new Date().toISOString(),
      mergedAmount,
      newAmount: baseAmount,
      mergedFrom: toMerge.map(m => ({
        avoirId: m.id,
        reference: m.data.reference || "",
        remaining: m.data.remainingAmount || 0,
        reason: m.data.reason || "",
        createdAt: m.data.createdAt?.toDate?.()?.toISOString() || null,
      })),
    };
  }

  const newAvoirRef = await addDoc(collection(db, "avoirs"), avoirDoc);

  // Marquer les anciens avoirs comme fusionnés (status = 'fusionne')
  // L'historique reste consultable mais ils n'apparaissent plus comme actifs.
  for (const m of toMerge) {
    try {
      await updateDoc(doc(db, "avoirs", m.id), {
        status: "fusionne",
        remainingAmount: 0, // ne peut plus être utilisé
        mergedInto: newAvoirRef.id,
        mergedIntoRef: newRef,
        mergedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (e) {
      console.warn("[createAvoir] Marquage fusionne:", m.id, e);
    }
  }

  // Trace dans le journal des encaissements (montant négatif = avoir)
  // Note : on n'enregistre QUE le baseAmount (la part vraiment nouvelle),
  // pas le total fusionné. Les anciens avaient déjà été journalisés.
  await createEncaissement({
    paymentId: sourcePaymentId || "",
    familyId,
    familyName,
    montant: -baseAmount,
    mode: "avoir",
    modeLabel: `Avoir (${sourceType || "désinscription"})`,
    ref: newRef,
    activityTitle: reason,
    isAvoir: true,
    avoirRef: newRef,
  });

  return newRef;
}

// ═══ DUPLICATION ═══

/** Duplique les créneaux d'une semaine sur N semaines suivantes */
export async function duplicateWeekCreneaux(creneaux: any[], nbWeeks: number) {
  return duplicateWeekCreneauxDecalages(creneaux, Array.from({ length: nbWeeks }, (_, i) => i + 1));
}

/**
 * Copie les créneaux d'une semaine vers d'autres semaines, chacune donnée par
 * son écart en semaines (1 = la suivante, 3 = trois semaines plus tard, -1 = la
 * précédente). Sert à « Dupliquer vers une semaine précise » (27/12/2026 :
 * recopier la dernière semaine de cours d'avant les vacances sur la semaine de
 * la rentrée, sans remplir les deux semaines de vacances entre les deux).
 * Les copies arrivent sans inscrits ; un créneau déjà présent n'est pas doublé.
 */
export async function duplicateWeekCreneauxDecalages(creneaux: any[], decalages: number[]) {
  let count = 0, skipped = 0;
  for (const w of decalages) {
    if (!Number.isInteger(w) || w === 0) continue;
    // Charger les créneaux existants de la semaine cible
    // Depuis le créneau le plus tôt de la semaine, quel que soit l'ordre reçu.
    const premier = creneaux.reduce((m: string, c: any) => (c.date < m ? c.date : m), creneaux[0].date);
    const firstDate = new Date(premier);
    firstDate.setDate(firstDate.getDate() + 7 * w);
    const lastDate = new Date(firstDate);
    lastDate.setDate(lastDate.getDate() + 6);
    let existing: any[] = [];
    try {
      const snap = await getDocs(query(collection(db, "creneaux"), where("date", ">=", fmtDate(firstDate)), where("date", "<=", fmtDate(lastDate))));
      existing = snap.docs.map(d => d.data());
    } catch { /* index manquant */ }

    for (const c of creneaux) {
      const d = new Date(c.date);
      d.setDate(d.getDate() + 7 * w);
      const targetDate = fmtDate(d);
      // Anti-doublon
      if (existing.some(ex => ex.date === targetDate && ex.startTime === c.startTime && ex.activityTitle === c.activityTitle)) {
        skipped++; continue;
      }
      await addDoc(collection(db, "creneaux"), {
        activityId: c.activityId,
        activityTitle: c.activityTitle,
        activityType: c.activityType,
        date: targetDate,
        startTime: c.startTime,
        endTime: c.endTime,
        monitor: c.monitor,
        maxPlaces: c.maxPlaces,
        enrolledCount: 0,
        enrolled: [],
        status: "planned",
        priceHT: c.priceHT || 0,
        priceTTC: c.priceTTC || 0,
        tvaTaux: c.tvaTaux ?? 5.5,
        ...(c.price1day ? { price1day: c.price1day } : {}),
        ...(c.price2days ? { price2days: c.price2days } : {}),
        ...(c.price3days ? { price3days: c.price3days } : {}),
        ...(c.price4days ? { price4days: c.price4days } : {}),
        createdAt: serverTimestamp(),
      });
      count++;
    }
  }
  return { count, skipped };
}
