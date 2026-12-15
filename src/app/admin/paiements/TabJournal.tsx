"use client";
import { authFetch } from "@/lib/auth-fetch";
import { useMemo, useState } from "react";
import { collection, getDoc, getDocs, updateDoc, doc, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { safeNumber } from "@/lib/utils";
import { createEncaissement } from "@/lib/compta-encaissement";
import { Card, Badge } from "@/components/ui";
import { Loader2, Search } from "lucide-react";
import { paymentModes } from "./types";
import { preparerJournal, libelleReglementGroupe, etatsCorrection, peutRetablir, modesEnVigueur, avertissementCorrectionSepa } from "./journal-utils";

interface TabJournalProps {
  loading: boolean;
  payments: any[];
  encaissements: any[];
  avoirs: any[];
  toast: (message: string, type?: "error" | "success" | "warning" | "info", duration?: number) => void;
  refreshAll: () => Promise<void>;
}

export function TabJournal({ loading, payments, encaissements, toast, refreshAll }: TabJournalProps) {
  const [journalSearch, setJournalSearch] = useState("");
  const [journalDateFrom, setJournalDateFrom] = useState("");
  const [journalDateTo, setJournalDateTo] = useState("");
  const [journalMontantMin, setJournalMontantMin] = useState("");
  const [journalMontantMax, setJournalMontantMax] = useState("");
  const [journalMode, setJournalMode] = useState("all");
  const [correctionEnc, setCorrectionEnc] = useState<any | null>(null);
  const [correctionMontant, setCorrectionMontant] = useState("");
  const [correctionMode, setCorrectionMode] = useState("");
  const [correctionRef, setCorrectionRef] = useState("");
  const [correctionRaison, setCorrectionRaison] = useState("");
  const inputCls = "w-full px-3 py-2.5 rounded-lg border border-blue-500/8 font-body text-sm bg-cream focus:border-blue-500 focus:outline-none";

  // Écritures déjà annulées et contre-passations déjà rattrapées : le bouton
  // « Corriger » restait proposé sur une écriture annulée (GAGNARD, 11/2026).
  const { annulees, retablies } = useMemo(() => etatsCorrection(encaissements), [encaissements]);
  const [retablissement, setRetablissement] = useState<string | null>(null);

  // Le payé d'une commande, recalculé depuis le journal (jamais de tête).
  const recalculerCommande = async (paymentId: string) => {
    const encSnap = await getDocs(query(collection(db, "encaissements"), where("paymentId", "==", paymentId)));
    const totalEnc = encSnap.docs.reduce((total, snapshot) => total + (snapshot.data().montant || 0), 0);
    const paymentRef = doc(db, "payments", paymentId);
    const paymentSnapshot = await getDoc(paymentRef);
    if (paymentSnapshot.exists()) {
      const totalTTC = paymentSnapshot.data().totalTTC || 0;
      await updateDoc(paymentRef, {
        paidAmount: Math.max(0, totalEnc),
        status: totalEnc >= totalTTC ? "paid" : totalEnc > 0 ? "partial" : "pending",
        // Mode affiché dans l'Historique : celui des écritures non annulées.
        ...modesEnVigueur(encSnap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      });
    }
  };

  // Rattraper une contre-passation faite par erreur : l'écriture d'origine est
  // réenregistrée aujourd'hui (nouvelle écriture chaînée, rien n'est effacé).
  const retablir = async (cp: any) => {
    const commande = cp.paymentId ? payments.find((p: any) => p.id === cp.paymentId) : null;
    const verdict = peutRetablir(cp, encaissements, commande);
    if (!verdict.ok) { toast(verdict.raison, "warning", 7000); return; }
    const o = verdict.original;
    const dateOrigine = o.date?.seconds ? new Date(o.date.seconds * 1000) : null;
    if (!confirm(
      `Rétablir l'écriture annulée par erreur ?\n\n`
      + `${o.familyName || ""} · ${(Number(o.montant) || 0).toFixed(2)} € · ${o.modeLabel || o.mode}${dateOrigine ? ` du ${dateOrigine.toLocaleDateString("fr-FR")}` : ""}${commande?.invoiceNumber ? ` · facture ${commande.invoiceNumber}` : ""}\n`
      + `${o.ref ? `Réf. ${o.ref}\n` : ""}\n`
      + `Une nouvelle écriture identique est enregistrée aujourd'hui (une correction ne retouche jamais un mois passé, déjà transmis au cabinet) ; l'originale et sa contre-passation restent visibles.`,
    )) return;
    setRetablissement(cp.id);
    try {
      await createEncaissement({
        paymentId: o.paymentId, familyId: o.familyId, familyName: o.familyName,
        montant: Number(o.montant) || 0, mode: o.mode, modeLabel: o.modeLabel || o.mode,
        ref: o.ref || "", activityTitle: o.activityTitle,
        raison: `Rétablissement : contre-passation faite par erreur${dateOrigine ? ` (écriture d'origine du ${dateOrigine.toLocaleDateString("fr-FR")})` : ""}`,
        retablitDe: cp.id,
        // Datée d'aujourd'hui, comme la contre-passation qu'elle rattrape : à la
        // date d'origine, elle modifiait un mois déjà transmis au cabinet
        // (GAGNARD, septembre 2026).
        // Une écriture née d'une ligne du relevé la garde : la ligne reste « encaissée ».
        ...(o.bankLineKey ? { bankLineKey: o.bankLineKey, bankLineLabel: o.bankLineLabel || "" } : {}),
      });
      if (o.paymentId) await recalculerCommande(o.paymentId);
      toast("Écriture rétablie", "success");
      await refreshAll();
    } catch (e: any) {
      toast(`Rétablissement impossible : ${e?.message || e}`, "error", 7000);
    } finally {
      setRetablissement(null);
    }
  };

  const { filtered, totalsByMode, grandTotal } = preparerJournal(payments, encaissements, {
    dateFrom: journalDateFrom,
    dateTo: journalDateTo,
    montantMin: journalMontantMin,
    montantMax: journalMontantMax,
    mode: journalMode,
    search: journalSearch,
  });

  const hasFilters = Boolean(
    journalDateFrom || journalDateTo || journalMontantMin || journalMontantMax || journalMode !== "all" || journalSearch,
  );

  const resetFilters = () => {
    setJournalDateFrom("");
    setJournalDateTo("");
    setJournalMontantMin("");
    setJournalMontantMax("");
    setJournalMode("all");
    setJournalSearch("");
  };

  if (loading) {
    return <div className="text-center py-16"><Loader2 className="w-8 h-8 animate-spin text-blue-500 mx-auto" /></div>;
  }

  return (
    <div>
      <div className="flex flex-wrap gap-3 mb-4">
        {Object.entries(totalsByMode).sort(([, a], [, b]) => b - a).map(([mode, total]) => {
          const modeObj = paymentModes.find((item) => item.id === mode);
          return (
            <div key={mode} onClick={() => setJournalMode(journalMode === mode ? "all" : mode)}
              className={`flex flex-col items-center px-4 py-2.5 rounded-xl cursor-pointer transition-all ${journalMode === mode ? "bg-blue-500 text-white ring-2 ring-blue-300" : "bg-sand hover:bg-blue-50"}`}>
              <div className={`font-body text-[10px] uppercase font-semibold ${journalMode === mode ? "text-white/70" : "text-slate-600"}`}>{modeObj?.label || mode}</div>
              <div className={`font-body text-lg font-bold ${journalMode === mode ? "text-white" : "text-blue-800"}`}>{total.toFixed(2)}€</div>
            </div>
          );
        })}
        <div className="flex flex-col items-center px-4 py-2.5 rounded-xl bg-green-50">
          <div className="font-body text-[10px] uppercase font-semibold text-green-600">Total encaissé</div>
          <div className="font-body text-lg font-bold text-green-600">{grandTotal.toFixed(2)}€</div>
        </div>
      </div>

      <Card padding="sm" className="mb-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
          <div><label className="font-body text-[10px] text-slate-600 uppercase block mb-0.5">Date de</label><input type="date" value={journalDateFrom} onChange={(event) => setJournalDateFrom(event.target.value)} className={inputCls} /></div>
          <div><label className="font-body text-[10px] text-slate-600 uppercase block mb-0.5">Date à</label><input type="date" value={journalDateTo} onChange={(event) => setJournalDateTo(event.target.value)} className={inputCls} /></div>
          <div><label className="font-body text-[10px] text-slate-600 uppercase block mb-0.5">Montant min</label><input type="number" step="0.01" placeholder="0" value={journalMontantMin} onChange={(event) => setJournalMontantMin(event.target.value)} className={inputCls} /></div>
          <div><label className="font-body text-[10px] text-slate-600 uppercase block mb-0.5">Montant max</label><input type="number" step="0.01" placeholder="9999" value={journalMontantMax} onChange={(event) => setJournalMontantMax(event.target.value)} className={inputCls} /></div>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <select value={journalMode} onChange={(event) => setJournalMode(event.target.value)} className={`${inputCls} w-40`}>
            <option value="all">Tous les modes</option>
            {paymentModes.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
          </select>
          <div className="relative flex-1 min-w-[150px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input placeholder="Nom, prestation, référence…" value={journalSearch} onChange={(event) => setJournalSearch(event.target.value)} className={`${inputCls} !pl-9`} />
          </div>
          {hasFilters && (
            <button type="button" onClick={resetFilters}
              className="font-body text-xs text-red-500 bg-red-50 px-3 py-1.5 rounded-lg border-none cursor-pointer hover:bg-red-100">Effacer</button>
          )}
          <span className="font-body text-xs text-slate-600">{filtered.length} mouvement{filtered.length > 1 ? "s" : ""}</span>
          <button type="button" onClick={async () => {
            // Paiement réussi chez CAWL mais absent du journal (page fermée trop tôt) :
            // on rejoue la vérification auprès de CAWL avec sa référence.
            const reference = window.prompt("Référence CAWL du paiement manquant (colonne « Référence commerçant », ex. CE-1790940007421-olz1b) :")?.trim();
            if (!reference) return;
            try {
              const r = await authFetch("/api/admin/cawl-rattraper", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reference }) });
              const d = await r.json().catch(() => ({}));
              if (!r.ok) { toast(d.error || `Erreur ${r.status}`, "error", 9000); return; }
              toast(d.message || "Vérification faite.", d.ok ? "success" : "warning", 9000);
              if (d.ok && !d.deja) await refreshAll();
            } catch (e: any) { toast(e?.message || "Vérification impossible", "error"); }
          }} className="ml-auto font-body text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg cursor-pointer hover:bg-blue-100">
            🔎 Récupérer un paiement CAWL
          </button>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <Card padding="lg" className="text-center"><p className="font-body text-sm text-slate-600">{encaissements.length === 0 ? "Aucun encaissement enregistré." : "Aucun encaissement correspondant aux filtres."}</p></Card>
      ) : (
        <Card className="!p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-sand border-b border-blue-500/8">
                  {["Date", "Client", "Prestation", "Montant", "Mode", "Référence", ""].map((heading) => (
                    <th key={heading} className="px-2 py-2.5 font-body text-[10px] font-semibold text-slate-600 uppercase tracking-wider text-left whitespace-nowrap">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((encaissement) => {
                  const date = encaissement.date?.seconds ? new Date(encaissement.date.seconds * 1000) : null;
                  return (
                    <tr key={encaissement.id} className={`border-b border-blue-500/5 hover:bg-blue-50/30 ${(encaissement.montant || 0) < 0 ? "bg-red-50/30" : ""}`}>
                      <td className="px-2 py-2.5 font-body text-xs text-slate-600 whitespace-nowrap">{date ? date.toLocaleDateString("fr-FR") : "—"}</td>
                      <td className="px-2 py-2.5 font-body text-sm font-semibold text-blue-800">{encaissement.familyName || "—"}</td>
                      <td className="px-2 py-2.5 font-body text-xs text-slate-600 max-w-[180px] truncate" title={`${encaissement.activityTitle || ""}${encaissement.raison ? ` — ${encaissement.raison}` : ""}`}>
                        {encaissement.activityTitle || "—"}
                        {encaissement.correctionDe && <span className="text-red-400 ml-1">(annule #{encaissement.correctionDe.slice(-4)})</span>}
                        {encaissement.raison && <span className="text-orange-400 ml-1">— {encaissement.raison}</span>}
                        {libelleReglementGroupe(encaissement) && <div className="text-[10px] text-blue-600 mt-0.5">🔗 {libelleReglementGroupe(encaissement)}</div>}
                      </td>
                      <td className={`px-2 py-2.5 font-body text-sm font-bold whitespace-nowrap ${(encaissement.montant || 0) < 0 ? "text-red-500" : "text-green-600"}`}>{(encaissement.montant || 0).toFixed(2)}€</td>
                      <td className="px-2 py-2.5 whitespace-nowrap"><Badge color={(encaissement.montant || 0) < 0 ? "red" : "blue"}>{encaissement.modeLabel || encaissement.mode || "—"}</Badge></td>
                      <td className="px-2 py-2.5 font-body text-xs text-slate-600 max-w-[120px] truncate" title={encaissement.ref || ""}>{encaissement.ref || "—"}</td>
                      <td className="px-2 py-2.5 whitespace-nowrap">
                        {annulees.has(encaissement.id) && (
                          <span className="font-body text-[10px] text-slate-400" title="Une contre-passation annule déjà cette écriture">annulée</span>
                        )}
                        {encaissement.correctionDe && (encaissement.montant || 0) < 0 && (
                          retablies.has(encaissement.id)
                            ? <span className="font-body text-[10px] text-slate-400">rattrapée</span>
                            : (() => {
                                const v = peutRetablir(encaissement, encaissements, encaissement.paymentId ? payments.find((p: any) => p.id === encaissement.paymentId) : null);
                                return !v.ok ? <span className="font-body text-[10px] text-slate-400" title={v.raison}>annulation justifiée</span> : null;
                              })() || <button type="button" disabled={retablissement === encaissement.id} onClick={() => retablir(encaissement)}
                                title="Contre-passation faite par erreur : réenregistrer l'écriture d'origine, datée d'aujourd'hui"
                                className="font-body text-[10px] text-blue-600 bg-blue-50 px-2 py-1 rounded border-none cursor-pointer hover:bg-blue-100 disabled:opacity-50">
                                {retablissement === encaissement.id ? "…" : "Rétablir"}
                              </button>
                        )}
                        {!encaissement.id?.startsWith("fallback_") && (encaissement.montant || 0) > 0 && !encaissement.correctionDe && !annulees.has(encaissement.id) && (
                          <button type="button" onClick={() => {
                            setCorrectionEnc(encaissement);
                            setCorrectionMontant(encaissement.montant?.toString() || "");
                            setCorrectionMode(encaissement.mode || "");
                            setCorrectionRef(encaissement.ref || "");
                            setCorrectionRaison("");
                          }} className="font-body text-[10px] text-orange-500 bg-orange-50 px-2 py-1 rounded border-none cursor-pointer hover:bg-orange-100">Corriger</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {correctionEnc && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setCorrectionEnc(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={(event) => event.stopPropagation()}>
            <div className="p-5 border-b border-gray-100">
              <h2 className="font-display text-lg font-bold text-blue-800">Corriger un encaissement</h2>
              <p className="font-body text-xs text-slate-600 mt-1">
                Une contre-passation sera créée (écriture négative), puis le bon encaissement sera enregistré. Les deux écritures restent visibles pour la traçabilité.
              </p>
            </div>
            <div className="p-5">
              <div className="bg-red-50 rounded-lg p-3 mb-4">
                <div className="font-body text-xs text-red-500 font-semibold mb-1">Encaissement à corriger</div>
                <div className="font-body text-sm text-blue-800">{correctionEnc.familyName} — {correctionEnc.activityTitle}</div>
                <div className="font-body text-sm font-bold text-red-500">{(correctionEnc.montant || 0).toFixed(2)}€ ({correctionEnc.modeLabel || correctionEnc.mode})</div>
                {/* De quoi reconnaître la bonne ligne : trois écritures identiques
                    ne se distinguaient pas (GAGNARD, 11/2026). */}
                <div className="font-body text-xs text-slate-600 mt-1">
                  Écriture du {correctionEnc.date?.seconds ? new Date(correctionEnc.date.seconds * 1000).toLocaleDateString("fr-FR") : "?"}
                  {(() => { const c = correctionEnc.paymentId ? payments.find((p: any) => p.id === correctionEnc.paymentId) : null; return c ? ` · ${c.invoiceNumber ? `facture ${c.invoiceNumber}` : "commande sans facture"}${c.echeance && c.echeancesTotal > 1 ? ` · échéance ${c.echeance}/${c.echeancesTotal}` : ""}` : ""; })()}
                </div>
                {correctionEnc.ref && <div className="font-body text-[11px] text-slate-500 mt-0.5 break-words">Réf. {correctionEnc.ref}</div>}
              </div>

              <div className="font-body text-xs font-semibold text-blue-800 mb-2">Raison de la correction *</div>
              <input value={correctionRaison} onChange={(event) => setCorrectionRaison(event.target.value)} placeholder="Ex: erreur de montant, mauvais mode de paiement..."
                className="w-full px-3 py-2 rounded-lg border border-blue-500/8 font-body text-sm bg-cream mb-3" />

              <div className="font-body text-xs font-semibold text-blue-800 mb-2">Nouveau montant (0 = annulation pure)</div>
              <input type="number" step="0.01" value={correctionMontant} onChange={(event) => setCorrectionMontant(event.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-blue-500/8 font-body text-sm bg-cream mb-3" />

              <div className="font-body text-xs font-semibold text-blue-800 mb-2">Mode de paiement</div>
              <select value={correctionMode} onChange={(event) => setCorrectionMode(event.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-blue-500/8 font-body text-sm bg-cream mb-3">
                {paymentModes.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
              </select>
              {(() => {
                const alerte = avertissementCorrectionSepa(correctionMode, correctionEnc.mode, safeNumber(correctionMontant));
                return alerte ? <div className="font-body text-xs text-orange-800 bg-orange-50 border border-orange-200 rounded-lg p-2.5 -mt-1 mb-3">{alerte}</div> : null;
              })()}

              <div className="font-body text-xs font-semibold text-blue-800 mb-2">Référence</div>
              <input value={correctionRef} onChange={(event) => setCorrectionRef(event.target.value)} placeholder="N° chèque, réf virement..."
                className="w-full px-3 py-2 rounded-lg border border-blue-500/8 font-body text-sm bg-cream mb-4" />
            </div>
            <div className="p-5 border-t border-gray-100 flex gap-3">
              <button type="button" onClick={() => setCorrectionEnc(null)}
                className="flex-1 py-2.5 rounded-lg font-body text-sm text-slate-600 bg-gray-100 border-none cursor-pointer">Annuler</button>
              <button type="button" onClick={async () => {
                if (!correctionRaison) {
                  toast("Indiquez la raison de la correction.", "warning");
                  return;
                }
                const newMontant = safeNumber(correctionMontant);

                await createEncaissement({
                  paymentId: correctionEnc.paymentId,
                  familyId: correctionEnc.familyId,
                  familyName: correctionEnc.familyName,
                  montant: -(correctionEnc.montant || 0),
                  mode: correctionEnc.mode,
                  modeLabel: `ANNUL. ${correctionEnc.modeLabel || correctionEnc.mode}`,
                  ref: correctionEnc.ref || "",
                  activityTitle: correctionEnc.activityTitle,
                  raison: `Correction : ${correctionRaison}`,
                  correctionDe: correctionEnc.id,
                });

                if (newMontant > 0) {
                  await createEncaissement({
                    paymentId: correctionEnc.paymentId,
                    familyId: correctionEnc.familyId,
                    familyName: correctionEnc.familyName,
                    montant: newMontant,
                    mode: correctionMode,
                    modeLabel: paymentModes.find((mode) => mode.id === correctionMode)?.label || correctionMode,
                    ref: correctionRef,
                    activityTitle: correctionEnc.activityTitle,
                    raison: `Remplacement : ${correctionRaison}`,
                  });
                }

                if (correctionEnc.paymentId) await recalculerCommande(correctionEnc.paymentId);

                setCorrectionEnc(null);
                await refreshAll();
              }} className="flex-1 py-2.5 rounded-lg font-body text-sm font-semibold text-white bg-orange-500 border-none cursor-pointer hover:bg-orange-600">
                Contre-passer et corriger
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
