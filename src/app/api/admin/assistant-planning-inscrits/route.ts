import { configSuiviNominatif,SOURCE_INSCRIPTION_REELLE } from "@/lib/assistant-bureau-controle-nominatif";
import { adminAuth, adminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const reponse = (data: object, status = 200) => Response.json(data, { headers, status });
const marqueurValide = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);

export async function GET(req: Request) {
  // Fermer les nouvelles inscriptions ne masque pas un lot déjà confirmé.
  const prod=configSuiviNominatif();
  const recette=process.env.ASSISTANT_BUREAU_RESERVATION_TEST==="1" &&
    adminAuth.app.options.projectId==="demo-club-assistant" &&
    process.env.FIRESTORE_EMULATOR_HOST==="127.0.0.1:18080" &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST==="127.0.0.1:19099";
  if(!recette&&(!prod||adminAuth.app.options.projectId!==prod.projet))
    return reponse({ code: "indisponible" }, 404);

  const bearer = req.headers.get("authorization")?.match(/^Bearer (\S{1,10000})$/i);
  if (!bearer) return reponse({ code: "non_authentifie" }, 401);
  const compte = await adminAuth.verifyIdToken(bearer[1], true).catch(() => null);
  if (!compte) return reponse({ code: "non_authentifie" }, 401);
  if (compte.assistantDedie === true || compte.service === true || compte.email_verified !== true ||
      (prod ? (compte.admin!==true||compte.uid!==prod.operateur) : (compte.admin!==true&&compte.moniteur!==true)))
    return reponse({ code: "interdit" }, 403);

  const id = new URL(req.url).searchParams.get("creneau");
  if (!id || !/^[-_a-zA-Z0-9]{1,128}$/.test(id)) return reponse({ code: "creneau_invalide" }, 400);
  try {
    const inscrits = await adminDb.runTransaction(async tx => {
      let dossierId:string|undefined;
      if(prod){
        const suivi=await tx.get(adminDb.collection("assistant-bureau-suivis-reels").doc(prod.dossier));
        dossierId=suivi.get("dossierId");
        if(suivi.get("operateurUid")!==compte.uid||typeof dossierId!=="string"||!(/^[a-f0-9]{64}$/).test(dossierId))return [];
        const d=await tx.get(adminDb.collection("assistant-bureau-dossiers").doc(dossierId));
        const ids=d.get("creneauIds");
        if(d.get("sourceAdmission")!==SOURCE_INSCRIPTION_REELLE||d.get("demandeId")!==prod.dossier||
           d.get("statutInscription")!=="inscrit_non_encaisse"||!Array.isArray(ids)||!ids.includes(id))return [];
      }
      const creneau = await tx.get(adminDb.collection("creneaux").doc(id));
      const enrolled: unknown = creneau.get("enrolled");
      const marqueurs = Array.isArray(enrolled) ? [...new Set(enrolled.map(e => e?.occupationBureau).filter(marqueurValide))] : [];
      if (marqueurs.length > 100) throw new Error("Capacité à vérifier");
      if (!marqueurs.length) return [];
      const projections = await tx.getAll(...marqueurs.map(m => adminDb.collection("assistant-planning-inscrits").doc(m)));
      const valides = projections.filter(p => p.get("creneauId") === id &&
        typeof p.get("reservationId") === "string" && /^assistant-bureau-[a-f0-9]{64}-[0-3]$/.test(p.get("reservationId")));
      if (!valides.length) return [];
      const reservations = await tx.getAll(...valides.map(p => adminDb.collection("reservations").doc(p.get("reservationId"))));
      return reservations.flatMap((r, i) => {
        const nom = r.get("childName");
        return r.get("creneauId") === id && r.get("status") === "confirmed" &&
          r.get("source") === (prod?SOURCE_INSCRIPTION_REELLE:"assistant-bureau-recette") &&
          (!prod||r.get("dossierBureauSansEncaissement")===dossierId) && typeof nom === "string" && nom.trim()
          ? [{ marqueur: valides[i].id, nom }] : [];
      });
    }, { readOnly: true });
    return reponse({ inscrits });
  } catch {
    return reponse({ code: "verification_indisponible" }, 503);
  }
}
