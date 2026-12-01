/**
 * src/lib/recap-cartes.ts — récapitulatif mensuel des frais d'encaissement
 * par carte (Crédit Agricole) face aux encaissements carte de l'application.
 *
 * Demande de Nicolas (01/12/2026) : « tu déposes ce récapitulatif chaque mois,
 * et l'application compare automatiquement terminal et en ligne avec ce
 * qu'elle a encaissé, et te montre l'écart ».
 *
 * Le récapitulatif liste, contrat par contrat, ce que la banque a reçu par
 * carte dans le mois (nombre et montant) et ce qu'elle a pris de commission.
 * Le club a trois contrats « paiement de proximité » (le terminal, dont le
 * sans-contact) et un « paiement à distance » (e-commerce CAWL, le paiement
 * en ligne des familles). Côté application : `cb_terminal` pour le terminal ;
 * `cb_online`, `cb_cawl` et l'ancien `cb` pour le paiement en ligne — mêmes
 * canaux que le rapprochement (`CANAUX_REMISE_CARTE`).
 *
 * Pur (tests/unit/recap-cartes.test.ts).
 */

export type CanalCarte = "terminal" | "en-ligne";

export const LIBELLE_CANAL: Record<CanalCarte, string> = { terminal: "Terminal du club", "en-ligne": "Paiement en ligne (CAWL)" };

/** Modes d'encaissement de l'application, par canal (comme le rapprochement). */
export const MODES_DU_CANAL: Record<CanalCarte, string[]> = {
  terminal: ["cb_terminal"],
  "en-ligne": ["cb_online", "cb_cawl", "cb"],
};

export const canalDuMode = (mode: unknown): CanalCarte | null => {
  const m = String(mode ?? "");
  return MODES_DU_CANAL.terminal.includes(m) ? "terminal" : MODES_DU_CANAL["en-ligne"].includes(m) ? "en-ligne" : null;
};

export interface ContratRecap {
  numero: string;
  libelle: string;
  canal: CanalCarte;
  nombre: number;
  montant: number;
  commissions: number;
}

export interface ServiceRecap { libelle: string; ht: number; tva: number; ttc: number }

export interface RecapCartes {
  /** Mois couvert (AAAA-MM). */
  mois: string;
  periodeDebut: string;
  periodeFin: string;
  contrats: ContratRecap[];
  services: ServiceRecap[];
  total: { nombre: number; montant: number; commissions: number };
  /** Ce qui ne colle pas dans la lecture (sommes, période) : à vérifier sur le PDF. */
  avertissements: string[];
}

const c2 = (n: number) => Math.round(n * 100) / 100;
const nombre = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const s = String(v ?? "").replace(/\s| |€/g, "").replace(",", ".");
  return s === "" ? NaN : Number(s);
};
const dateIso = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{2})[./](\d{2})[./](\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};

/**
 * Canal d'un contrat d'après sa rubrique et son libellé : « paiement à
 * distance », « e-commerce », CAWL → en ligne ; le reste (proximité, avec ou
 * sans contact) → terminal.
 */
export function canalDuContrat(type: unknown, libelle: unknown): CanalCarte {
  const t = `${type ?? ""} ${libelle ?? ""}`;
  return /distance|e-?commerce|cawl|en ligne|vad\b/i.test(t) ? "en-ligne" : "terminal";
}

/**
 * Relit la réponse de la lecture du PDF : nombres vérifiés, canal de chaque
 * contrat, contrôle des sommes. Rend null quand rien d'exploitable.
 */
export function lireRecap(v: unknown): RecapCartes | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, any>;
  const periodeDebut = dateIso(d.periodeDebut), periodeFin = dateIso(d.periodeFin);
  const avertissements: string[] = [];
  const contrats: ContratRecap[] = (Array.isArray(d.contrats) ? d.contrats : []).map((c: any) => ({
    numero: String(c?.numero ?? "").replace(/\D/g, "").slice(0, 20),
    libelle: String(c?.libelle ?? "").trim().slice(0, 80),
    canal: canalDuContrat(c?.type, c?.libelle),
    nombre: Math.round(nombre(c?.nombre)),
    montant: c2(nombre(c?.montant)),
    commissions: c2(nombre(c?.commissions)),
  })).filter((c: ContratRecap) => Number.isFinite(c.montant) && Number.isFinite(c.nombre));
  contrats.forEach((c) => { if (!Number.isFinite(c.commissions)) c.commissions = 0; });
  if (!contrats.length || !periodeDebut) return null;

  const services: ServiceRecap[] = (Array.isArray(d.services) ? d.services : []).map((s: any) => {
    const ht = c2(nombre(s?.ht)), tva = c2(nombre(s?.tva));
    const ttc = Number.isFinite(nombre(s?.ttc)) ? c2(nombre(s?.ttc)) : c2((ht || 0) + (tva || 0));
    return { libelle: String(s?.libelle ?? "").trim().slice(0, 80), ht: Number.isFinite(ht) ? ht : 0, tva: Number.isFinite(tva) ? tva : 0, ttc };
  }).filter((s: ServiceRecap) => s.libelle && Number.isFinite(s.ttc));

  const somme = { nombre: contrats.reduce((s, c) => s + c.nombre, 0), montant: c2(contrats.reduce((s, c) => s + c.montant, 0)), commissions: c2(contrats.reduce((s, c) => s + c.commissions, 0)) };
  const t = d.total || {};
  const total = {
    nombre: Number.isFinite(nombre(t.nombre)) ? Math.round(nombre(t.nombre)) : somme.nombre,
    montant: Number.isFinite(nombre(t.montant)) ? c2(nombre(t.montant)) : somme.montant,
    commissions: Number.isFinite(nombre(t.commissions)) ? c2(nombre(t.commissions)) : somme.commissions,
  };
  if (Math.abs(total.montant - somme.montant) > 0.01 || total.nombre !== somme.nombre)
    avertissements.push(`Les contrats lus font ${somme.nombre} paiements pour ${fr(somme.montant)}, le total du document ${total.nombre} pour ${fr(total.montant)} : vérifiez la lecture sur le PDF.`);
  for (const s of services) if (Math.abs(s.ht + s.tva - s.ttc) > 0.01) avertissements.push(`« ${s.libelle} » : HT + TVA ne font pas le total lu (${fr(s.ttc)}).`);

  const mois = periodeDebut.slice(0, 7);
  if (periodeFin && periodeFin.slice(0, 7) !== mois) avertissements.push(`La période lue va du ${frDate(periodeDebut)} au ${frDate(periodeFin)} : sur deux mois.`);
  return { mois, periodeDebut, periodeFin, contrats, services, total, avertissements };
}

const fr = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;
const frDate = (iso: string) => iso.split("-").reverse().join("/");

/** Un encaissement de l'application, réduit à ce qui sert à la comparaison. */
export interface EncaissementCarte {
  montant: number;
  mode: string;
  /** Jour en heure de Paris (AAAA-MM-JJ). */
  jour: string;
  /** Écriture de correction (contre-passation ou remplacement). */
  correctionDe?: string | null;
}

export interface ComparaisonCanal {
  canal: CanalCarte;
  libelle: string;
  banque: { nombre: number; montant: number; commissions: number; tauxCommission: number };
  application: {
    /** Paiements carte enregistrés (hors corrections). */
    nombre: number;
    /** Montant net : paiements + corrections du mois. */
    montant: number;
    /** Somme des corrections du mois (contre-passations, remplacements). */
    corrections: number;
    parJour: { jour: string; nombre: number; montant: number }[];
  };
  /** Application − banque : positif = l'application a plus que la banque. */
  ecart: number;
  ecartNombre: number;
  ok: boolean;
}

/** Le récapitulatif face aux encaissements carte du même mois. */
export function comparerRecap(recap: RecapCartes, encaissements: EncaissementCarte[]) {
  const duMois = encaissements.filter((e) => e.jour.slice(0, 7) === recap.mois);
  const canaux: ComparaisonCanal[] = (["terminal", "en-ligne"] as CanalCarte[]).map((canal) => {
    const contrats = recap.contrats.filter((c) => c.canal === canal);
    const banque = {
      nombre: contrats.reduce((s, c) => s + c.nombre, 0),
      montant: c2(contrats.reduce((s, c) => s + c.montant, 0)),
      commissions: c2(contrats.reduce((s, c) => s + c.commissions, 0)),
      tauxCommission: 0,
    };
    banque.tauxCommission = banque.montant > 0 ? Math.round((banque.commissions / banque.montant) * 10000) / 100 : 0;
    const encs = duMois.filter((e) => canalDuMode(e.mode) === canal);
    const paiements = encs.filter((e) => !e.correctionDe);
    const corrections = c2(encs.filter((e) => e.correctionDe).reduce((s, e) => s + (Number(e.montant) || 0), 0));
    const jours = new Map<string, { jour: string; nombre: number; montant: number }>();
    for (const e of encs) {
      const j = jours.get(e.jour) ?? { jour: e.jour, nombre: 0, montant: 0 };
      if (!e.correctionDe) j.nombre += 1;
      j.montant = c2(j.montant + (Number(e.montant) || 0));
      jours.set(e.jour, j);
    }
    const montant = c2(encs.reduce((s, e) => s + (Number(e.montant) || 0), 0));
    const ecart = c2(montant - banque.montant);
    return {
      canal, libelle: LIBELLE_CANAL[canal], banque,
      application: { nombre: paiements.length, montant, corrections, parJour: [...jours.values()].sort((a, b) => a.jour.localeCompare(b.jour)) },
      ecart, ecartNombre: paiements.length - banque.nombre, ok: Math.abs(ecart) < 0.01,
    };
  });
  const services = {
    ht: c2(recap.services.reduce((s, x) => s + x.ht, 0)),
    tva: c2(recap.services.reduce((s, x) => s + x.tva, 0)),
    ttc: c2(recap.services.reduce((s, x) => s + x.ttc, 0)),
  };
  return {
    mois: recap.mois,
    canaux,
    ecartTotal: c2(canaux.reduce((s, c) => s + c.ecart, 0)),
    /** Frais du mois : commissions (sans TVA) + services (avec TVA). */
    frais: { commissions: recap.total.commissions, services, total: c2(recap.total.commissions + services.ttc) },
    /** Écart qui disparaît en échangeant les canaux : paiement saisi dans le mauvais mode. */
    inversionProbable: canaux.every((c) => !c.ok) && Math.abs(canaux[0].ecart + canaux[1].ecart) < 0.01,
  };
}

export type ComparaisonRecap = ReturnType<typeof comparerRecap>;
