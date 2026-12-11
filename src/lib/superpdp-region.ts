/**
 * src/lib/superpdp-region.ts — d'où partent les appels à Super PDP.
 *
 * Email de Super PDP du 11/12/2026 : filtrage géographique obligatoire à
 * partir du 20/12/2026 au soir, seules les adresses IP de l'Union européenne
 * passent. Les fonctions Vercel tournent par défaut aux États-Unis (iad1,
 * Washington) : chaque route qui appelle Super PDP déclare donc
 * `export const preferredRegion = "cdg1"` (Paris). Le test
 * tests/unit/superpdp-region.test.ts refuse toute route qui importe le client
 * Super PDP sans région européenne, et l'écran Super PDP affiche la région
 * réellement utilisée (`VERCEL_REGION`).
 *
 * Sans import : lisible côté navigateur.
 */

/** Régions Vercel situées dans l'Union européenne. */
export const REGIONS_UE: Record<string, string> = {
  cdg1: "Paris",
  fra1: "Francfort",
  dub1: "Dublin",
  arn1: "Stockholm",
};

/** La région à déclarer dans les routes (même valeur que les `preferredRegion`). */
export const REGION_SUPERPDP = "cdg1";

export function etatRegion(region: string | null | undefined): { connue: boolean; dansUE: boolean; libelle: string } {
  const r = String(region || "").trim().toLowerCase();
  if (!r || r === "dev1") return { connue: false, dansUE: false, libelle: "inconnue (hors Vercel)" };
  const ville = REGIONS_UE[r];
  return { connue: true, dansUE: !!ville, libelle: ville ? `${ville} (${r})` : `hors Union européenne (${r})` };
}
