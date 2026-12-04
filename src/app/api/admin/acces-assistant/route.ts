import { FieldValue } from "firebase-admin/firestore";
import { NextRequest, NextResponse } from "next/server";
import { estEmailAdmin } from "@/lib/admin-emails";
import { cibleAssistantValide, emailVerifie } from "@/lib/acces-assistant";
import { droitsAssistant, journalAssistant, verifierSessionAssistant } from "@/lib/acces-assistant-serveur";
import { adminAuth, adminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (process.env.ASSISTANT_ACCESS_ENABLED !== "true") {
    return NextResponse.json({ error: "Fonction indisponible." }, { status: 404 });
  }
  const admin = await verifierSessionAssistant(req);
  if (!admin) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  // Un vrai compte administrateur vérifié est exigé, jamais le jeton du cron ni le repli par adresse.
  if (admin.admin !== true || admin.assistantDedie === true || !emailVerifie(admin)) {
    return NextResponse.json({ error: "Accès réservé à un administrateur vérifié." }, { status: 403 });
  }

  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const { action, adresse, uid, inscritsLecture } = body as Record<string, unknown>;

  try {
    if (action === "activer" && typeof adresse === "string" && /^[^\s@]+@[^\s@]+$/.test(adresse.trim()) && adresse.length <= 254
      && (inscritsLecture === undefined || typeof inscritsLecture === "boolean")) {
      // Ne crée ni compte ni invitation ; aucun droit par simple déclaration d'une adresse.
      const cible = await adminAuth.getUserByEmail(adresse.trim().toLowerCase());
      const identite = { uid: cible.uid, email: cible.email, email_verified: cible.emailVerified,
        assistantDedie: cible.customClaims?.assistantDedie === true,
        admin: cible.customClaims?.admin === true, moniteur: cible.customClaims?.moniteur === true,
        service: cible.customClaims?.service === true };
      const email = emailVerifie(identite);
      if (!email || cible.disabled || estEmailAdmin(email) || !cibleAssistantValide(admin.uid, identite)) {
        return NextResponse.json({ error: "Un compte assistant dédié, actif et vérifié est nécessaire." }, { status: 409 });
      }
      const lireInscrits = inscritsLecture === true;
      const batch = adminDb.batch();
      batch.set(droitsAssistant().doc(cible.uid), {
        actif: true, email, planningLecture: true, inscritsLecture: lireInscrits, par: admin.uid, modifieLe: FieldValue.serverTimestamp(),
      });
      batch.set(journalAssistant().doc(), { action: "activation-planning", acteur: admin.uid, inscritsLecture: lireInscrits,
        cible: cible.uid, date: FieldValue.serverTimestamp() });
      await batch.commit();
      return NextResponse.json({ actif: true, uid: cible.uid, planningLecture: true, inscritsLecture: lireInscrits });
    }

    if (action === "revoquer" && typeof uid === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
      const droit = droitsAssistant().doc(uid);
      const journal = journalAssistant().doc();
      const revoque = await adminDb.runTransaction(async tx => {
        if (!(await tx.get(droit)).exists) return false;
        tx.delete(droit);
        tx.set(journal, { action: "revocation", acteur: admin.uid, cible: uid, date: FieldValue.serverTimestamp() });
        return true;
      });
      return revoque ? NextResponse.json({ actif: false })
        : NextResponse.json({ error: "Accès introuvable." }, { status: 404 });
    }

    return NextResponse.json({ error: "Action ou paramètres invalides." }, { status: 400 });
  } catch (e: unknown) {
    if ((e as { code?: string } | null)?.code === "auth/user-not-found") {
      return NextResponse.json({ error: "Compte vérifié introuvable." }, { status: 404 });
    }
    return NextResponse.json({ error: "Impossible de modifier l’accès assistant." }, { status: 500 });
  }
}
