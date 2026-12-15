import { configSuiviNominatif } from "@/lib/assistant-bureau-controle-nominatif";
import { muterDossierNominatif, relireDossierNominatif } from "@/lib/assistant-inscription-bureau";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control":"private, no-store" };
const bearer = (req:Request) => req.headers.get("authorization")?.match(/^Bearer (\S{1,10000})$/i)?.[1];
const refuse = (erreur:string,status:number) => Response.json({erreur},{headers,status});

async function traiter(work:()=>ReturnType<typeof relireDossierNominatif>) {
  try {
    const r=await work();
    if(r.ok&&r.dossier) return Response.json({dossier:r.dossier,rejoue:r.rejoue},{headers});
    if(r.ok) return refuse("indisponible",404);
    return refuse(r.raison,r.raison==="indisponible"||r.raison==="pas_de_dossier"?404:r.raison==="interdit"?403:409);
  } catch {
    return refuse("verification_indisponible",500);
  }
}

export async function GET(req:Request) {
  if(!configSuiviNominatif())return refuse("indisponible",404);
  const t=bearer(req);
  if(!t)return refuse("non_authentifie",401);
  const references=new URL(req.url).searchParams.getAll("dossier");
  if(references.length>1)return refuse("parametre_invalide",400);
  return traiter(()=>relireDossierNominatif(t,references[0]));
}

export async function POST(req:Request) {
  if(!configSuiviNominatif())return refuse("indisponible",404);
  const t=bearer(req);
  if(!t)return refuse("non_authentifie",401);
  // Un lien de suivi ciblé ne doit jamais pouvoir agir sur le dossier par défaut.
  if(new URL(req.url).searchParams.has("dossier"))return refuse("action_invalide",400);
  const b:unknown=await req.json().catch(()=>null);
  if(!b||typeof b!=="object"||!("action" in b))return refuse("action_invalide",400);
  const action=b.action;
  if(action==="annuler"&&Object.keys(b).length===1) return traiter(()=>muterDossierNominatif(t,action));
  if(action==="confirmer"&&Object.keys(b).length===2&&"confirmation" in b&&typeof b.confirmation==="string"&&/^[a-f0-9]{64}$/.test(b.confirmation)){
    const c=b.confirmation;
    return traiter(()=>muterDossierNominatif(t,action,c));
  }
  return refuse("action_invalide",400);
}
