type Commande = { id: string; aExaminer: boolean; paymentRef?: unknown; paidAmount?: unknown };
type Ecriture = { id: string; paymentId?: unknown; ref?: unknown; mode?: unknown; montant?: unknown;
  correctionDe?: unknown; retablitDe?: unknown; isAvoir?: unknown; isApportCaisse?: unknown; isVersementBanque?: unknown };
export type Trace = { paymentId?: unknown; source?: unknown; amountCents?: unknown };
const idValide = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.trim() === v;
const refCawl = (v: unknown): v is string => idValide(v) && /^CAWL-[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(v);
function centimes(v: unknown) {
  if (typeof v !== "number") return null;
  const n = Math.round(v * 100);
  return n > 0 && Number.isSafeInteger(n) && Math.abs(v * 100 - n) < 1e-6 ? n : null;
}
function indexer<T>(lignes: readonly T[], cle: (l: T) => unknown) {
  const idx = new Map<string, T[]>();
  for (const l of lignes) {
    const k = cle(l);
    if (!idValide(k)) continue;
    const g = idx.get(k);
    if (g) g.push(l); else idx.set(k, [l]);
  }
  return idx;
}
/** Les empreintes de traitement CAWL ne sont pas un relevé bancaire.
 * Ne jamais appeler une route de récupération pour produire ce bilan. */
export function pistesCarte(commandes: readonly Commande[], journal: readonly Ecriture[], traces: readonly Trace[], complet: boolean) {
  if (!complet || [commandes,journal,traces].some(a=>a.length>5000) ||
      indexer(commandes,c=>c.id).size !== commandes.length ||
      indexer(journal,j=>j.id).size !== journal.length) return null;
  const parRef = indexer(commandes,c=>refCawl(c.paymentRef)?c.paymentRef:null);
  const recuParRef = indexer(journal,j=>refCawl(j.ref)?j.ref:null);
  const tracesParCommande = indexer(traces,t=>t.paymentId);
  const liensDirects = new Set(journal.map(j=>j.paymentId).filter(idValide));
  const retouches = new Set(journal.flatMap(j=>[j.correctionDe,j.retablitDe]).filter(idValide));
  const bilan = { commandesSansLien:0, pisteCarte:0, ambiguite:0, traceSeule:0, sansIndiceCarte:0 };
  for (const c of commandes) {
    if (!c.aExaminer || liensDirects.has(c.id)) continue;
    bilan.commandesSansLien++;
    if (refCawl(c.paymentRef)) {
      const collisions = parRef.get(c.paymentRef) ?? [];
      const lignes = recuParRef.get(c.paymentRef) ?? [];
      if (collisions.length > 1 || lignes.length > 1) { bilan.ambiguite++; continue; }
      if (lignes.length === 1) {
        const j = lignes[0], m = centimes(j.montant), total = centimes(c.paidAmount);
        if (j.mode !== "cb_online" || (j.paymentId != null && j.paymentId !== "") ||
            j.correctionDe || j.retablitDe || retouches.has(j.id) || j.isAvoir ||
            j.isApportCaisse || j.isVersementBanque || m === null || total === null || m > total) bilan.ambiguite++;
        else bilan.pisteCarte++;
        continue;
      }
    }
    const verrous = tracesParCommande.get(c.id) ?? [];
    if (verrous.some(t => (t.source === "webhook" || t.source === "status" || t.source === "cron-mit") &&
        typeof t.amountCents === "number" && Number.isSafeInteger(t.amountCents) && t.amountCents > 0)) bilan.traceSeule++;
    else bilan.sansIndiceCarte++;
  }
  return bilan;
}
