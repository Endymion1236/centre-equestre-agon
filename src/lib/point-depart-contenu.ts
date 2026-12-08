import { createHash } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { mesurer } from "./point-depart-versions";

// Même liste que les MAJ autorisées sur encaissements dans firestore.rules.
// Au premier niveau seulement : toute autre donnée lue entre dans la comparaison.
const POINTAGE = new Set(["remiseId", "reconciledByBank", "reconciledAt"]);
export type Ligne = { id: string; seconds: number; nanoseconds: number; donnees: unknown };

function estMap(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null &&
    [Object.prototype, null].includes(Object.getPrototypeOf(v));
}

function canonique(v: unknown, profondeur = 0): unknown {
  if (profondeur > 20) throw new Error("Profondeur inattendue");
  if (v === null) return ["null"];
  if (typeof v === "boolean" || typeof v === "string") return [typeof v, v];
  if (typeof v === "number" && Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v)))
    return ["number", Object.is(v, -0) ? "-0" : v];
  if (v instanceof Timestamp) return ["timestamp", v.seconds, v.nanoseconds];
  if (Buffer.isBuffer(v)) return ["bytes", v.toString("base64")];
  if (Array.isArray(v)) return ["array", Array.from(v, e => canonique(e, profondeur + 1))];
  if (estMap(v)) return ["map", Object.keys(v).sort().map(k => [k, canonique(v[k], profondeur + 1)])];
  throw new Error("Type non pris en charge");
}

export function mesurerContenu(lignes: readonly Ligne[], complet: boolean) {
  const versions = mesurer(lignes, complet);
  if (!versions.ok) return versions;
  try {
    const h = createHash("sha256").update("assistant-contenu-archive-hors-pointage-v1\n");
    const triees = lignes.slice().sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const { id, donnees } of triees) {
      if (!estMap(donnees)) throw new Error("Écriture inattendue");
      const projection = Object.fromEntries(Object.entries(donnees).filter(([k]) => !POINTAGE.has(k)));
      h.update(JSON.stringify([id, canonique(projection)]) + "\n");
    }
    return { ok: true, versions: versions.repere, contenu: {
      schema: 1, nombre: lignes.length, empreinte: h.digest("hex"),
    } } as const;
  } catch {
    return { ok: false, raison: "contenu_non_pris_en_charge" } as const;
  }
}
