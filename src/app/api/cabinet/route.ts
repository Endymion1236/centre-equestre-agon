/**
 * /api/cabinet — l'espace du cabinet comptable (lib/acces-cabinet).
 * Ouvert sans compte : le jeton du lien personnel arrive dans l'en-tête
 * `x-acces-cabinet`, jamais dans l'adresse.
 *
 * GET  → { nomCentre, moisCourant, mois: [{ mois, transmisLe, etat }] }
 * POST { mois } → le colis du mois (le même que l'envoi mensuel, refait au
 *      moment du clic) dans un ZIP déposé dans Storage (`acces-cabinet/`,
 *      privé, remplacé à chaque téléchargement), rendu par un lien signé
 *      d'une heure. Mois refusé (FEC bloquant, tableau incomplet, vide) :
 *      le motif, rien d'autre.
 *
 * Lecture seule : rien n'est envoyé, encaissé ni modifié (hors trace d'accès).
 */
import { NextRequest, NextResponse } from "next/server";
import { zipSync } from "fflate";
import { adminDb, adminStorage } from "@/lib/firebase-admin";
import { getClubInfo } from "@/lib/club-info";
import { toParisDateString } from "@/lib/date-local";
import { ENTETE_JETON_CABINET, etatMoisCabinet, moisDuCabinet, moisOuvertAuCabinet } from "@/lib/acces-cabinet";
import { jetonCabinetValide, noterAccesCabinet } from "@/lib/acces-cabinet-serveur";
import { preparerColisComptable } from "@/lib/envoi-comptable";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const SANS_CACHE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const refuse = () => NextResponse.json({ error: "Lien invalide ou accès coupé. Demandez un nouveau lien au club." }, { status: 401, headers: SANS_CACHE });
const moisCourant = () => toParisDateString(new Date()).slice(0, 7);

export async function GET(req: NextRequest) {
  if (!(await jetonCabinetValide(req.headers.get(ENTETE_JETON_CABINET)))) return refuse();
  try {
    const courant = moisCourant();
    const liste = moisDuCabinet(courant);
    const [club, envois] = await Promise.all([
      getClubInfo(),
      Promise.all(liste.map((m) => adminDb.collection("envois-comptable").doc(m).get())),
    ]);
    const mois = liste.map((m, i) => {
      const d = envois[i].exists ? (envois[i].data() as any) : null;
      const transmisLe = d ? (d.sentAt?.toDate?.()?.toISOString?.() || String(d.sentAtIso || "")) || null : null;
      return { mois: m, transmisLe, etat: etatMoisCabinet(m, courant, transmisLe) };
    });
    await noterAccesCabinet({ action: "liste" });
    return NextResponse.json({ nomCentre: club.nom, moisCourant: courant, mois }, { headers: SANS_CACHE });
  } catch (e) {
    console.error("[cabinet] GET", (e as Error)?.message);
    return NextResponse.json({ error: "Lecture impossible pour le moment." }, { status: 500, headers: SANS_CACHE });
  }
}

export async function POST(req: NextRequest) {
  if (!(await jetonCabinetValide(req.headers.get(ENTETE_JETON_CABINET)))) return refuse();
  const corps = await req.json().catch(() => ({}));
  const mois = corps?.mois;
  if (!moisOuvertAuCabinet(mois, moisCourant())) return NextResponse.json({ error: "Mois non disponible." }, { status: 400, headers: SANS_CACHE });
  try {
    const prepare = await preparerColisComptable(mois);
    if (!prepare.ok) return NextResponse.json({ error: prepare.error, code: prepare.code }, { status: 409, headers: SANS_CACHE });
    const fichiers: Record<string, Uint8Array> = {};
    for (const a of prepare.attachments) fichiers[a.filename] = new Uint8Array(a.content);
    const zip = zipSync(fichiers, { level: 6 });
    const chemin = `acces-cabinet/colis_${mois}.zip`;
    const fichier = adminStorage.bucket().file(chemin);
    await fichier.save(Buffer.from(zip), { resumable: false, contentType: "application/zip", metadata: { cacheControl: "private, no-store" } });
    const nom = `colis-comptable_${mois}.zip`;
    const [url] = await fichier.getSignedUrl({ action: "read", expires: Date.now() + 60 * 60 * 1000, responseDisposition: `attachment; filename="${nom}"` });
    await noterAccesCabinet({ action: "colis", mois });
    return NextResponse.json({
      url, nom, pieces: prepare.attachments.map((a) => a.filename),
      archive: prepare.archive ? { nb: prepare.archive.nb, nonJointes: prepare.archive.nonJointes } : null,
      controleBanque: prepare.colis.resume.controleBanque || null,
    }, { headers: SANS_CACHE });
  } catch (e) {
    console.error("[cabinet] POST", mois, (e as Error)?.message);
    return NextResponse.json({ error: "La préparation du colis a échoué. Réessayez dans un instant." }, { status: 500, headers: SANS_CACHE });
  }
}
