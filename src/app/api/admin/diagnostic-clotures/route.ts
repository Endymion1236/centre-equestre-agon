import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { champsCloture, champsRecu, rapportClotures } from "@/lib/rapport-clotures";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const PLAFOND_Z = 500;
const PLAFOND_RECU = 10_000;
const PLAFOND_LIENS = 20_000;
const options = { headers: { "Cache-Control": "private, no-store" } };

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  if (req.nextUrl.searchParams.size !== 0) {
    return NextResponse.json({ error: "Ce contrôle exige un historique complet." }, { ...options, status: 400 });
  }
  try {
    const [clotures, recus] = await adminDb.runTransaction(async tx => {
      const z = await tx.get(adminDb.collection("cloturesJournalieres").select(...champsCloture).limit(PLAFOND_Z + 1));
      const totalLiens = z.docs.reduce((acc, doc) => {
        const d = doc.data();
        return acc + (Array.isArray(d.encaissementIds) ? d.encaissementIds.length : 0) +
          (Array.isArray(d.encaissementHashes) ? d.encaissementHashes.length : 0);
      }, 0);
      if (z.size > PLAFOND_Z || totalLiens > PLAFOND_LIENS) return [z, null] as const;
      const e = await tx.get(adminDb.collection("encaissements").select(...champsRecu).limit(PLAFOND_RECU + 1));
      return [z, e] as const;
    }, { readOnly: true });
    if (!recus || recus.size > PLAFOND_RECU) {
      return NextResponse.json({ error: "Historique trop volumineux pour un contrôle complet." }, { ...options, status: 422 });
    }
    return NextResponse.json(await rapportClotures(clotures.docs, recus.docs), options);
  } catch {
    return NextResponse.json({ error: "Contrôle des clôtures indisponible." }, { ...options, status: 500 });
  }
}
