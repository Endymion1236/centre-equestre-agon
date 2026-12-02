/**
 * src/lib/envoi-comptable.ts — envoyer les écritures d'un mois à la comptable.
 *
 * Appelé par le bouton de « Boucler le mois » (route /api/admin/envoi-comptable)
 * et par le cron du 5 du mois quand l'envoi automatique est activé dans les
 * paramètres du centre. Lit tout avec adminDb, assemble le colis
 * (envoi-comptable-utils), rend le PDF de synthèse, envoie par Resend et
 * garde trace dans `envois-comptable/{AAAA-MM}`.
 *
 * L'adresse de la comptable vit dans settings/centre.emailComptable. Le
 * garde-fou email s'applique : en mode restreint, une adresse hors liste
 * blanche est refusée avec un message qui dit quoi faire.
 */

import { FieldValue } from "firebase-admin/firestore";
import { Resend } from "resend";
import { adminDb } from "@/lib/firebase-admin";
import { getClubInfo } from "@/lib/club-info";
import { isRecipientAllowed, refreshEmailMode } from "@/lib/email-guard";
import { logEmail } from "@/lib/email-log";
import { REPLY_TO } from "@/lib/email-reply-to";
import { genererPdfSyntheseCompta } from "@/lib/compta-synthese-pdf";
import { adressesComptable, construireColisComptable, corpsEmailComptable, encaissementsDuMois, facturesDuMois, fecDuMois, nomMoisLong, dateFactureSecondes } from "@/lib/envoi-comptable-utils";
import { archiverPiecesDuMois, chargerLignesMois } from "@/lib/lignes-mois";
import type { CreditBancaireFec } from "@/lib/fec-achats-banque";
import { avertissementsControle, bouclageControle, choisirCompte512, comparerBanque, lignesBanqueDuFec, soldesControle, texteControleBanque, texteSoldesBouclage, type ControleBanque, type MouvementReleve, type SoldesControle } from "@/lib/controle-banque";
import { banqueDepense, type SourceBanqueDepense } from "@/lib/banque-depense";
import { avoirsDuMois } from "@/lib/avoir-fournisseur";
import { detailRemiseSepa, remisePourCredit, type DetailRemiseSepa, type EncaissementSepa } from "@/lib/remise-sepa-controle";
import { toParisDateString } from "@/lib/date-local";

export const MOIS_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface ReglagesEnvoiComptable {
  emailComptable: string;
  envoiComptableAuto: boolean;
}

export async function reglagesEnvoiComptable(): Promise<ReglagesEnvoiComptable> {
  const snap = await adminDb.collection("settings").doc("centre").get();
  const d = snap.exists ? (snap.data() as any) : {};
  return {
    emailComptable: String(d?.emailComptable || "").trim(),
    envoiComptableAuto: d?.envoiComptableAuto === true,
  };
}

export interface EtatEnvoiComptable {
  mois: string;
  envoye: boolean;
  dernierEnvoi?: { at: string; to: string; declenche: string; pieces: string[]; resume: any };
  nbEnvois: number;
}

export async function etatEnvoiComptable(mois: string): Promise<EtatEnvoiComptable> {
  const snap = await adminDb.collection("envois-comptable").doc(mois).get();
  if (!snap.exists) return { mois, envoye: false, nbEnvois: 0 };
  const d = snap.data() as any;
  const at = d.sentAt?.toDate?.() ? d.sentAt.toDate().toISOString() : String(d.sentAtIso || "");
  return {
    mois, envoye: true, nbEnvois: Number(d.nbEnvois || 1),
    dernierEnvoi: { at, to: String(d.to || ""), declenche: String(d.declenche || ""), pieces: d.pieces || [], resume: d.resume || null },
  };
}

/** Timestamp admin → objet { seconds } tel que les utilitaires client le lisent. */
function normaliserDate(d: any) {
  if (!d) return d;
  if (typeof d.seconds === "number") return { seconds: d.seconds };
  if (typeof d.toDate === "function") return { seconds: Math.floor(d.toDate().getTime() / 1000) };
  return null;
}
export function normaliserDoc(snap: FirebaseFirestore.QueryDocumentSnapshot) {
  const data = snap.data() as any;
  return { id: snap.id, ...data, date: normaliserDate(data.date) };
}

/**
 * Le FEC d'un mois, construit côté serveur : c'est le seul endroit qui lit à
 * la fois la caisse et les écritures Céleris (interdites au navigateur).
 * Même fonction que l'envoi mensuel (fecDuMois) : le fichier téléchargé est
 * celui que reçoit le cabinet.
 */
/** Règles de ventilation des ventes posées sur l'écran Ventilation des ventes. */
export async function chargerReglesVentilation(): Promise<Record<string, string>> {
  const snap = await adminDb.collection("settings").doc("ventilationVentes").get().catch(() => null);
  const regles = snap?.exists ? (snap.data() as any)?.regles : null;
  return regles && typeof regles === "object" ? regles : {};
}

/** Mois tenus dans Céleris (un document par mois importé). */
/** Crédits du relevé du mois, tels que le rapprochement bancaire les a enregistrés. */
async function chargerCreditsReleve(mois: string): Promise<CreditBancaireFec[]> {
  const snap = await adminDb.collection("rapprochements").doc(mois).get().catch(() => null);
  const lignes = snap?.exists ? (snap.data() as any)?.bankLines : null;
  return Array.isArray(lignes) ? lignes : [];
}

async function chargerMoisCeleris(): Promise<string[]> {
  const snap = await adminDb.collection("historiqueComptableCeleris").select().get().catch(() => null);
  return (snap?.docs || []).map((d) => d.id).filter((m) => /^\d{4}-\d{2}$/.test(m));
}

export async function chargerFecMois(mois: string) {
  const [paySnap, encSnap, celerisSnap, club, regles, moisCeleris, tableau, credits] = await Promise.all([
    adminDb.collection("payments").get(),
    adminDb.collection("encaissements").get(),
    adminDb.collection("historiqueComptableCeleris").doc(mois).get().catch(() => null),
    getClubInfo(),
    chargerReglesVentilation(),
    chargerMoisCeleris(),
    // Achats et banque : débits du relevé (Dépenses) et crédits (rapprochement).
    chargerLignesMois(mois).catch((e) => { console.error("[fec] lignes du mois illisibles", e); return null; }),
    chargerCreditsReleve(mois),
  ]);
  const payments = paySnap.docs.map(normaliserDoc);
  const encaissements = encSnap.docs.map(normaliserDoc);
  const celerisDoc = celerisSnap?.exists ? (celerisSnap.data() as any) : null;
  const factures = facturesDuMois(payments, mois).sort((a: any, b: any) => (dateFactureSecondes(a) || 0) - (dateFactureSecondes(b) || 0));
  return fecDuMois({
    mois, factures, encaissements: encaissementsDuMois(encaissements, mois), payments, tousEncaissements: encaissements, moisCeleris,
    celeris: celerisDoc && Array.isArray(celerisDoc.lignes) ? { lignes: celerisDoc.lignes } : null,
    siret: club.siret,
    regles,
    // Tableau illisible ou tronqué (limite atteinte) : pas d'achats ni de
    // banque à moitié — le FEC le signale comme incomplet (bloquants).
    achatsBanque: tableau && !tableau.limite ? { debits: tableau.lignes, credits, avoirs: avoirsDuMois(tableau.pieces, mois) } : null,
  });
}

/**
 * Contrôle de banque du mois : les mouvements du relevé (débits du tableau
 * des opérations, crédits du rapprochement) face au compte 512 du FEC
 * (lib/controle-banque). Lecture seule.
 */
export async function controleBanqueMois(mois: string) {
  const [fec, tableau, credits] = await Promise.all([
    chargerFecMois(mois),
    chargerLignesMois(mois).catch((e) => { console.error("[controle-banque] lignes du mois illisibles", e); return null; }),
    chargerCreditsReleve(mois),
  ]);
  return controleBanqueDepuis(mois, { contenu: fec.contenu, source: fec.source, bloquants: fec.bloquants }, tableau, credits);
}

/**
 * Le même contrôle à partir d'un FEC et d'un relevé déjà chargés : le colis
 * mensuel l'ajoute sans tout relire (demande de Nicolas du 02/12/2026).
 */
export async function controleBanqueDepuis(
  mois: string,
  fec: { contenu: string; source?: string; bloquants?: string[] },
  tableau: Awaited<ReturnType<typeof chargerLignesMois>> | null,
  credits: Awaited<ReturnType<typeof chargerCreditsReleve>>,
) {
  const iso = (d: string) => { const m = String(d || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : String(d || "").slice(0, 10); };
  const debitsDuMois = (tableau?.lignes || []).filter((l) => (l.mois || l.dateOperation?.slice(0, 7)) === mois && Number(l.montant) > 0 && (!l.source || l.source === "releve-bancaire"));
  // Le FEC passe chaque débit sur le compte qui l'a prélevé (banqueDepense) :
  // ceux des comptes FFE (5173, 5174) n'ont rien à faire face au 512.
  const sur512 = (l: (typeof debitsDuMois)[number]) => { const b = banqueDepense(l as SourceBanqueDepense).compte; return !b || b.startsWith("512"); };
  const debits = debitsDuMois.filter(sur512);
  const releve: MouvementReleve[] = [
    ...debits.map((l) => ({
      id: `d-${l.id}`, date: l.dateOperation || `${mois}-28`, libelle: String(l.fournisseur || "Débit"), montant: -Math.abs(Number(l.montant)),
      ...(l.doublonProbable ? { note: "doublon probable du relevé, non repris tant qu'il n'est pas tranché dans Dépenses", horsFec: true } : {}),
    })),
    ...credits.filter((c) => Number(c.amount) > 0 && iso(c.date).startsWith(mois)).map((c, i) => ({
      id: `c-${i}`, date: iso(c.date), libelle: String(c.label || "Crédit"), montant: Number(c.amount),
      ...(c.matchType === "Ignoré" ? { note: "ligne ignorée au rapprochement" } : !c.matched ? { note: "non rapprochée" } : {}),
    })),
  ];
  const c = comparerBanque(releve, lignesBanqueDuFec(fec.contenu));
  const releveImporte = { debits: debits.length, credits: releve.length - debits.length };
  const tableauIncomplet = !tableau || !!tableau.limite;
  const avertissements = avertissementsControle({ ...releveImporte, tableauIncomplet, moisCeleris: fec.source === "celeris", autresComptes: debitsDuMois.length - debits.length });
  const [soldes, bouclage] = [await soldesTresorerie(mois, c), bouclageControle(c)];
  const remisesSepa = await detaillerRemisesSepa(mois, [...c.remisesIncompletes.map((x) => x.releve), ...c.releveSeul].filter((r) => r.montant > 0))
    .catch((e) => { console.error("[controle-banque] remises SEPA illisibles", e); return []; });
  return {
    mois, ...c, remisesSepa,
    releveImporte, tableauIncomplet, avertissements,
    bloquants: fec.bloquants,
    soldes, bouclage,
    texte: texteControleBanque(mois, c, avertissements) + texteSoldesBouclage(soldes, bouclage) + texteRemisesSepa(remisesSepa),
  };
}

/**
 * Soldes de début et de fin du mois saisis dans Trésorerie, pour le compte
 * du Crédit Agricole (512) : le cabinet valide un solde, pas une somme de
 * mouvements (02/12/2026). Null si les soldes ne sont pas saisis.
 */
async function soldesTresorerie(mois: string, c: ControleBanque): Promise<SoldesControle | null> {
  try {
    const d = new Date(`${mois}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1);
    const precedent = d.toISOString().slice(0, 7);
    const [reglages, snap] = await Promise.all([
      adminDb.collection("settings").doc("tresorerie").get(),
      adminDb.collection("tresorerie-releves").where("mois", "in", [precedent, mois]).get(),
    ]);
    const r = reglages.exists ? (reglages.data() as any) : {};
    const comptes: string[] = Array.isArray(r.comptes) && r.comptes.length ? r.comptes.map(String) : ["Compte courant"];
    const compte = choisirCompte512(comptes, Array.isArray(r.horsTotal) ? r.horsTotal.map(String) : []);
    if (!compte) return null;
    const solde = (m: string) => {
      const x = snap.docs.map((doc) => doc.data() as any).find((x) => x.mois === m && String(x.compte || "Compte courant") === compte);
      return x && Number.isFinite(Number(x.montant)) ? Number(x.montant) : null;
    };
    return soldesControle(compte, solde(precedent), solde(mois), c);
  } catch (e) {
    console.error("[controle-banque] soldes de Trésorerie", (e as Error)?.message);
    return null;
  }
}

/**
 * Crédits du relevé que le FEC n'a pas en entier et qui sont une remise SEPA
 * de l'application : le détail échéance par échéance (lib/remise-sepa-controle).
 */
async function detaillerRemisesSepa(mois: string, credits: MouvementReleve[]): Promise<{ releveId: string; numero: number | null; date: string; montant: number; detail: DetailRemiseSepa }[]> {
  if (!credits.length) return [];
  const remises = (await adminDb.collection("remises-sepa").get()).docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  const sortie = [];
  for (const credit of credits) {
    const remise = remisePourCredit(remises, credit);
    if (!remise) continue;
    const echSnap = await adminDb.collection("echeances-sepa").where("remiseId", "==", remise.id).get();
    const echeances = echSnap.docs.map((d) => { const e = d.data(); return { id: d.id, familyName: e.familyName, montant: Number(e.montant) || 0, status: e.status }; });
    const ids = echeances.map((e) => e.id);
    const encaissements: EncaissementSepa[] = [];
    const lire = (d: FirebaseFirestore.QueryDocumentSnapshot) => {
      const e = d.data();
      const sec = e.date?.seconds ?? e.date?._seconds;
      return { id: d.id, sepaEcheanceId: e.sepaEcheanceId || null, montant: Number(e.montant) || 0, dateIso: sec ? toParisDateString(new Date(sec * 1000)) : "", correctionDe: e.correctionDe || null, raison: e.raison || null };
    };
    for (let i = 0; i < ids.length; i += 30) {
      const s = await adminDb.collection("encaissements").where("sepaEcheanceId", "in", ids.slice(i, i + 30)).get();
      encaissements.push(...s.docs.map(lire));
    }
    const encIds = encaissements.map((e) => e.id);
    for (let i = 0; i < encIds.length; i += 30) {
      const s = await adminDb.collection("encaissements").where("correctionDe", "in", encIds.slice(i, i + 30)).get();
      encaissements.push(...s.docs.map(lire));
    }
    sortie.push({ releveId: credit.id, numero: remise.numero ?? null, date: credit.date, montant: credit.montant, detail: detailRemiseSepa({ mois, echeances, encaissements }) });
  }
  return sortie;
}

function texteRemisesSepa(remises: { numero: number | null; date: string; montant: number; detail: DetailRemiseSepa }[]): string {
  const e = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;
  const d = (iso: string) => iso.split("-").reverse().join("/");
  const lignes: string[] = [];
  for (const r of remises) {
    if (!r.detail.lignes.length) continue;
    lignes.push("", `Remise SEPA n° ${r.numero ?? "?"} (relevé du ${d(r.date)}, ${e(r.montant)}) : ${r.detail.ok} échéance(s) en ordre, ${e(r.detail.manque)} absents du FEC du mois :`,
      ...r.detail.lignes.map((l) => `  ${l.famille}  ${e(l.montant)} : ${l.detail}`));
  }
  return lignes.length ? "\n" + lignes.join("\n") : "";
}

/**
 * Le colis d'un mois, assemblé sans être envoyé : utilisé par l'envoi à la
 * comptable et par l'espace du cabinet (téléchargement, lib/acces-cabinet).
 * Mêmes refus : tableau incomplet, mois vide, FEC bloquant.
 */
export async function preparerColisComptable(mois: string): Promise<
  | { ok: true; colis: ReturnType<typeof construireColisComptable>; attachments: { filename: string; content: Buffer; contentType: string }[]; archive: { zip: Uint8Array | null; nb: number; nonJointes: number } | null; club: Awaited<ReturnType<typeof getClubInfo>> }
  | { ok: false; error: string; code: "vide" | "donnees" | "bloquant" }
> {
  const [paySnap, encSnap, depSnap, club, tableau, celerisSnap, creditsReleve] = await Promise.all([
    adminDb.collection("payments").get(),
    adminDb.collection("encaissements").get(),
    adminDb.collection("depenses").where("mois", "==", mois).get(),
    getClubInfo(),
    chargerLignesMois(mois).catch((e) => { console.error("[envoi-comptable] lignes du mois illisibles", e); return null; }),
    // Mois tenu dans Céleris : ses écritures partent avec le colis.
    adminDb.collection("historiqueComptableCeleris").doc(mois).get().catch(() => null),
    chargerCreditsReleve(mois),
  ]);
  if (!tableau || tableau.limite) return { ok: false, code: "donnees", error: "Le tableau des opérations ou des justificatifs est incomplet. Actualisez-le et vérifiez les limites avant l’envoi comptable." };
  const payments = paySnap.docs.map(normaliserDoc);
  const encaissements = encSnap.docs.map(normaliserDoc);
  const depenses = depSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

  const celerisDoc = celerisSnap?.exists ? (celerisSnap.data() as any) : null;
  const celeris = celerisDoc && Array.isArray(celerisDoc.lignes) && celerisDoc.totaux
    ? { lignes: celerisDoc.lignes, totaux: { ht: Number(celerisDoc.totaux.ht) || 0, tva: Number(celerisDoc.totaux.tva) || 0, ttc: Number(celerisDoc.totaux.ttc) || 0 } }
    : null;

  const [regles, moisCeleris] = await Promise.all([chargerReglesVentilation(), chargerMoisCeleris()]);
  const colis = construireColisComptable({ mois, payments, encaissements, depenses, lignesJustificatifs: tableau?.lignes, celeris, siret: club.siret, regles, moisCeleris, creditsReleve, avoirsFournisseurs: tableau ? avoirsDuMois(tableau.pieces, mois) : [] });
  if (colis.resume.nbFactures === 0 && colis.resume.nbEncaissements === 0 && colis.resume.nbDepenses === 0 && !colis.resume.ventilationAchats?.total && !colis.resume.celeris) {
    return { ok: false, code: "vide", error: `Rien à envoyer pour ${nomMoisLong(mois)} : aucune facture, aucun encaissement, aucune dépense.` };
  }

  // Un FEC mal formé ou incomplet ne part pas au cabinet (audit du 03/11/2026) :
  // il serait rejeté à l'import, ou pris pour complet alors qu'il ne l'est pas.
  const bloquants = colis.resume.fec?.bloquants || [];
  if (bloquants.length) {
    return { ok: false, code: "bloquant", error: `FEC de ${nomMoisLong(mois)} non transmis : ${bloquants.join(" ; ")}` };
  }

  // Contrôle de banque joint au colis (02/12/2026) : le même que le bouton de
  // l'écran FEC, sur le FEC qui part. Une erreur ne bloque pas l'envoi.
  const fecPiece = colis.resume.fec ? colis.pieces.find((p) => p.filename === colis.resume.fec!.fichier) : undefined;
  const controle = fecPiece
    ? await controleBanqueDepuis(mois, { contenu: fecPiece.contenu, source: colis.resume.fec!.source, bloquants: colis.resume.fec!.bloquants }, tableau, creditsReleve)
      .catch((e) => { console.error("[envoi-comptable] contrôle de banque", e); return null; })
    : null;
  if (controle) {
    colis.resume.controleBanque = {
      totalReleve: controle.totalReleve, totalFec: controle.totalFec, ecart: controle.ecart, apparies: controle.apparies,
      releveSeul: controle.releveSeul.length, fecSeul: controle.fecSeul.length,
      aExpliquer: controle.releveSeul.length + controle.fecSeul.length + controle.remisesIncompletes.length + controle.montantsDifferents.length,
      resteInexplique: controle.bouclage.reste,
    };
    colis.pieces.push({ filename: `controle-banque_${mois}.txt`, contenu: controle.texte, contentType: "text/plain; charset=utf-8" });
  }
  const pdf = await genererPdfSyntheseCompta({ period: mois, payments: colis.factures, encaissements: colis.encaissements });
  // Les pièces elles-mêmes, en archive : la comptable n'a plus rien à réclamer.
  const archive = tableau ? await archiverPiecesDuMois(tableau.lignes) : null;
  const attachments = [
    ...colis.pieces.map((p) => ({ filename: p.filename, content: Buffer.from(p.contenu, "utf-8"), contentType: p.contentType })),
    { filename: `synthese-compta-${mois}.pdf`, content: pdf, contentType: "application/pdf" },
    ...(archive?.zip ? [{ filename: `pieces_${mois}.zip`, content: Buffer.from(archive.zip), contentType: "application/zip" }] : []),
  ];
  return { ok: true, colis, attachments, archive, club };
}

export async function envoyerEcrituresComptable(params: {
  mois: string;
  declenche: "manuel" | "auto";
  /** Adresse imposée (test) ; sinon celle des paramètres. */
  destinataire?: string;
  message?: string;
  /** Qui déclenche (journal des emails) et reçoit une copie : l'admin qui clique. */
  declenchePar?: { uid?: string; email?: string };
}): Promise<{ ok: true; to: string; copie: string[]; pieces: string[]; resume: any } | { ok: false; error: string; code: "adresse" | "restreint" | "resend" | "vide" | "donnees" | "bloquant" }> {
  const { mois, declenche } = params;
  const reglages = await reglagesEnvoiComptable();
  // Une ou plusieurs adresses (la collaboratrice du cabinet, l'expert en copie).
  const { valides: destinataires, invalides } = adressesComptable(params.destinataire || reglages.emailComptable);
  if (destinataires.length === 0 || invalides.length > 0) {
    return { ok: false, code: "adresse", error: invalides.length
      ? `Adresse(s) de comptable invalide(s) : ${invalides.join(", ")} — corrige-les dans Paramètres → Identité du centre.`
      : "Aucune adresse de comptable valide — renseigne-la dans Paramètres → Identité du centre." };
  }
  const to = destinataires.join(", ");

  await refreshEmailMode();
  const bloquees = destinataires.filter((a) => !isRecipientAllowed(a));
  if (bloquees.length) {
    return { ok: false, code: "restreint", error: `Les emails sont en mode restreint : « ${bloquees.join(", ")} » n'est pas dans la liste blanche. Ajoute l'adresse à EMAIL_ALLOWLIST (Vercel) ou passe EMAIL_RESTRICTED_MODE à off.` };
  }
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) return { ok: false, code: "resend", error: "Clé d'envoi d'email absente (RESEND_API_KEY)." };

  const prepare = await preparerColisComptable(mois);
  if (!prepare.ok) return prepare;
  const { colis, attachments, archive, club } = prepare;
  const nomsPieces = attachments.map((a) => a.filename);

  // Copie au club : l'admin qui clique, et l'adresse de copie générale si
  // elle est réglée. Sans ça, l'envoi ne laissait aucune trace dans la boîte
  // du centre — le gérant ne pouvait ni le relire ni le retrouver.
  const copie = [...new Set([params.declenchePar?.email || "", process.env.RESEND_BCC_EMAIL || ""]
    .map((a) => a.trim().toLowerCase()).filter((a) => a && !destinataires.includes(a)))];
  const subject = `${club.nom} — écritures comptables ${nomMoisLong(mois)}`;
  const sentBy = params.declenchePar?.uid || (declenche === "auto" ? "system" : "admin");

  const resend = new Resend(resendKey);
  const envoi = await resend.emails.send({
    from: process.env.RESEND_FROM_EMAIL || "Centre Equestre <onboarding@resend.dev>",
    replyTo: REPLY_TO,
    to: destinataires,
    ...(copie.length ? { bcc: copie } : {}),
    subject,
    html: corpsEmailComptable({ mois, resume: colis.resume, pieces: nomsPieces, nomCentre: club.nom, message: params.message, archive: archive ? { nb: archive.nb, nonJointes: archive.nonJointes } : undefined }),
    attachments,
  });
  if (envoi.error) {
    await logEmail({ to, subject, context: "envoi_comptable", template: "ecrituresComptables", status: "failed", error: String(envoi.error.message || envoi.error).slice(0, 500), sentBy });
    return { ok: false, code: "resend", error: `Envoi refusé par Resend : ${envoi.error.message || String(envoi.error)}` };
  }
  // Journal des emails : le colis y figure comme n'importe quel envoi.
  await logEmail({ to: [...destinataires, ...copie], subject, context: "envoi_comptable", template: "ecrituresComptables", status: "sent", sentBy });

  await adminDb.collection("envois-comptable").doc(mois).set({
    mois, to, copie, declenche,
    pieces: nomsPieces,
    resume: colis.resume,
    sentAt: FieldValue.serverTimestamp(),
    sentAtIso: new Date().toISOString(),
    nbEnvois: FieldValue.increment(1),
    resendId: envoi.data?.id || null,
  }, { merge: true });

  return { ok: true, to, copie, pieces: nomsPieces, resume: colis.resume };
}
