import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/api-auth";
import { analyserLiensCaisse, type LienCaisse } from "@/lib/diagnostic-liens-caisse";
import { adminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Un diagnostic sur une période tronquée ferait passer ses premiers parents
// pour des références manquantes. Refuser plutôt que rendre un total partiel.
const LIMITE = 10_000;
const options = { headers: { "Cache-Control": "private, no-store" } };

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  if (req.nextUrl.searchParams.size !== 0) {
    return NextResponse.json({ error: "Le diagnostic exige le journal entier." }, { ...options, status: 400 });
  }

  try {
    const snap = await adminDb.collection("encaissements")
      .select("dateIso", "date", "hash", "previousHash")
      .limit(LIMITE + 1)
      .get();
    if (snap.size > LIMITE) {
      return NextResponse.json({ error: "Le journal dépasse la limite du diagnostic." }, { ...options, status: 422 });
    }
    const lignes: LienCaisse[] = snap.docs.map(doc => {
      const row = doc.data();
      return {
        dateIso: typeof row.dateIso === "string" && row.dateIso
          ? row.dateIso
          : typeof row.date?.toDate === "function" ? row.date.toDate().toISOString() : "",
        hash: typeof row.hash === "string" ? row.hash : undefined,
        previousHash: typeof row.previousHash === "string" ? row.previousHash : undefined,
      };
    });
    return NextResponse.json(analyserLiensCaisse(lignes), options);
  } catch {
    return NextResponse.json({ error: "Diagnostic indisponible." }, { ...options, status: 500 });
  }
}
