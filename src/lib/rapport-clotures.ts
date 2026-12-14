import { verifierClotures } from "./verifier-clotures";

type Recu = Parameters<typeof verifierClotures>[1][number];
type Cloture = Parameters<typeof verifierClotures>[0][number];
type Ligne = { readonly id: string; data(): Record<string, unknown> };

const textes = ["paymentId", "familyId", "familyName", "modeLabel", "ref", "activityTitle", "raison", "correctionDe"] as const;
export const champsRecu = ["date", "montant", "mode", ...textes];
export const champsCloture = ["date", "numero", "encaissementIds", "encaissementHashes", "totauxParMode", "totalGeneral", "hash", "previousClotureHash"];

const formatParis = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
function jourParis(sec: number) {
  const champs = Object.fromEntries(formatParis.formatToParts(new Date(sec * 1000)).map(p => [p.type, p.value]));
  return `${champs.year}-${champs.month}-${champs.day}`;
}
function jourValide(j: unknown): j is string {
  if (typeof j !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(j)) return false;
  const t = new Date(j + "T00:00:00Z");
  return Number.isFinite(t.getTime()) && t.toISOString().slice(0, 10) === j;
}
function numerique(v: unknown) {
  return typeof v === "number" && Number.isFinite(v) ? v : Number.NaN;
}
function chaines(v: unknown): string[] | null {
  return Array.isArray(v) && v.every(x => typeof x === "string") ? v : null;
}
function recu(d: Ligne): Recu {
  const x = d.data();
  const sec = (typeof x.date === "object" && x.date !== null ? (x.date as { seconds?: unknown }).seconds : undefined);
  // Même seconde que l'algorithme historique. Pas de date de substitution
  // pour un reçu dont l'ancien horodatage ne peut pas être reproduit.
  const secValide = typeof sec === "number" && Number.isSafeInteger(sec) && sec !== 0 && Math.abs(sec) <= 8_640_000_000_000;
  const montant = typeof x.montant === "string" && x.montant.trim() ? Number(x.montant) : numerique(x.montant);
  const props: Partial<Recu> = {};
  let textesValides = true;
  for (const k of textes) {
    if (typeof x[k] === "string") props[k] = x[k];
    else if (x[k] !== undefined && x[k] !== null) textesValides = false;
  }
  return {
    ...props, id: d.id, dateSecondes: secValide ? sec : undefined, jourParis: secValide ? jourParis(sec) : undefined,
    montant: textesValides ? montant : Number.NaN, mode: typeof x.mode === "string" ? x.mode : "",
  };
}
function cloture(d: Ligne): Cloture {
  const x = d.data();
  const totaux = x.totauxParMode;
  return { date: jourValide(x.date) ? x.date : "", numero: numerique(x.numero),
    encaissementIds: chaines(x.encaissementIds), encaissementHashes: chaines(x.encaissementHashes),
    totalGeneral: numerique(x.totalGeneral),
    totauxParMode: typeof totaux === "object" && totaux !== null && !Array.isArray(totaux) ? totaux as Record<string, number> : { invalide: Number.NaN },
    hash: typeof x.hash === "string" ? x.hash : "",
    previousClotureHash: typeof x.previousClotureHash === "string" ? x.previousClotureHash : x.previousClotureHash === null ? null : "invalide",
  };
}

export async function rapportClotures(z: readonly Ligne[], e: readonly Ligne[]) {
  const recus = e.map(recu);
  const lectures = await verifierClotures(z.map(cloture), recus);
  const datesNonVerifiables = recus.filter(r => !r.jourParis).length;
  return { cloturesLues: z.length, ecrituresLues: e.length, datesNonVerifiables,
    lignes: lectures.map(l => ({
      date: l.date || null, numero: Number.isSafeInteger(l.numero) && l.numero > 0 ? l.numero : null,
      contenu: l.contenu, sceau: l.sceau, lien: l.lien,
      nonInclus: l.date && datesNonVerifiables === 0 ? l.nonInclus : null,
    })) };
}
