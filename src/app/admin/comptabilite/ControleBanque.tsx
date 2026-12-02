"use client";
/**
 * Contrôle de banque du mois : le relevé face au compte 512 du FEC
 * (lib/controle-banque, route api/admin/controle-banque). Lecture seule.
 * Le « solde de banque à valider chaque fin de mois » du cabinet, prêt à
 * copier pour la comptable.
 */
import { useState } from "react";
import { Landmark, Loader2, X } from "lucide-react";
import { authFetch } from "@/lib/auth-fetch";
import Link from "next/link";
import { actionLigne, phraseEcart, type ActionLigne } from "@/lib/controle-banque";

/** Ce qu'il faut faire pour une ligne, et le lien vers l'écran (02/12/2026). */
function Action({ a }: { a: ActionLigne }) {
  return (
    <div className="text-[11px] text-blue-900 bg-blue-50/60 rounded px-2 py-1 mt-1">
      → {a.texte} <Link href={a.lien} className="underline font-semibold whitespace-nowrap">Ouvrir {a.ecran}</Link>
    </div>
  );
}

const eur = (n: number) => `${(Number(n) || 0).toFixed(2).replace(".", ",")} €`;
const dateFr = (iso: string) => String(iso || "").split("-").reverse().join("/");
// Une remise de prélèvements SEPA sans ses lignes au FEC : souvent encaissées le mois d'avant.
const estRemiseSepa = (l: string) => /avis de pr[ée]l[èe]vement|prel ech|remise prlv/i.test(l || "");

/** Une remise SEPA de l'application, échéance par échéance (lib/remise-sepa-controle). */
function DetailRemise({ remise }: { remise: any }) {
  if (!remise) return null;
  const d = remise.detail;
  if (!d.lignes.length) return <div className="text-green-700 mt-1">Remise n° {remise.numero ?? "?"} : les {d.ok} échéances sont encaissées au jour de la remise.</div>;
  return (
    <div className="mt-1 rounded-lg bg-amber-50 border border-amber-100 p-2">
      <div className="text-slate-700 mb-1">Remise n° {remise.numero ?? "?"} : {d.ok} échéance(s) en ordre, <b>{eur(d.manque)}</b> absents du FEC du mois :</div>
      {d.lignes.map((l: any) => (
        <div key={l.echeanceId} className="flex justify-between gap-3 py-0.5">
          <span><b>{l.famille}</b> · {l.detail}</span>
          <span className="font-semibold whitespace-nowrap">{eur(l.montant)}</span>
        </div>
      ))}
    </div>
  );
}

export function BoutonControleBanque({ period }: { period: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [res, setRes] = useState<any | null>(null);
  const [erreur, setErreur] = useState("");
  const [copie, setCopie] = useState(false);

  const lancer = async () => {
    setOuvert(true); setChargement(true); setErreur(""); setRes(null); setCopie(false);
    try {
      const r = await authFetch(`/api/admin/controle-banque?mois=${period}`);
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) throw new Error(d?.error || `erreur ${r.status}`);
      setRes(d);
    } catch (e: any) { setErreur(e?.message || String(e)); }
    setChargement(false);
  };

  return (
    <>
      <button type="button" onClick={lancer}
        className="flex items-center gap-2 px-6 py-3 rounded-xl font-body text-sm font-semibold border border-blue-200 cursor-pointer bg-white text-blue-700 hover:bg-blue-50 mt-2">
        <Landmark size={16} /> Contrôle de banque — {period}
      </button>
      {ouvert && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setOuvert(false)}>
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[88vh] flex flex-col shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 border-b border-gray-100 flex items-start justify-between gap-3">
              <div>
                <div className="font-display text-lg font-bold text-blue-800">Contrôle de banque — {period}</div>
                <div className="font-body text-xs text-slate-500 mt-1">Chaque mouvement du relevé face à sa ligne de banque (512) dans le FEC du mois.</div>
              </div>
              <button type="button" onClick={() => setOuvert(false)} className="text-slate-400 bg-transparent border-none cursor-pointer"><X size={20} /></button>
            </div>
            <div className="p-5 overflow-y-auto flex flex-col gap-4 font-body text-sm text-slate-700">
              {chargement && <div className="flex items-center gap-2 text-slate-500"><Loader2 size={16} className="animate-spin" /> Comparaison en cours…</div>}
              {erreur && <div className="text-red-700 bg-red-50 rounded-lg p-3">{erreur}</div>}
              {res && (
                <>
                  {res.avertissements?.length > 0 && (
                    <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs flex flex-col gap-1">
                      <div className="font-semibold">À savoir avant de lire ce contrôle</div>
                      {res.avertissements.map((a: string, i: number) => <div key={i}>• {a}</div>)}
                    </div>
                  )}
                  <div className={`rounded-xl p-3 text-base font-semibold ${Math.abs(res.ecart) < 0.01 ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900"}`}>
                    {phraseEcart(res.ecart)}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Entrées − sorties à la banque</div><div className="text-lg font-semibold">{eur(res.totalReleve)}</div></div>
                    <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Entrées − sorties en comptabilité</div><div className="text-lg font-semibold">{eur(res.totalFec)}</div></div>
                    <div className={`rounded-xl p-3 ${Math.abs(res.ecart) < 0.01 ? "bg-green-50" : "bg-red-50"}`}>
                      <div className="text-xs text-slate-500">Différence</div>
                      <div className={`text-lg font-semibold ${Math.abs(res.ecart) < 0.01 ? "text-green-700" : "text-red-700"}`}>{eur(res.ecart)}</div>
                    </div>
                  </div>
                  {res.soldes && res.soldes.debut != null && res.soldes.fin != null && (
                    <div className="rounded-xl border border-slate-200 p-3 text-xs">
                      <div className="font-semibold text-slate-700 mb-1">Soldes du compte ({res.soldes.compte}, saisis dans Trésorerie)</div>
                      <div>Début du mois : <b>{eur(res.soldes.debut)}</b> · fin du mois à la banque : <b>{eur(res.soldes.fin)}</b> · fin du mois selon la comptabilité : <b>{eur(res.soldes.finComptable)}</b></div>
                      {res.soldes.mouvementsComplets === false && (
                        <div className="text-red-700 mt-1">
                          ⚠ Début + mouvements importés = {eur(res.soldes.finSelonMouvements)}, pas le solde de fin : des mouvements de la banque n&apos;ont pas été importés (CSV du mois au Rapprochement, débits dans Dépenses). Le contrôle ne peut être juste qu&apos;une fois tout importé.
                        </div>
                      )}
                      {res.soldes.mouvementsComplets === true && <div className="text-green-700 mt-1">✓ Tous les mouvements de la banque du mois sont importés.</div>}
                    </div>
                  )}
                  {res.bouclage?.postes?.length > 0 && (
                    <div className="rounded-xl border border-slate-200 p-3 text-xs">
                      <div className="font-semibold text-slate-700 mb-1">D&apos;où vient la différence</div>
                      {res.bouclage.postes.map((p: any) => (
                        <div key={p.libelle} className="flex justify-between gap-3 py-0.5"><span>{p.libelle} ({p.nb})</span><span className="font-semibold whitespace-nowrap">{eur(p.montant)}</span></div>
                      ))}
                      <div className={`mt-1 font-semibold ${Math.abs(res.bouclage.reste) < 0.01 ? "text-green-700" : "text-red-700"}`}>
                        {Math.abs(res.bouclage.reste) < 0.01 ? `= ${eur(res.ecart)} : toute la différence est expliquée par les lignes ci-dessous.` : `Reste ${eur(res.bouclage.reste)} que les lignes ci-dessous n'expliquent pas.`}
                      </div>
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500">{res.apparies} mouvement(s) identiques des deux côtés, rien à faire. Sous chaque ligne à expliquer : ce qu&apos;il faut vérifier, et où.</div>

                  {res.releveSeul?.length > 0 && (
                    <div>
                      <div className="font-semibold text-red-700 mb-1">À la banque, absent de la comptabilité ({res.releveSeul.length})</div>
                      {res.releveSeul.map((r: any) => (
                        <div key={r.id} className="flex justify-between gap-3 py-1 border-b border-gray-50 text-xs">
                          <span>{dateFr(r.date)} · {r.libelle}{r.note ? <span className="text-amber-700"> — {r.note}</span> : null}{!r.note && r.montant > 0 && estRemiseSepa(r.libelle) ? <span className="text-amber-700"> — remise de prélèvements : leurs écritures sont peut-être datées du mois précédent (voir Prélèvements SEPA → Remises)</span> : null}</span>
                          <span className="font-semibold whitespace-nowrap">{eur(r.montant)}</span>
                        </div>
                      )).flatMap((el: any, i: number) => [el, <Action key={`a-${i}`} a={actionLigne("releveSeul", res.releveSeul[i].libelle, res.releveSeul[i].montant)} />])}
                      {res.remisesSepa?.filter((x: any) => res.releveSeul.some((r: any) => r.id === x.releveId)).map((x: any) => <div key={x.releveId} className="text-xs"><DetailRemise remise={x} /></div>)}
                    </div>
                  )}
                  {res.fecSeul?.length > 0 && (
                    <div>
                      <div className="font-semibold text-red-700 mb-1">Dans la comptabilité, sans mouvement à la banque ({res.fecSeul.length})</div>
                      {res.fecSeul.map((f: any, i: number) => (
                        <div key={i} className="py-1 border-b border-gray-50 text-xs">
                          <div className="flex justify-between gap-3">
                            <span>{dateFr(f.date)} · {f.libelle} <span className="text-slate-400">({f.journal} n° {f.numero})</span></span>
                            <span className="font-semibold whitespace-nowrap">{eur(f.montant)}</span>
                          </div>
                          <Action a={actionLigne("fecSeul", f.libelle, f.montant, f.journal)} />
                        </div>
                      ))}
                    </div>
                  )}
                  {res.remisesIncompletes?.length > 0 && (
                    <div>
                      <div className="font-semibold text-red-700 mb-1">Remises que la comptabilité n&apos;a qu&apos;en partie ({res.remisesIncompletes.length})</div>
                      {res.remisesIncompletes.map((x: any, i: number) => (
                        <div key={i} className="py-1 border-b border-gray-50 text-xs">
                          <div className="flex justify-between gap-3"><span>{dateFr(x.releve.date)} · {x.releve.libelle}</span><span className="font-semibold whitespace-nowrap">{eur(x.releve.montant)}</span></div>
                          <div className="text-slate-600">{x.nb} ligne(s) du {dateFr(x.date)} au FEC pour {eur(x.total)} : <b className="text-red-700">écart {eur(x.ecart)}</b>{estRemiseSepa(x.releve.libelle) && !res.remisesSepa?.some((r: any) => r.releveId === x.releve.id) ? " — comparez à la remise dans Prélèvements SEPA : une échéance prélevée sans encaissement, ou encaissée à une autre date." : ""}</div>
                          <DetailRemise remise={res.remisesSepa?.find((r: any) => r.releveId === x.releve.id)} />
                          <Action a={actionLigne("remise", x.releve.libelle, x.releve.montant)} />
                        </div>
                      ))}
                    </div>
                  )}
                  {res.montantsDifferents?.length > 0 && (
                    <div>
                      <div className="font-semibold text-red-700 mb-1">Même mouvement, montants différents ({res.montantsDifferents.length})</div>
                      {res.montantsDifferents.map((x: any, i: number) => (
                        <div key={i} className="flex justify-between gap-3 py-1 border-b border-gray-50 text-xs">
                          <span>{dateFr(x.releve.date)} · {x.releve.libelle} : relevé {eur(x.releve.montant)}, FEC {eur(x.fec.montant)}</span>
                          <span className="font-semibold whitespace-nowrap text-red-700">{eur(x.ecart)}</span>
                        </div>
                      ))}
                      <Action a={actionLigne("montant", "", 0)} />
                    </div>
                  )}
                  {res.annulations?.length > 0 && (
                    <div>
                      <div className="font-semibold text-slate-600 mb-1">Lignes du FEC qui s&apos;annulent ({res.annulations.length}) — correction puis ressaisie, sans effet sur la banque</div>
                      {res.annulations.map((x: any, i: number) => (
                        <div key={i} className="py-1 border-b border-gray-50 text-xs text-slate-600">{dateFr(x.a.date)} · {x.a.libelle} {eur(x.a.montant)} / {x.b.libelle} {eur(x.b.montant)}</div>
                      ))}
                    </div>
                  )}
                  {res.correctionsAnterieures?.length > 0 && (
                    <div>
                      <div className="font-semibold text-slate-600 mb-1">Contre-passations d&apos;un mois précédent ({res.correctionsAnterieures.length}) — à vérifier, pas d&apos;erreur en soi</div>
                      {res.correctionsAnterieures.map((f: any, i: number) => (
                        <div key={i} className="flex justify-between gap-3 py-1 border-b border-gray-50 text-xs text-slate-600">
                          <span>{dateFr(f.date)} · {f.journal} n° {f.numero} · {f.libelle}</span>
                          <span className="whitespace-nowrap">{eur(f.montant)}</span>
                        </div>
                      ))}
                      <div className="text-[11px] text-slate-500 mt-1">Chacune annule une écriture d&apos;un mois précédent (virement encaissé deux fois, mauvais mode de paiement). Aucun mouvement au relevé, c&apos;est normal si l&apos;écriture annulée n&apos;en avait pas non plus : elle figurait alors « dans le FEC, absent du relevé » ce mois-là.</div>
                    </div>
                  )}
                  {res.decales?.length > 0 && (
                    <div>
                      <div className="font-semibold text-slate-600 mb-1">Même montant, dates différentes ({res.decales.length}) — décalage, sans écart d&apos;argent</div>
                      {res.decales.map((x: any, i: number) => (
                        <div key={i} className="flex justify-between gap-3 py-1 border-b border-gray-50 text-xs text-slate-600">
                          <span>relevé {dateFr(x.releve.date)} · FEC {dateFr(x.fec.date)} ({x.jours} j) · {x.releve.libelle}</span>
                          <span className="whitespace-nowrap">{eur(x.releve.montant)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {!res.releveSeul?.length && !res.fecSeul?.length && !res.remisesIncompletes?.length && !res.montantsDifferents?.length && Math.abs(res.ecart) < 0.01 && (
                    <div className="text-green-700 bg-green-50 rounded-lg p-3">Le relevé et la banque du FEC concordent pour ce mois.</div>
                  )}
                </>
              )}
            </div>
            {res && (
              <div className="p-4 border-t border-gray-100 flex justify-end gap-2">
                <button type="button" onClick={() => { navigator.clipboard?.writeText(res.texte || "").then(() => setCopie(true)).catch(() => {}); }}
                  className="font-body text-sm text-blue-700 bg-blue-50 px-4 py-2 rounded-lg border-none cursor-pointer hover:bg-blue-100">{copie ? "Copié ✓" : "Copier pour la comptable"}</button>
                <button type="button" onClick={() => setOuvert(false)} className="font-body text-sm font-semibold text-white bg-blue-800 px-4 py-2 rounded-lg border-none cursor-pointer">Fermer</button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
