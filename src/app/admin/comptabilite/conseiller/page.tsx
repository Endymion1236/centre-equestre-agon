"use client";
/**
 * Conseiller financier (28/12/2026) : trésorerie prévue et alertes, point du
 * mois commenté, questions libres. Chiffres de l'exercice lus comme le point
 * trimestriel (prevision-msa/donnees-exercice), trésorerie relue par le
 * serveur ; commentaires par la route api/admin/conseiller (lecture seule).
 */
import { useEffect, useMemo, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import { BILAN_2025_2026, ETES_PRECEDENTS, PREVISIONS_2026_2027, REFERENCE_MENSUELLE_2024_2025, REFERENCE_MENSUELLE_2025_2026, estimerExercice } from "@/lib/estimation-exercice";
import { DEBUT_DEPENSES_APPLICATION } from "@/lib/estimation-exercice-dates";
import { chargerDonneesExercice, exerciceEnCours, moisParis, type DonneesExercice } from "../prevision-msa/donnees-exercice";
import type { SituationConseiller } from "@/lib/conseiller-financier";

const euros = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }));
const nomMois = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
const carte = "rounded-xl border border-blue-500/10 bg-white p-4 space-y-3";
const couleur: Record<string, string> = { rouge: "bg-red-50 text-red-800 border-red-200", orange: "bg-amber-50 text-amber-800 border-amber-200", jaune: "bg-yellow-50 text-yellow-800 border-yellow-200" };

type Prevision = { dernierMois: string | null; dernierSolde: number | null; seuil: number; mois: { mois: string; solde: number; variation: number; annees: string[] }[]; alertes: { niveau: string; texte: string }[] };
type Point = { mois: string; texte: string; resume?: string; envoyeLe?: string | null };
type Message = { role: "user" | "assistant"; content: string };

function Texte({ texte }: { texte: string }) {
  return <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{texte}</div>;
}

export default function ConseillerPage() {
  const { dernierMoisClos, anneeFin, exercice } = exerciceEnCours();
  const moisPoint = moisParis();
  const [donnees, setDonnees] = useState<DonneesExercice | null>(null);
  const [prevision, setPrevision] = useState<Prevision | null>(null);
  const [points, setPoints] = useState<Point[]>([]);
  const [erreur, setErreur] = useState("");
  const [occupe, setOccupe] = useState<string | null>(null);
  const [seuil, setSeuil] = useState("");
  const [question, setQuestion] = useState("");
  const [conversation, setConversation] = useState<Message[]>([]);
  const [info, setInfo] = useState("");

  useEffect(() => {
    chargerDonneesExercice(anneeFin, dernierMoisClos).then(setDonnees).catch((e) => setErreur(e?.message || String(e)));
    authFetch("/api/admin/conseiller").then((r) => r.json()).then((d) => {
      if (d.error) { setErreur(d.error); return; }
      setPrevision(d.prevision); setPoints(d.points || []); setSeuil(String(d.prevision?.seuil ?? ""));
    }).catch((e) => setErreur(e?.message || String(e)));
  }, [anneeFin, dernierMoisClos]);

  // Mêmes paramètres que le point trimestriel (Prévision MSA).
  const situation = useMemo<SituationConseiller | null>(() => {
    if (!donnees) return null;
    const est = estimerExercice({
      exercice, dernierMoisClos, donnees: donnees.donnees, encaisseN1: donnees.encaisseN1, reference: BILAN_2025_2026,
      depensesDepuis: DEBUT_DEPENSES_APPLICATION, referenceMensuelle: REFERENCE_MENSUELLE_2025_2026, referenceMensuelleN2: REFERENCE_MENSUELLE_2024_2025,
      previsions: exercice === "2026-2027" ? PREVISIONS_2026_2027 : undefined,
      ...(exercice === "2026-2027" ? { avancesEte: { reprisesEnJuillet: ETES_PRECEDENTS[1].pcaConstateAuJuin } } : {}),
    });
    return {
      mois: moisPoint, exercice, partRealisee: est.partRealisee, caAnnuelEstime: est.caAnnuel, caRealise: est.caRealise, tendance: est.tendance,
      resultatComptable: est.resultatComptable, resultatFiscal: est.resultatFiscal,
      trimestres: est.trimestres.map((t) => ({ numero: t.numero, ca: t.ca, depenses: t.depenses, personnel: t.personnel, solde: t.solde, statut: t.realise ? "réalisé" : t.partiel ? "en partie estimé" : "estimé", ...(t.n1 ? { n1: t.n1 } : {}) })),
      lignesResultat: est.lignes.map((l) => ({ libelle: l.libelle, montant: l.montant })),
      tresorerie: { dernierMois: null, dernierSolde: null, prevision: [], alertes: [], seuil: 0 },
    };
  }, [donnees, exercice, dernierMoisClos, moisPoint]);

  const appel = async (corps: any) => {
    const r = await authFetch("/api/admin/conseiller", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
    return d;
  };

  const enregistrerSeuil = async () => {
    setOccupe("seuil"); setInfo("");
    try { const d = await appel({ action: "seuil", seuil: Number(seuil) }); setPrevision(d.prevision); setInfo("Seuil enregistré."); }
    catch (e: any) { setInfo(e.message); }
    setOccupe(null);
  };
  const rediger = async () => {
    if (!situation) return;
    setOccupe("point"); setInfo("");
    try { const d = await appel({ action: "point", situation }); setPoints((p) => [{ mois: moisPoint, texte: d.texte, resume: d.resume }, ...p.filter((x) => x.mois !== moisPoint)]); }
    catch (e: any) { setInfo(e.message); }
    setOccupe(null);
  };
  const envoyer = async (mois: string) => {
    setOccupe("envoi"); setInfo("");
    try { await appel({ action: "envoyer", mois }); setInfo("Point envoyé par email."); setPoints((p) => p.map((x) => x.mois === mois ? { ...x, envoyeLe: new Date().toISOString() } : x)); }
    catch (e: any) { setInfo(e.message); }
    setOccupe(null);
  };
  const demander = async () => {
    const q = question.trim();
    if (!q || !situation) return;
    setOccupe("question"); setInfo("");
    try {
      const d = await appel({ action: "question", situation, question: q, historique: conversation });
      setConversation((c) => [...c, { role: "user", content: q }, { role: "assistant", content: d.texte }]);
      setQuestion("");
    } catch (e: any) { setInfo(e.message); }
    setOccupe(null);
  };

  const pointDuMois = points.find((p) => p.mois === moisPoint);
  const anciens = points.filter((p) => p.mois !== moisPoint);

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div>
        <h1 className="font-display text-2xl font-bold text-blue-900">Conseiller financier</h1>
        <p className="text-sm text-slate-600">
          Il lit vos chiffres (ventes, dépenses, salaires, banque) et vous dit en clair ce qui va bien, ce qu&apos;il faut surveiller et quoi faire.
          Il ne modifie rien. Pour les décisions fiscales et sociales, gardez l&apos;avis du cabinet.
        </p>
      </div>
      {erreur && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">Lecture impossible : {erreur}</p>}
      {info && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">{info}</p>}

      <section className={carte}>
        <h2 className="font-semibold text-blue-900">Trésorerie des prochains mois</h2>
        {!prevision ? <p className="text-sm text-slate-500">Calcul en cours…</p> : (
          <>
            <p className="text-sm text-slate-700">
              {prevision.dernierMois
                ? <>Banque : <strong>{euros(prevision.dernierSolde)}</strong> fin {nomMois(prevision.dernierMois)} (comptes courants ; l&apos;épargne de précaution n&apos;est pas comptée).</>
                : <>Aucun solde de fin de mois saisi dans Trésorerie.</>}
            </p>
            {prevision.mois.length > 0 && (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Fin de mois</th><th className="py-1 text-right">Variation habituelle</th><th className="py-1 text-right">Solde prévu</th></tr></thead>
                <tbody>
                  {prevision.mois.map((m) => (
                    <tr key={m.mois} className="border-t border-gray-100">
                      <td className="py-1 capitalize">{nomMois(m.mois)}</td>
                      <td className="py-1 text-right text-slate-600" title={m.annees.length ? `Médiane de ${m.annees.join(", ")}` : "Pas d'historique pour ce mois"}>{m.variation >= 0 ? "+" : ""}{euros(m.variation)}</td>
                      <td className={`py-1 text-right font-semibold ${m.solde < 0 ? "text-red-700" : m.solde < prevision.seuil ? "text-amber-700" : "text-slate-800"}`}>{euros(m.solde)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="text-xs text-slate-500">Prévision simple : chaque mois varie comme le même mois des trois dernières années (soldes saisis dans Comptabilité → Trésorerie). Un achat exceptionnel ou un emprunt nouveau n&apos;y figure pas.</p>
            {prevision.alertes.map((a, i) => <p key={i} className={`rounded-lg border p-2 text-sm ${couleur[a.niveau] || ""}`}>{a.texte}</p>)}
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm">Seuil d&apos;alerte (€)
                <input type="number" min={0} value={seuil} onChange={(e) => setSeuil(e.target.value)} className="ml-2 w-32 rounded-lg border border-gray-200 px-2 py-1 text-sm" />
              </label>
              <button type="button" onClick={enregistrerSeuil} disabled={occupe === "seuil"} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm disabled:opacity-50">Enregistrer</button>
              <span className="text-xs text-slate-500">Sous ce montant, la veille du matin vous prévient par email.</span>
            </div>
          </>
        )}
      </section>

      <section className={carte}>
        <h2 className="font-semibold text-blue-900">Point de {nomMois(moisPoint)}</h2>
        {pointDuMois ? <Texte texte={pointDuMois.texte} /> : <p className="text-sm text-slate-500">Pas encore rédigé ce mois-ci.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={rediger} disabled={!situation || !prevision || occupe === "point"} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {occupe === "point" ? "Rédaction…" : pointDuMois ? "Refaire le point" : "Rédiger le point du mois"}
          </button>
          {pointDuMois && (
            <button type="button" onClick={() => envoyer(moisPoint)} disabled={occupe === "envoi"} className="rounded-lg bg-slate-100 px-4 py-2 text-sm disabled:opacity-50">
              {pointDuMois.envoyeLe ? "Renvoyer par email" : "M'envoyer ce point par email"}
            </button>
          )}
        </div>
        {!situation && !erreur && <p className="text-xs text-slate-500">Lecture des chiffres de l&apos;exercice…</p>}
        {pointDuMois?.resume && (
          <details className="text-xs text-slate-500"><summary className="cursor-pointer">Chiffres utilisés</summary><pre className="whitespace-pre-wrap">{pointDuMois.resume}</pre></details>
        )}
      </section>

      <section className={carte}>
        <h2 className="font-semibold text-blue-900">Poser une question</h2>
        <p className="text-xs text-slate-500">Exemples : « Puis-je embaucher quelqu&apos;un à mi-temps en avril ? », « Combien mettre de côté pour la MSA ? », « Mes dépenses augmentent-elles plus vite que mes ventes ? »</p>
        {conversation.map((m, i) => (
          <div key={i} className={m.role === "user" ? "rounded-lg bg-blue-50 p-2 text-sm font-medium text-blue-900" : "rounded-lg bg-slate-50 p-2"}>
            {m.role === "user" ? m.content : <Texte texte={m.content} />}
          </div>
        ))}
        <div className="flex gap-2">
          <textarea value={question} onChange={(e) => setQuestion(e.target.value)} rows={2} maxLength={1000} placeholder="Votre question…"
            className="flex-1 rounded-lg border border-gray-200 px-2 py-1.5 text-sm" />
          <button type="button" onClick={demander} disabled={!situation || !question.trim() || occupe === "question"} className="self-end rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {occupe === "question" ? "…" : "Demander"}
          </button>
        </div>
      </section>

      {anciens.length > 0 && (
        <section className={carte}>
          <h2 className="font-semibold text-blue-900">Points des mois précédents</h2>
          {anciens.map((p) => (
            <details key={p.mois} className="text-sm"><summary className="cursor-pointer capitalize">{nomMois(p.mois)}</summary><div className="mt-2"><Texte texte={p.texte} /></div></details>
          ))}
        </section>
      )}
    </div>
  );
}
