import { NextRequest, NextResponse } from "next/server";
import { toParisDateString } from "@/lib/date-local";
import { moisPrecedent } from "@/lib/travail-bilan";
import { envoyerBilanTravail, genererBilanTravail } from "@/lib/travail-bilan-serveur";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * CRON travail-poneys-bilan — le 1er de chaque mois : bilan du travail des
 * poneys du mois écoulé (chiffres + analyse IA), rangé et envoyé par email
 * à Nicolas et à chaque enseignant (fiche moniteur active avec email), un
 * email par personne : personne ne voit l'adresse des autres.
 * Rien n'est envoyé si aucune séance n'a été notée. GET + Bearer CRON_SECRET ;
 * `?mois=AAAA-MM` pour un autre mois.
 */
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const demande = String(req.nextUrl.searchParams.get("mois") || "");
    const mois = /^\d{4}-(0[1-9]|1[0-2])$/.test(demande) ? demande : moisPrecedent(toParisDateString(new Date()).slice(0, 7));
    const bilan = await genererBilanTravail(mois, "cron");
    if (bilan.stats.nbSeances === 0) return NextResponse.json({ ok: true, mois, seances: 0, emailSent: false });
    const { envoyes, echecs } = await envoyerBilanTravail(bilan);
    return NextResponse.json({ ok: true, mois, seances: bilan.stats.nbSeances, emailSent: envoyes.length > 0, envoyes, echecs });
  } catch (e: any) {
    console.error("[travail-poneys-bilan]", e);
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 });
  }
}
