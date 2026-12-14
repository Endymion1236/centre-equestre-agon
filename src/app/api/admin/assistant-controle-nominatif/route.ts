import { verifierDossierNominatifSansEcriture } from "@/lib/assistant-inscription-bureau";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

/** Aucune méthode de modification : la route ne fait que rendre un constat. */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization")?.match(/^Bearer (\S{1,10000})$/i);
  if (!auth) return Response.json({ erreur: "non_authentifie" }, { headers, status: 401 });
  try {
    const resultat = await verifierDossierNominatifSansEcriture(auth[1]);
    if (resultat.ok && resultat.dossier)
      return Response.json({ ...resultat.dossier, lectureSeule: true }, { headers });
    if (resultat.ok) return Response.json({ erreur: "indisponible" }, { headers, status: 404 });
    const erreur = resultat.raison;
    const status = erreur === "interdit" ? 403 : erreur === "indisponible" ? 404 : 409;
    return Response.json({ erreur }, { headers, status });
  } catch {
    return Response.json({ erreur: "verification_indisponible" }, { headers, status: 500 });
  }
}
