"use client";

import { useCallback, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { Loader2, CalendarPlus, AlertTriangle, CheckCircle2, Search } from "lucide-react";

/**
 * Une semaine de cours ajoutée après coup (oubliée à la génération de la
 * saison) : remet les cavaliers au forfait sur leurs cours, sans facturation.
 * Route : api/admin/forfaits-semaine-manquante. Règles : lib/forfaits-semaine-manquante.ts.
 */

const jour = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

export default function ForfaitsSemaineManquantePage() {
  const { isAdmin, user } = useAuth();
  const [semaine, setSemaine] = useState("");
  const [apercu, setApercu] = useState<any>(null);
  const [resultat, setResultat] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const appel = useCallback(async (url: string, init?: RequestInit) => {
    const token = await user!.getIdToken(true);
    const res = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers || {}) },
    });
    return res.json().catch(() => ({ error: `Erreur ${res.status}` }));
  }, [user]);

  const previsualiser = async () => {
    if (!semaine) return;
    setBusy(true); setResultat(null);
    try { setApercu(await appel(`/api/admin/forfaits-semaine-manquante?semaine=${semaine}`)); }
    catch { setApercu({ error: "Lecture impossible. Réessayez." }); }
    setBusy(false);
  };

  const remettre = async () => {
    const n = apercu?.resume?.inscriptions || 0;
    if (!n) return;
    if (!confirm(
      `Inscrire ${apercu.resume.cavaliers} cavalier(s) au forfait sur ${n} séance(s), du ${jour(apercu.lundi)} au ${jour(apercu.dimanche)} ?\n\n`
      + "Aucune commande, aucune facture, aucun email : seules les places au planning sont posées."
    )) return;
    setBusy(true);
    try {
      setResultat(await appel("/api/admin/forfaits-semaine-manquante", {
        method: "POST",
        body: JSON.stringify({ semaine, confirm: "REMETTRE" }),
      }));
      setApercu(null);
    } catch { setResultat({ error: "L'opération n'a pas abouti. Relancez l'aperçu pour voir ce qui reste à faire." }); }
    setBusy(false);
  };

  if (!isAdmin) return <div className="p-6 font-body text-slate-600">Accès réservé aux administrateurs.</div>;

  const cours: any[] = apercu?.cours || [];
  const aRemplir = cours.filter((c) => c.aInscrire.length > 0 || c.ecartes.length > 0 || c.sansReference);

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto">
      <h1 className="font-display text-2xl font-bold text-slate-800">Remettre les forfaits sur une semaine</h1>
      <p className="font-body text-sm text-slate-600 mt-1">
        Pour une semaine de cours ajoutée après coup. Créez d&apos;abord les cours de cette semaine
        (Planning → afficher une semaine normale de cours → « Dupliquer » → « sur une semaine précise »). Cet écran y remet ensuite les
        cavaliers <strong>au forfait</strong>, d&apos;après leurs cours des semaines suivantes.
        Aucune commande ni facture n&apos;est créée, aucun email n&apos;est envoyé.
      </p>

      <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <label className="font-body text-xs font-semibold text-slate-600">Un jour de la semaine à compléter</label>
          <input type="date" value={semaine} onChange={(e) => { setSemaine(e.target.value); setApercu(null); }}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-body text-sm" />
          <p className="mt-1 font-body text-[11px] text-slate-400">N&apos;importe quel jour : la semaine entière, du lundi au dimanche, est prise.</p>
        </div>
        <button type="button" onClick={previsualiser} disabled={busy || !semaine}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2.5 font-body text-sm font-semibold text-white border-none cursor-pointer disabled:opacity-50">
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
          Voir qui sera inscrit
        </button>
      </div>

      {apercu?.error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 font-body text-sm text-rose-800">{apercu.error}</div>
      )}

      {apercu && !apercu.error && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <div className="font-body text-sm font-bold text-amber-900">
            Semaine du {jour(apercu.lundi)} au {jour(apercu.dimanche)}
          </div>
          {cours.length === 0 ? (
            <p className="mt-2 font-body text-sm text-amber-900 flex items-center gap-2">
              <AlertTriangle size={16} /> Aucun cours sur cette semaine. Créez-les d&apos;abord dans le Planning.
            </p>
          ) : (
            <>
              <p className="mt-1 font-body text-sm text-amber-900">
                {apercu.resume.inscriptions} inscription(s) à poser pour {apercu.resume.cavaliers} cavalier(s), sur {cours.length} cours.
                {apercu.resume.ecartes > 0 && ` ${apercu.resume.ecartes} cavalier(s) laissé(s) de côté, raison indiquée.`}
                {apercu.resume.sansReference > 0 && ` ${apercu.resume.sansReference} cours sans équivalent dans les semaines suivantes.`}
              </p>
              <div className="mt-3 max-h-[28rem] overflow-y-auto space-y-2">
                {aRemplir.map((c) => (
                  <div key={c.creneauId} className="rounded-md bg-white border border-amber-200 px-3 py-2 font-body text-xs text-slate-700">
                    <div className="font-semibold text-slate-800">
                      {c.activityTitle} · {jour(c.date)} · {c.startTime}–{c.endTime}
                      <span className="ml-1 font-normal text-slate-400">({c.dejaInscrits} déjà inscrit(s))</span>
                    </div>
                    {c.sansReference && (
                      <div className="mt-1 text-amber-700">Pas de cours identique (même jour, même heure, même activité) dans les 5 semaines suivantes : rien à recopier.</div>
                    )}
                    {c.aInscrire.length > 0 && (
                      <div className="mt-1"><span className="font-semibold text-emerald-700">À inscrire ({c.aInscrire.length}) :</span> {c.aInscrire.map((e: any) => e.childName).join(", ")}</div>
                    )}
                    {c.ecartes.map((e: any) => (
                      <div key={e.childId} className="mt-0.5 text-slate-500">Laissé de côté : {e.childName} — {e.raison}</div>
                    ))}
                  </div>
                ))}
                {aRemplir.length === 0 && (
                  <div className="font-body text-sm text-emerald-800 flex items-center gap-2"><CheckCircle2 size={16} /> Tout le monde est déjà à sa place.</div>
                )}
              </div>
              {apercu.resume.inscriptions > 0 && (
                <button type="button" onClick={remettre} disabled={busy}
                  className="mt-3 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 font-body text-sm font-bold text-white border-none cursor-pointer disabled:opacity-50">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <CalendarPlus size={15} />}
                  Inscrire ces {apercu.resume.inscriptions} séance(s), sans facturation
                </button>
              )}
            </>
          )}
        </div>
      )}

      {resultat && (
        <div className={`mt-4 rounded-xl border p-4 font-body text-sm ${resultat.error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
          {resultat.error || resultat.message
            || `${resultat.inscriptions} inscription(s) posée(s) pour ${resultat.cavaliers} cavalier(s). Aucune commande créée.`}
          {resultat.echecs?.length > 0 && (
            <div className="mt-2 space-y-1">
              <div className="font-semibold text-slate-700">Cours non complétés :</div>
              {resultat.echecs.map((e: any) => (
                <div key={e.cours} className="rounded-md bg-white border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700">{e.cours} — {e.raison}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
