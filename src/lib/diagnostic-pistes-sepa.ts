export type Commande = { id: string; orderId?: string; aExaminer: boolean };
export type Echeance = { id: string; paymentId?: unknown; orderId?: unknown; montant?: unknown; status?: unknown };
export type Recu = { id?: string; paymentId?: unknown; sepaEcheanceId?: unknown; montant?: unknown; mode?: unknown; correctionDe?: unknown; retablitDe?: unknown; isAvoir?: unknown; isApportCaisse?: unknown; isVersementBanque?: unknown };
const LIMITE = 5000;
const texte = (v: unknown): v is string => typeof v === "string" && !!v.trim();
function cents(v: unknown) {
  if (typeof v !== "number") return null;
  const n = Math.round(v * 100);
  return n > 0 && Number.isSafeInteger(n) && Math.abs(v * 100 - n) < 1e-6 ? n : null;
}
function indexer<T>(lignes: readonly T[], cle: (l: T) => unknown) {
  const index = new Map<string, T[]>();
  for (const l of lignes) {
    const k = cle(l);
    if (!texte(k)) continue;
    const groupe = index.get(k);
    if (groupe) groupe.push(l);
    else index.set(k, [l]);
  }
  return index;
}
/** Diagnostic uniquement. Ne classe jamais un paiement comme confirmé.
 * aExaminer sélectionne le mois ; toutes les commandes restent dans l'index des références. */
export function pistesSepa(commandes: readonly Commande[], echeances: readonly Echeance[], recus: readonly Recu[], complet: boolean) {
  if (!complet || [commandes.length, echeances.length, recus.length].some(n => n > LIMITE)) return null;
  const ids = indexer(commandes, c => c.id);
  if (ids.size !== commandes.length) return null;
  const echeancesIds = indexer(echeances, e => e.id);
  if (echeancesIds.size !== echeances.length) return null;
  const parOrder = indexer(commandes, c => c.orderId);
  const recusParEcheance = indexer(recus, r => r.sepaEcheanceId);
  const recusCorriges = new Set(recus.flatMap(r => [r.correctionDe, r.retablitDe]).filter(texte));
  const liensDirects = new Set(recus.map(r => r.paymentId).filter(texte));
  const absentes = new Set(commandes.filter(c => c.aExaminer && !liensDirects.has(c.id)).map(c => c.id));
  const pistes = new Set<string>(), ambigues = new Set<string>();
  for (const e of echeances) {
    const groupe = recusParEcheance.get(e.id);
    if (!groupe?.length) continue;
    const related = texte(e.orderId) ? parOrder.get(e.orderId) ?? [] : [];
    const direct = texte(e.paymentId) ? ids.get(e.paymentId)?.[0] : undefined;
    const impliques = new Set([direct?.id, ...related.map(c => c.id)].filter(texte));
    if (![...impliques].some(id => absentes.has(id))) continue;
    const c = direct ?? (related.length === 1 ? related[0] : undefined);
    const r = groupe[0], ce = cents(e.montant);
    if (!c || (texte(e.paymentId) && !direct) ||
        (texte(e.orderId) && (related.length !== 1 || related[0].id !== c.id)) ||
        groupe.length !== 1 || (r.id !== undefined && recusCorriges.has(r.id)) || texte(r.paymentId) || e.status !== "preleve" ||
        r.mode !== "prelevement_sepa" || ce === null || cents(r.montant) !== ce ||
        r.correctionDe || r.retablitDe || r.isAvoir || r.isApportCaisse || r.isVersementBanque) {
      for (const id of impliques) if (absentes.has(id)) ambigues.add(id);
      continue;
    }
    pistes.add(c.id);
  }
  let pisteSepaUnique = 0;
  for (const id of pistes) if (!ambigues.has(id)) pisteSepaUnique++;
  return { sansLienDirect: absentes.size, pisteSepaUnique, pisteSepaAmbigue: ambigues.size,
    sansPisteSepa: absentes.size - pisteSepaUnique - ambigues.size };
}
