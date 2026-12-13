/**
 * Envoi des emails du championnat (publication des horaires, engagement reçu,
 * relance). L'appelant prouve qui il est avec son jeton Firebase ; les données
 * sont lues avec ce jeton (donc avec ses droits) ; les destinataires viennent de
 * la base. Règles dans src/lib/notifier-serveur.ts.
 *
 * Variables Vercel : RESEND_API_KEY (clé d'envoi), EMAIL_EXPEDITEUR
 * (ex. « Championnat de la Manche <championnat@domaine-verifie> »).
 */
import { createRemoteJWKSet, jwtVerify } from "jose";
import { champsFirestore, traiterNotification, type TypeNotification } from "@/lib/notifier-serveur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROJET = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "";
const CLES = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const TYPES: TypeNotification[] = ["publication", "engagement", "relance"];

export async function POST(req: Request) {
  const cle = process.env.RESEND_API_KEY;
  const expediteur = process.env.EMAIL_EXPEDITEUR;
  if (!cle || !expediteur) return Response.json({ erreur: "emails-non-configures" }, { status: 503 });

  const jeton = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  let email = "";
  try {
    const { payload } = await jwtVerify(jeton, CLES, { issuer: `https://securetoken.google.com/${PROJET}`, audience: PROJET });
    if (payload.email_verified !== true || typeof payload.email !== "string") throw new Error("adresse non vérifiée");
    email = payload.email;
  } catch { return Response.json({ erreur: "connexion requise" }, { status: 401 }); }

  const corps = await req.json().catch(() => ({}));
  const type = corps?.type as TypeNotification;
  if (!TYPES.includes(type) || typeof corps?.concoursId !== "string") return Response.json({ erreur: "demande invalide" }, { status: 400 });

  const rest = `https://firestore.googleapis.com/v1/projects/${PROJET}/databases/(default)/documents`;
  const entete = { Authorization: `Bearer ${jeton}` };
  const base = process.env.SITE_URL || new URL(req.url).origin;
  const r = await traiterNotification({ type, concoursId: corps.concoursId, clubId: typeof corps.clubId === "string" ? corps.clubId : undefined, email }, {
    base,
    lire: async (chemin) => {
      const x = await fetch(`${rest}/${chemin}`, { headers: entete, cache: "no-store" });
      return x.ok ? champsFirestore((await x.json()).fields || {}) : null;
    },
    lister: async (chemin) => {
      const x = await fetch(`${rest}/${chemin}?pageSize=300`, { headers: entete, cache: "no-store" });
      if (!x.ok) return [];
      return (((await x.json()).documents || []) as any[]).map((d) => ({ id: String(d.name).split("/").pop()!, data: champsFirestore(d.fields || {}) }));
    },
    envoyer: async (m) => {
      const x = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: expediteur, to: [m.a], reply_to: m.repondreA, subject: m.objet, text: m.texte, html: m.html }),
      });
      if (!x.ok) throw new Error(`envoi refusé (${x.status})`);
    },
  }).catch((e) => ({ statut: 502, erreur: String(e?.message || e) }));
  return Response.json(r, { status: r.statut });
}
