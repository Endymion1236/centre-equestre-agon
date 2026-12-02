"use client";
/**
 * Espace du cabinet comptable (lib/acces-cabinet, route /api/cabinet) :
 * ouvert par le lien personnel `…/cabinet#<jeton>`, sans compte. Le jeton
 * reste après le « # » (jamais envoyé dans l'adresse) et part dans un en-tête.
 */
import { useEffect, useState } from "react";
import { CONTENU_COLIS } from "@/lib/colis-comptable-contenu";
import { ENTETE_JETON_CABINET, GUIDE_CABINET, jetonBienForme } from "@/lib/acces-cabinet";

interface MoisCabinet { mois: string; transmisLe: string | null; etat: string }
interface Retour { ok: boolean; texte: string; pieces?: string[] }

const NOMS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const nomMois = (m: string) => `${NOMS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

function LigneMois({ m, jeton, courant }: { m: MoisCabinet; jeton: string; courant: string }) {
  const [enCours, setEnCours] = useState(false);
  const [retour, setRetour] = useState<Retour | null>(null);
  const telecharger = async () => {
    setEnCours(true); setRetour(null);
    try {
      const r = await fetch("/api/cabinet", { method: "POST", headers: { "Content-Type": "application/json", [ENTETE_JETON_CABINET]: jeton }, body: JSON.stringify({ mois: m.mois }) });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d?.url) throw new Error(d?.error || `erreur ${r.status}`);
      window.location.href = d.url;
      setRetour({ ok: true, texte: `Colis prêt (${d.pieces.length} fichiers) : le téléchargement démarre.`, pieces: d.pieces });
    } catch (e: any) { setRetour({ ok: false, texte: e?.message || String(e) }); }
    setEnCours(false);
  };
  return (
    <div className="border border-slate-200 rounded-xl p-4 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-slate-800 capitalize">{nomMois(m.mois)}</div>
          <div className={`text-xs mt-0.5 ${m.mois === courant ? "text-amber-700" : "text-slate-500"}`}>{m.etat}</div>
        </div>
        <button type="button" onClick={telecharger} disabled={enCours}
          className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-semibold border-none cursor-pointer disabled:opacity-50">
          {enCours ? "Préparation… (jusqu'à une minute)" : "Télécharger le colis"}
        </button>
      </div>
      {retour && (
        <div className={`mt-3 text-xs rounded-lg p-2 ${retour.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>
          {retour.texte}
          {retour.pieces && <div className="mt-1 text-slate-600">{retour.pieces.join(" · ")}</div>}
        </div>
      )}
    </div>
  );
}

export default function EspaceCabinet() {
  const [jeton, setJeton] = useState<string | null>(null);
  const [donnees, setDonnees] = useState<{ nomCentre: string; moisCourant: string; mois: MoisCabinet[] } | null>(null);
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    const j = window.location.hash.slice(1);
    if (!jetonBienForme(j)) { setErreur("Ce lien est incomplet. Ouvrez le lien reçu par email en entier, ou demandez-en un nouveau au club."); return; }
    setJeton(j);
    fetch("/api/cabinet", { headers: { [ENTETE_JETON_CABINET]: j } })
      .then(async (r) => { const d = await r.json().catch(() => null); if (!r.ok || !d) throw new Error(d?.error || `erreur ${r.status}`); setDonnees(d); })
      .catch((e) => setErreur(e?.message || String(e)));
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 font-body text-slate-700">
      <div className="max-w-3xl mx-auto flex flex-col gap-6">
        <header>
          <h1 className="font-display text-2xl font-bold text-blue-900">Espace comptable{donnees ? ` — ${donnees.nomCentre}` : ""}</h1>
          <p className="text-sm text-slate-500 mt-1">Le colis de chaque mois, refait au moment du téléchargement. Consultation seule : rien n&apos;est modifié dans la comptabilité du club.</p>
        </header>

        {erreur && <div className="bg-red-50 text-red-800 rounded-xl p-4 text-sm">{erreur}</div>}
        {!erreur && !donnees && <div className="text-sm text-slate-500">Ouverture…</div>}

        {donnees && jeton && (
          <section className="flex flex-col gap-3">
            <h2 className="font-display text-lg font-bold text-blue-900">Les mois</h2>
            {donnees.mois.map((m) => <LigneMois key={m.mois} m={m} jeton={jeton} courant={donnees.moisCourant} />)}
          </section>
        )}

        <section className="bg-white border border-slate-200 rounded-xl p-4">
          <h2 className="font-display text-lg font-bold text-blue-900 mb-2">Mode d&apos;emploi</h2>
          <ol className="flex flex-col gap-2 text-sm pl-5 list-decimal">
            {GUIDE_CABINET.map((g) => <li key={g.titre}><b>{g.titre}.</b> {g.texte}</li>)}
          </ol>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-4">
          <h2 className="font-display text-lg font-bold text-blue-900 mb-2">Ce que contient le colis</h2>
          <dl className="flex flex-col gap-2 text-sm">
            {CONTENU_COLIS.map((p) => (
              <div key={p.prefixe}>
                <dt className="font-semibold text-slate-800">{p.titre}{p.condition ? <span className="font-normal text-slate-500"> ({p.condition})</span> : null}</dt>
                <dd className="text-slate-600">{p.description}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </main>
  );
}
