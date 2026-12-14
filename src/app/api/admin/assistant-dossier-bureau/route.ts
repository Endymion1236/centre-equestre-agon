import { perimetreBureauRecette } from "@/lib/assistant-bureau-perimetre-recette";
import {actionDossierBureau,lireDossierBureauSansReservation} from "@/lib/assistant-inscription-bureau";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};

export async function GET(req:Request) {
  if(!perimetreBureauRecette())
    return Response.json({erreur:"indisponible"},{headers,status:404});
  const auth=req.headers.get("authorization")?.match(/^Bearer (\S{1,10000})$/i);
  if(!auth)return Response.json({erreur:"non_authentifie"},{headers,status:401});
  try {
    const resultat=await lireDossierBureauSansReservation(auth[1]);
    if(resultat.ok&&resultat.dossier)return Response.json(resultat.dossier,{headers});
    if(resultat.ok)return Response.json({erreur:"indisponible"},{headers,status:404});
    const erreur=resultat.raison;
    const status=erreur==="interdit"?403:erreur==="indisponible"||erreur==="pas_de_dossier"?404:409;
    return Response.json({erreur},{headers,status});
  }catch{
    return Response.json({erreur:"verification_indisponible"},{headers,status:500});
  }
}

export async function POST(req: Request) {
  if (!perimetreBureauRecette())
    return Response.json({erreur:"indisponible"},{headers,status:404});
  const auth=req.headers.get("authorization")?.match(/^Bearer (\S{1,10000})$/i);
  if(!auth)return Response.json({erreur:"non_authentifie"},{headers,status:401});
  const body: unknown=await req.json().catch(()=>null);
  if(!body||typeof body!=="object"||Object.keys(body).length!==1||!("action" in body)||
    (body.action!=="preparer"&&body.action!=="retenir"&&body.action!=="liberer"&&body.action!=="inscrire"&&body.action!=="inscrire_direct"&&body.action!=="annuler"))
    return Response.json({erreur:"action_invalide"},{headers,status:400});
  try {
    const resultat=await actionDossierBureau(body.action,auth[1]);
    if(resultat.ok)return Response.json({
      rejoue:resultat.rejoue,
      ...("dossier" in resultat&&resultat.dossier?{dossier:resultat.dossier}:{}),
    },{headers});
    const erreur=resultat.raison;
    const status=erreur==="interdit"?403:erreur==="indisponible"||erreur==="pas_de_dossier"?404:409;
    return Response.json({erreur},{headers,status});
  }catch{
    return Response.json({erreur:"verification_indisponible"},{headers,status:500});
  }
}
