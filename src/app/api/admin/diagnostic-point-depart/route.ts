import { NextRequest, NextResponse } from "next/server";
import { contexteDiagnosticReprise } from "@/lib/diagnostic-reprise-acces";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const indisponible=()=>json({error:"Contrôle indisponible."},404);

export async function GET(req:NextRequest) {
  const contexte=contexteDiagnosticReprise(process.env,req.headers.get("host"));
  if (contexte==="ferme" || (contexte==="club" && process.env.POINT_DEPART_LECTURE==="0")) return indisponible();
  const {adminAuth,adminDb}=await import("@/lib/firebase-admin");
  if (contexteDiagnosticReprise(process.env,req.headers.get("host"),adminAuth.app.options.projectId??"")!==contexte)
    return indisponible();
  const jeton=req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const a=jeton && jeton.length<=10_000 ? await adminAuth.verifyIdToken(jeton,true).catch(()=>null) : null;
  if (!a || a.email_verified!==true || a.admin!==true || a.moniteur || a.assistantDedie ||
      a.service || a.firebase.sign_in_provider==="anonymous")
    return json({error:"Réservé aux gestionnaires."},403);
  if(req.nextUrl.searchParams.size) return json({error:"Le contrôle compare le journal entier."},400);
  try {
    const {mesurerPointDepart}=await import("@/lib/point-depart-lecture");
    const r=await mesurerPointDepart(adminDb);
    if (!r.ok) return json({error:"Lecture incomplète ou format à vérifier.",ouvertureAutorisee:false},422);
    return json({point:r.point,ouvertureAutorisee:false});
  } catch {
    return json({error:"Contrôle indisponible.",ouvertureAutorisee:false},500);
  }
}
