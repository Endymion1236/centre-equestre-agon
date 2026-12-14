import { validerBureauApresControleRecette, validationGroupeeRecetteActive } from "@/lib/assistant-inscription-bureau";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: Request) {
  if (!validationGroupeeRecetteActive())
    return Response.json({ erreur: "indisponible" }, { headers, status: 404 });
  const auth = req.headers.get("authorization")?.match(/^Bearer (\S{1,10000})$/i);
  if (!auth) return Response.json({ erreur: "non_authentifie" }, { headers, status: 401 });
  const body: unknown = await req.json().catch(() => null);
  if (!body||typeof body!=="object"||Object.keys(body).length!==1||!("confirmation" in body)||
      typeof body.confirmation!=="string"||!(/^[a-f0-9]{64}$/).test(body.confirmation))
    return Response.json({ erreur: "confirmation_invalide" }, { headers, status: 400 });
  try {
    const resultat = await validerBureauApresControleRecette(auth[1],body.confirmation);
    if (resultat.ok && resultat.dossier)
      return Response.json({ dossier: resultat.dossier, rejoue: resultat.rejoue }, { headers });
    if (resultat.ok) return Response.json({ erreur: "indisponible" }, { headers, status: 404 });
    const erreur = resultat.raison;
    return Response.json({ erreur }, { headers, status: erreur==="indisponible"?404:erreur==="interdit"?403:409 });
  } catch {
    return Response.json({ erreur: "validation_indisponible" }, { headers, status: 500 });
  }
}
