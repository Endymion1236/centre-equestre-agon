"use client";
/**
 * Récapitulatif mensuel des frais de carte du Crédit Agricole, face aux
 * encaissements carte de l'application (lib/recap-cartes, route
 * api/admin/recap-cartes). Demande de Nicolas du 01/12/2026. Lecture seule.
 */
import { useRef, useState } from "react";
import { CreditCard, Loader2, Upload, X } from "lucide-react";
import { authFetch } from "@/lib/auth-fetch";
import type { ComparaisonRecap } from "@/lib/recap-cartes";

const eur = (n: number) => `${(Number(n) || 0).toFixed(2).replace(".", ",")} €`;
const signe = (n: number) => `${n > 0 ? "+" : ""}${eur(n)}`;
const dateFr = (iso: string) => String(iso || "").split("-").reverse().join("/");

function DetailCanal({ c }: { c: ComparaisonRecap["canaux"][number] }) {
  const [voir, setVoir] = useState(false);
  return (
    <div className={`rounded-xl border p-3 ${c.ok ? "border-green-200 bg-green-50" : "border-amber-200 bg-amber-50"}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold text-blue-800">{c.libelle}</div>
        <div className={`font-bold ${c.ok ? "text-green-700" : "text-amber-800"}`}>{c.ok ? "✓ identique" : `Écart ${signe(c.ecart)}`}</div>
      </div>
      <div className="grid grid-cols-3 gap-2 mt-2 text-xs">
        <div><div className="text-slate-500">Banque</div><div className="font-semibold">{eur(c.banque.montant)}</div><div className="text-slate-500">{c.banque.nombre} paiements</div></div>
        <div><div className="text-slate-500">Application</div><div className="font-semibold">{eur(c.application.montant)}</div><div className="text-slate-500">{c.application.nombre} paiements</div></div>
        <div><div className="text-slate-500">Commissions</div><div className="font-semibold">{eur(c.banque.commissions)}</div><div className="text-slate-500">{c.banque.tauxCommission.toFixed(2).replace(".", ",")} % du montant</div></div>
      </div>
      {c.application.corrections !== 0 && (
        <div className="text-xs text-slate-600 mt-2">Dont corrections du journal dans ce mois : {signe(c.application.corrections)}.</div>
      )}
      {!c.ok && c.ecartNombre !== 0 && (
        <div className="text-xs text-slate-600 mt-1">
          {c.ecartNombre < 0 ? `${-c.ecartNombre} paiement(s) de moins dans l'application que dans la banque.` : `${c.ecartNombre} paiement(s) de plus dans l'application que dans la banque.`}
        </div>
      )}
      {c.application.parJour.length > 0 && (
        <button type="button" onClick={() => setVoir(!voir)} className="text-xs text-blue-600 bg-transparent border-none cursor-pointer p-0 mt-2 underline">
          {voir ? "Masquer" : "Voir"} les encaissements de l&apos;application jour par jour
        </button>
      )}
      {voir && (
        <div className="mt-2 bg-white rounded-lg p-2 text-xs max-h-56 overflow-y-auto">
          {c.application.parJour.map((j) => (
            <div key={j.jour} className="flex justify-between py-0.5 border-b border-slate-50 last:border-0">
              <span>{dateFr(j.jour)} · {j.nombre} paiement(s)</span><span className="font-semibold">{eur(j.montant)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function BoutonRecapCartes({ period }: { period: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [res, setRes] = useState<any | null>(null);
  const [message, setMessage] = useState("");
  const [erreur, setErreur] = useState("");
  const fichierRef = useRef<HTMLInputElement>(null);

  const charger = async (mois: string) => {
    setChargement(true); setErreur("");
    try {
      const r = await authFetch(`/api/admin/recap-cartes?mois=${mois}`);
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) throw new Error(d?.error || `erreur ${r.status}`);
      setRes(d);
    } catch (e: any) { setErreur(e?.message || String(e)); }
    setChargement(false);
  };

  const ouvrir = () => { setOuvert(true); setMessage(""); setRes(null); void charger(period); };

  const deposer = async (f: File) => {
    setChargement(true); setErreur(""); setMessage("Lecture du récapitulatif…");
    try {
      const form = new FormData(); form.append("fichier", f);
      const r = await authFetch("/api/admin/recap-cartes", { method: "POST", body: form });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) throw new Error(d?.error || `erreur ${r.status}`);
      setRes(d);
      setMessage(d.dejaDepose ? "Ce récapitulatif était déjà déposé." : d.mois !== period ? `Récapitulatif de ${d.mois} enregistré (affiché ci-dessous).` : "Récapitulatif enregistré.");
    } catch (e: any) { setErreur(e?.message || String(e)); setMessage(""); }
    setChargement(false);
    if (fichierRef.current) fichierRef.current.value = "";
  };

  const c: ComparaisonRecap | null = res?.comparaison ?? null;
  return (
    <>
      <button type="button" onClick={ouvrir}
        className="flex items-center gap-2 px-6 py-3 rounded-xl font-body text-sm font-semibold border border-blue-200 cursor-pointer bg-white text-blue-700 hover:bg-blue-50 mt-2">
        <CreditCard size={16} /> Cartes : banque / caisse — {period}
      </button>
      {ouvert && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setOuvert(false)}>
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 border-b border-gray-100 flex items-start justify-between gap-3">
              <div>
                <div className="font-display text-lg font-bold text-blue-800">Paiements par carte — {res?.mois || period}</div>
                <div className="font-body text-xs text-slate-500 mt-1">
                  Le récapitulatif mensuel des frais de carte du Crédit Agricole face aux encaissements carte de l&apos;application, terminal et paiement en ligne séparés.
                </div>
              </div>
              <button type="button" onClick={() => setOuvert(false)} className="text-slate-400 bg-transparent border-none cursor-pointer"><X size={20} /></button>
            </div>
            <div className="p-5 overflow-y-auto flex flex-col gap-4 font-body text-sm text-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <input ref={fichierRef} type="file" accept="application/pdf" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void deposer(f); }} />
                <button type="button" disabled={chargement} onClick={() => fichierRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-500 text-white text-sm font-semibold border-none cursor-pointer disabled:opacity-50">
                  <Upload size={14} /> Déposer un récapitulatif (PDF)
                </button>
                {res?.moisDeposes?.length > 0 && (
                  <select value={res.mois} onChange={(e) => { setMessage(""); void charger(e.target.value); }}
                    className="px-2 py-2 border border-gray-200 rounded-lg text-sm" aria-label="Mois déposés">
                    {!res.moisDeposes.includes(res.mois) && <option value={res.mois}>{res.mois}</option>}
                    {res.moisDeposes.map((m: string) => <option key={m} value={m}>{m}</option>)}
                  </select>
                )}
              </div>
              {chargement && <div className="flex items-center gap-2 text-slate-500"><Loader2 size={16} className="animate-spin" /> {message || "Chargement…"}</div>}
              {!chargement && message && <div className="text-green-700 bg-green-50 rounded-lg p-2 text-xs">{message}</div>}
              {erreur && <div className="text-red-700 bg-red-50 rounded-lg p-3">{erreur}</div>}

              {res && !res.recap && !chargement && (
                <div className="text-slate-500 text-xs bg-slate-50 rounded-lg p-3">
                  Aucun récapitulatif déposé pour {res.mois}. Il arrive début du mois suivant (courrier ou espace client du Crédit Agricole : « Votre récapitulatif mensuel des frais d&apos;encaissements par carte »).
                </div>
              )}

              {res?.recap && c && (
                <>
                  {res.recap.avertissements?.length > 0 && (
                    <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs">
                      {res.recap.avertissements.map((a: string, i: number) => <div key={i}>• {a}</div>)}
                    </div>
                  )}
                  <div className={`rounded-xl p-3 font-semibold ${Math.abs(c.ecartTotal) < 0.01 && c.canaux.every((x) => x.ok) ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}>
                    {c.canaux.every((x) => x.ok)
                      ? "✓ La caisse a exactement ce que la banque a reçu par carte, terminal et en ligne."
                      : c.inversionProbable
                        ? `Le total est juste mais ${eur(Math.abs(c.canaux[0].ecart))} sont dans le mauvais canal : un paiement en ligne saisi « CB terminal », ou l'inverse.`
                        : `Écart total : ${signe(c.ecartTotal)} (application − banque).`}
                  </div>
                  {c.canaux.map((x) => <DetailCanal key={x.canal} c={x} />)}

                  <div className="rounded-xl border border-slate-200 p-3 text-xs">
                    <div className="font-semibold text-blue-800 mb-1">Frais du mois ({eur(c.frais.total)})</div>
                    <div className="flex justify-between"><span>Commissions sur les paiements (sans TVA)</span><span>{eur(c.frais.commissions)}</span></div>
                    {res.recap.services.map((s: any) => (
                      <div key={s.libelle} className="flex justify-between"><span>{s.libelle}{s.tva > 0 ? ` (dont TVA ${eur(s.tva)})` : ""}</span><span>{eur(s.ttc)}</span></div>
                    ))}
                    <div className="text-slate-500 mt-2">
                      Prélevés par la banque au début du mois suivant. Pour récupérer la TVA ({eur(c.frais.services.tva)}), joignez ce PDF au débit des frais dans Dépenses.
                    </div>
                  </div>

                  {!c.canaux.every((x) => x.ok) && (
                    <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-3">
                      <div className="font-semibold mb-1">D&apos;où peut venir un écart ?</div>
                      <div>• Application en dessous : un paiement carte pas enregistré en caisse, ou enregistré en espèces / chèque.</div>
                      <div>• Application au-dessus : un paiement enregistré en carte qui n&apos;est pas passé (refusé, payé autrement), ou saisi deux fois.</div>
                      <div>• Un paiement du dernier soir du mois peut être compté le mois suivant par la banque : comparez avec le récapitulatif du mois d&apos;après.</div>
                      <div>• Les montants jour par jour se comparent aux tickets de fin de journée du terminal, ou aux « Remise carte » du relevé (Rapprochement).</div>
                    </div>
                  )}
                  <div className="text-xs text-slate-400">
                    Période lue : du {dateFr(res.recap.periodeDebut)} au {dateFr(res.recap.periodeFin)} · {res.recap.total.nombre} paiements, {eur(res.recap.total.montant)}
                    {res.fichier?.nom ? ` · ${res.fichier.nom}` : ""}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
