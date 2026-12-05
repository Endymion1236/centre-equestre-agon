import { FieldValue } from "firebase-admin/firestore";
import { NextRequest, NextResponse } from "next/server";
import { estEmailAdmin } from "@/lib/admin-emails";
import { cibleAssistantValide, emailVerifie } from "@/lib/acces-assistant";
import { droitsAssistant, journalAssistant, verifierSessionAssistant } from "@/lib/acces-assistant-serveur";
import { adresseAssistantNormalisee, provisionnerNouvelleIdentiteAssistant } from "@/lib/provision-assistant";
import { atelierAutorise, HOTE_ATELIER_ASSISTANT } from "@/lib/assistant-atelier-serveur";
import { verifierGestionnaireChequeStageAssistant } from "@/lib/assistant-reglement-stage";
import { adminAuth, adminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";
const prive = { "Cache-Control": "private, no-store" };
const uidAutorise = (uid: string) => /^[A-Za-z0-9_-]{1,128}$/.test(uid);

async function verifierGestionnaire(req: NextRequest) {
  if (process.env.ASSISTANT_ACCESS_ENABLED !== "true") {
    return NextResponse.json({ error: "Fonction indisponible." }, { status: 404, headers: prive });
  }
  const admin = await verifierSessionAssistant(req);
  if (!admin) return NextResponse.json({ error: "Non authentifié." }, { status: 401, headers: prive });
  // Un vrai compte administrateur vérifié est exigé, jamais le jeton du cron ni le repli par adresse.
  if (admin.admin !== true || admin.assistantDedie === true || !emailVerifie(admin)) {
    return NextResponse.json({ error: "Accès réservé à un administrateur vérifié." }, { status: 403, headers: prive });
  }
  return admin;
}

export async function GET(req: NextRequest) {
  const admin = await verifierGestionnaire(req);
  if (admin instanceof NextResponse) return admin;
  try {
    const droits = await droitsAssistant().where("actif", "==", true).limit(101).get();
    if (droits.size > 100) {
      return NextResponse.json({ error: "Trop d’accès pour afficher la liste en entier." }, { status: 422, headers: prive });
    }
    const acces = droits.docs.map(doc => {
      const d = doc.data();
      return { uid: doc.id, adresse: typeof d.email === "string" ? d.email : null,
        planningLecture: d.planningLecture === true, inscritsLecture: d.inscritsLecture === true,
        ...(atelierAutorise(req) ? { inscriptionsStage: d.inscriptionsStage === true } : {}) };
    });
    return NextResponse.json({ acces }, { headers: prive });
  } catch {
    return NextResponse.json({ error: "Impossible de vérifier les accès accordés." }, { status: 500, headers: prive });
  }
}

export async function POST(req: NextRequest) {
  const admin = await verifierGestionnaire(req);
  if (admin instanceof NextResponse) return admin;

  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Requête invalide." }, { headers: prive, status: 400 });
  const { action, adresse, uid, inscritsLecture } = body as Record<string, unknown>;

  try {
    if (action === "droit-stages-demo") {
      if (!atelierAutorise(req) || adminAuth.app.options.projectId !== "demo-club-assistant") {
        return NextResponse.json({ error: "Fonction indisponible." }, { headers: prive, status: 404 });
      }
      const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
      if (req.headers.get("origin") !== "http://" + HOTE_ATELIER_ASSISTANT || !token ||
          !(await verifierGestionnaireChequeStageAssistant(adminAuth, token))) {
        return NextResponse.json({ error: "Opération non autorisée." }, { headers: prive, status: 403 });
      }
      const autoriser = (body as Record<string, unknown>).autoriser;
      if (typeof uid !== "string" || !uidAutorise(uid) || typeof autoriser !== "boolean") {
        return NextResponse.json({ error: "Requête invalide." }, { headers: prive, status: 400 });
      }
      const compte = autoriser ? await adminAuth.getUser(uid) : null;
      const identite = compte && { ...compte.customClaims, uid, email: compte.email, email_verified: compte.emailVerified };
      const ref = droitsAssistant().doc(uid);
      const audit = journalAssistant().doc();
      const applique = await adminDb.runTransaction(async tx => {
        const d = (await tx.get(ref)).data();
        if (!d || d.actif !== true || (autoriser &&
            (!identite || compte?.disabled || estEmailAdmin(compte?.email) || !cibleAssistantValide(admin.uid, identite) ||
             d.email !== emailVerifie(identite) || d.planningLecture !== true))) return false;
        if ((d.inscriptionsStage === true) !== autoriser) {
          tx.update(ref, { inscriptionsStage: autoriser, modifieLe: FieldValue.serverTimestamp() });
          tx.create(audit, { action: autoriser ? "autorisation-stages-demo" : "retrait-stages-demo",
            acteur: admin.uid, cible: uid, date: FieldValue.serverTimestamp() });
        }
        return true;
      });
      return applique ? NextResponse.json({ inscriptionsStage: autoriser }, { headers: prive })
        : NextResponse.json({ error: "Un compte dédié avec accès au planning est requis." }, { headers: prive, status: 409 });
    }

    if (action === "preparer" && typeof adresse === "string") {
      const email = adresseAssistantNormalisee(adresse);
      if (!email) return NextResponse.json({ error: "Utilisez une adresse dédiée valide." }, { headers: prive, status: 400 });
      await provisionnerNouvelleIdentiteAssistant(adminAuth, email, uid => journalAssistant().doc().set({
        action: "creation-identite", acteur: admin.uid, cible: uid, date: FieldValue.serverTimestamp(),
      }));
      return NextResponse.json({ adresse: email }, { headers: prive, status: 201 });
    }

    if (action === "verifier-identite" && typeof adresse === "string") {
      const email = adresseAssistantNormalisee(adresse);
      if (!email) return NextResponse.json({ error: "Utilisez une adresse dédiée valide." }, { headers: prive, status: 400 });
      const cible = await adminAuth.getUserByEmail(email);
      const claims = cible.customClaims;
      if (cible.uid === admin.uid || cible.disabled || claims?.assistantDedie !== true ||
        claims.admin === true || claims.moniteur === true || claims.service === true) {
        return NextResponse.json({ error: "Aucun compte assistant dédié et actif à cette adresse." }, { headers: prive, status: 409 });
      }
      return NextResponse.json({ adresse: email, verifie: cible.emailVerified }, { headers: prive });
    }

    if (action === "activer" && typeof adresse === "string" && /^[^\s@]+@[^\s@]+$/.test(adresse.trim()) && adresse.length <= 254
      && (inscritsLecture === undefined || typeof inscritsLecture === "boolean")) {
      // Ne crée ni compte ni invitation ; aucun droit par simple déclaration d'une adresse.
      const cible = await adminAuth.getUserByEmail(adresse.trim().toLowerCase());
      const identite = { uid: cible.uid, email: cible.email, email_verified: cible.emailVerified,
        assistantDedie: cible.customClaims?.assistantDedie === true,
        admin: cible.customClaims?.admin === true, moniteur: cible.customClaims?.moniteur === true,
        service: cible.customClaims?.service === true };
      const email = emailVerifie(identite);
      if (!email || cible.disabled || estEmailAdmin(email) || !uidAutorise(cible.uid) || !cibleAssistantValide(admin.uid, identite)) {
        return NextResponse.json({ error: "Un compte assistant dédié, actif et vérifié est nécessaire." }, { headers: prive, status: 409 });
      }
      const lireInscrits = inscritsLecture === true;
      const batch = adminDb.batch();
      batch.set(droitsAssistant().doc(cible.uid), {
        actif: true, email, planningLecture: true, inscritsLecture: lireInscrits, par: admin.uid, modifieLe: FieldValue.serverTimestamp(),
      });
      batch.set(journalAssistant().doc(), { action: "activation-planning", acteur: admin.uid, inscritsLecture: lireInscrits,
        cible: cible.uid, date: FieldValue.serverTimestamp() });
      await batch.commit();
      return NextResponse.json({ actif: true, uid: cible.uid, planningLecture: true, inscritsLecture: lireInscrits }, { headers: prive });
    }

    if (action === "revoquer" && typeof uid === "string" && uidAutorise(uid)) {
      const droit = droitsAssistant().doc(uid);
      const journal = journalAssistant().doc();
      const revoque = await adminDb.runTransaction(async tx => {
        if (!(await tx.get(droit)).exists) return false;
        tx.delete(droit);
        tx.set(journal, { action: "revocation", acteur: admin.uid, cible: uid, date: FieldValue.serverTimestamp() });
        return true;
      });
      return revoque ? NextResponse.json({ actif: false }, { headers: prive })
        : NextResponse.json({ error: "Accès introuvable." }, { headers: prive, status: 404 });
    }

    return NextResponse.json({ error: "Action ou paramètres invalides." }, { headers: prive, status: 400 });
  } catch (e: unknown) {
    if ((e as { code?: string } | null)?.code === "auth/email-already-exists") {
      return NextResponse.json({ error: "Cette adresse est déjà utilisée. Aucun compte existant n’a été modifié." }, { headers: prive, status: 409 });
    }
    if ((e as { code?: string } | null)?.code === "auth/user-not-found") {
      return NextResponse.json({ error: "Compte vérifié introuvable." }, { headers: prive, status: 404 });
    }
    return NextResponse.json({ error: "Impossible de modifier l’accès assistant." }, { headers: prive, status: 500 });
  }
}
