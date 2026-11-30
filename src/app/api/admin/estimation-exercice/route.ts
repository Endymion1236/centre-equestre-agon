/**
 * GET /api/admin/estimation-exercice?de=AAAA-MM&a=AAAA-MM — dépenses du
 * tableau des opérations par mois, presque hors taxes, pour l'estimation du
 * résultat de l'exercice (lib/estimation-exercice).
 *
 * Par mois : `depensesTTC` = charges suivies (hors personnel, immobilisation,
 * avance FFE, exclues, retraite/PER) et `tvaDeductible` = la TVA déductible
 * justifiée sur les autres biens et services (lib/bilan-justificatifs) ;
 * `parPoste` = les mêmes charges, HT (TVA justifiée retirée), rangées dans
 * les postes du projet à trois ans d'après leur compte (lib/cockpit-exercice). Le
 * chiffre d'affaires et la masse salariale viennent de /api/admin/resultat.
 * Lecture seule. Auth admin.
 */
import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/api-auth";
import { chargerLignesMois } from "@/lib/lignes-mois";
import { deductibleParNature, tvaJustifiee } from "@/lib/bilan-justificatifs";
import { ventilerDepense } from "@/lib/plan-comptable-achats";
import { posteDuCompte } from "@/lib/cockpit-exercice";
import { messageErreur } from "@/lib/message-erreur";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MOIS_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const PER = "Retraite / PER — à vérifier";

function suivants(de: string, a: string): string[] {
  const out: string[] = [];
  let [y, m] = de.split("-").map(Number);
  while (out.length < 12) {
    const mois = `${y}-${String(m).padStart(2, "0")}`;
    if (mois > a) break;
    out.push(mois);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const de = String(req.nextUrl.searchParams.get("de") || ""), a = String(req.nextUrl.searchParams.get("a") || "");
  if (!MOIS_RE.test(de) || !MOIS_RE.test(a) || de > a) return NextResponse.json({ error: "Période invalide" }, { status: 400 });
  try {
    const mois = suivants(de, a);
    const resultats = await Promise.all(mois.map(async (m) => {
      const { lignes } = await chargerLignesMois(m);
      const charges = lignes.filter((l) => l.suivie !== false && !l.rapprochementExclu && !l.depensePersonnelle && !l.immobilisation && !l.avanceFfe && l.poste !== PER);
      const depensesTTC = Math.round(charges.reduce((s, l) => s + (Number(l.montant) || 0), 0) * 100) / 100;
      const parPoste: Record<string, number> = {};
      for (const l of charges) {
        const ht = (Number(l.montant) || 0) - (tvaJustifiee(l) ?? 0);
        const v = ventilerDepense(l as any);
        const id = v.compte ? posteDuCompte(v.compte) : "autres";
        if (!id) continue;
        parPoste[id] = Math.round(((parPoste[id] || 0) + ht) * 100) / 100;
      }
      return { mois: m, depensesTTC, tvaDeductible: deductibleParNature(charges).autresBiensServices, parPoste };
    }));
    return NextResponse.json({ mois: resultats }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return NextResponse.json({ error: messageErreur(e) }, { status: 500 });
  }
}
