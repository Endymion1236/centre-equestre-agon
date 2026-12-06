"use client";
import React, { useState } from "react";
import { Card } from "@/components/ui";
import {
  confirmerDeclarationPaiement,
  libelleModeDeclaration,
  libelleStatutDeclaration,
  rejeterDeclarationPaiement,
  type DeclarationPaiement,
} from "./declarations-actions";
import { ChequesStagesAssistant } from "./ChequesStagesAssistant";
import { nombreEcheances } from "@/lib/echeancier-paiement";

interface TabDeclarationsProps {
  loading: boolean;
  payments: any[];
  declarations: any[];
  setDeclarations: React.Dispatch<React.SetStateAction<any[]>>;
  /** Déjà validées, rejetées ou réglées en ligne : consultation seule. */
  declarationsTraitees?: any[];
  families: any[];
  avoirs: any[];
  broadcastSource: any | null;
  setBroadcastSource: React.Dispatch<React.SetStateAction<any | null>>;
  broadcastRows: any[];
  setBroadcastRows: React.Dispatch<React.SetStateAction<any[]>>;
  broadcastSearch: string;
  setBroadcastSearch: React.Dispatch<React.SetStateAction<string>>;
  broadcastSending: boolean;
  setBroadcastSending: React.Dispatch<React.SetStateAction<boolean>>;
  toast: (message: string, type?: "error" | "success" | "warning" | "info", duration?: number) => void;
  setPayments: React.Dispatch<React.SetStateAction<any[]>>;
  refreshAll?: () => Promise<void>;
}

function classeMode(mode: string): string {
  if (mode === "cheque") return "bg-blue-50 text-blue-700";
  if (mode === "virement") return "bg-purple-50 text-purple-700";
  if (mode === "cb_terminal") return "bg-cyan-50 text-cyan-700";
  return "bg-green-50 text-green-700";
}

function iconeMode(mode: string): string {
  if (mode === "cheque") return "📝";
  if (mode === "virement") return "🏦";
  if (mode === "cb_terminal") return "💳";
  return "💵";
}

export function TabDeclarations(props: TabDeclarationsProps) {
  const { declarations, setDeclarations, declarationsTraitees = [], toast, refreshAll } = props;
  const [historiqueOuvert, setHistoriqueOuvert] = useState(false);
  const [confirmingDeclId, setConfirmingDeclId] = useState<string | null>(null);

  const retirerDeLaListe = (id: string) => {
    setDeclarations((previous) => previous.filter((declaration) => declaration.id !== id));
  };

  const rafraichir = async () => {
    if (!refreshAll) return;
    try {
      await refreshAll();
    } catch {
      // Le rafraîchissement visuel est non bloquant pour l'opération comptable.
    }
  };

  const confirmer = async (declaration: DeclarationPaiement) => {
    const mode = libelleModeDeclaration(declaration.mode).toLowerCase();
    const nb = nombreEcheances(declaration.paymentPlan);
    const question = nb > 1
      ? `Valider l'inscription de ${declaration.familyName} et créer ${nb} échéances mensuelles pour un total de ${declaration.montant.toFixed(2)}€ par ${mode} ?\n\nAucun encaissement ne sera enregistré maintenant.`
      : `Confirmer réception de ${declaration.montant.toFixed(2)}€ par ${mode} de ${declaration.familyName} ?`;
    if (!confirm(question)) return;

    setConfirmingDeclId(declaration.id);
    try {
      const result = await confirmerDeclarationPaiement(declaration);
      if (result.dejaConfirmee) {
        toast("Déjà confirmé", "info");
        retirerDeLaListe(declaration.id);
        return;
      }

      retirerDeLaListe(declaration.id);
      await rafraichir();
      const nb = nombreEcheances(declaration.paymentPlan);
      toast(nb > 1
        ? `✅ Inscription validée — ${nb} échéances créées`
        : `✅ Paiement de ${declaration.familyName} confirmé`, "success");
    } catch (error) {
      console.error("Erreur confirmation:", error);
      toast("Erreur lors de la confirmation", "error");
    } finally {
      setConfirmingDeclId(null);
    }
  };

  const rejeter = async (declaration: DeclarationPaiement) => {
    if (
      declaration.type === "inscription_annuelle" &&
      !confirm(`Rejeter cette inscription annuelle de ${declaration.familyName} ? La/les place(s) réservée(s) seront libérée(s).`)
    ) return;

    await rejeterDeclarationPaiement(declaration);
    retirerDeLaListe(declaration.id);
    await rafraichir();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold text-blue-800">Déclarations de paiement</h2>
        <span className="font-body text-xs text-slate-500">{declarations.length} en attente de confirmation</span>
      </div>

      {process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_ASSISTANT_BUREAU_DEMO === "1" &&
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === "demo-club-assistant" &&
        <ChequesStagesAssistant rafraichirPaiements={refreshAll} />}

      {declarations.length === 0 ? (
        <Card padding="lg" className="text-center">
          <p className="font-body text-sm text-slate-500">Aucune déclaration en attente.</p>
          <p className="font-body text-xs text-slate-400 mt-1">Les familles peuvent déclarer un règlement différé depuis leur espace.</p>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {declarations.map((rawDeclaration: any) => {
            const declaration = rawDeclaration as DeclarationPaiement;
            const nbEcheances = nombreEcheances(declaration.paymentPlan);
            const date = declaration.createdAt?.seconds
              ? new Date(declaration.createdAt.seconds * 1000)
              : new Date();
            const enCours = confirmingDeclId === declaration.id;

            return (
              <Card key={declaration.id} padding="md">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-body text-base font-bold text-blue-800">{declaration.familyName}</span>
                      <span className={`font-body text-xs font-semibold px-2 py-0.5 rounded-full ${classeMode(declaration.mode)}`}>
                        {iconeMode(declaration.mode)} {libelleModeDeclaration(declaration.mode)}
                      </span>
                    </div>
                    <div className="font-body text-sm text-slate-600">{declaration.activityTitle}</div>
                    {/* Forfait et créneaux demandés : sans eux, la déclaration
                        ne disait ni quel cours ni quel jour était réservé. */}
                    {(declaration.detailLignes || []).map((ligne) => (
                      <div key={ligne} className="font-body text-xs text-blue-700 bg-blue-50 rounded-md px-2 py-1 mt-1 inline-block mr-1">{ligne}</div>
                    ))}
                    {(declaration.familyEmail || declaration.familyPhone) && (
                      <div className="font-body text-xs text-slate-400 mt-1">
                        {[declaration.familyEmail, declaration.familyPhone].filter(Boolean).join(" · ")}
                      </div>
                    )}
                    {nbEcheances > 1 && (
                      <div className="font-body text-xs font-semibold text-indigo-700 bg-indigo-50 rounded-lg px-2.5 py-1.5 mt-2 inline-block">
                        📅 {nbEcheances} échéances mensuelles · aucun encaissement immédiat
                      </div>
                    )}
                    {declaration.note && <div className="font-body text-xs text-slate-400 mt-1 italic">&quot;{declaration.note}&quot;</div>}
                    <div className="font-body text-xs text-slate-400 mt-1">
                      {date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
                    </div>
                  </div>

                  <div className="text-right flex-shrink-0">
                    <div className="font-body text-[10px] text-slate-400">{nbEcheances > 1 ? "Total inscription" : "Montant"}</div>
                    <div className="font-body text-xl font-bold text-blue-500 mb-2">{(declaration.montant || 0).toFixed(2)}€</div>
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        disabled={enCours}
                        onClick={() => void confirmer(declaration)}
                        className={`font-body text-xs font-semibold text-white px-4 py-2 rounded-lg border-none cursor-pointer ${enCours ? "bg-gray-400 cursor-not-allowed" : "bg-green-500 hover:bg-green-600"}`}
                      >
                        {enCours
                          ? "⏳ Validation..."
                          : nbEcheances > 1
                            ? `✓ Créer les ${nbEcheances} échéances`
                            : "✓ Confirmer réception"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void rejeter(declaration)}
                        className="font-body text-xs text-red-400 hover:text-red-600 bg-transparent border-none cursor-pointer"
                      >
                        Rejeter
                      </button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ─── Déjà traitées ───────────────────────────────────────────────
          Une déclaration validée, rejetée, ou réglée en ligne par la famille
          quittait l'écran sans trace : impossible de dire si elle avait
          existé, et ce qu'elle était devenue. */}
      {declarationsTraitees.length > 0 && (
        <div>
          <button type="button" onClick={() => setHistoriqueOuvert((v) => !v)}
            className="font-body text-xs font-semibold text-slate-500 bg-transparent border-none cursor-pointer p-0 hover:text-slate-700">
            {historiqueOuvert ? "▾" : "▸"} Déclarations déjà traitées ({declarationsTraitees.length})
          </button>
          {historiqueOuvert && (
            <div className="flex flex-col gap-1.5 mt-2">
              {declarationsTraitees.map((brute: any) => {
                const d = brute as DeclarationPaiement;
                const quand = d.createdAt?.seconds ? new Date(d.createdAt.seconds * 1000) : null;
                return (
                  <div key={d.id} className="flex items-center justify-between gap-3 bg-white border border-gray-100 rounded-lg px-3 py-2">
                    <div className="min-w-0">
                      <div className="font-body text-sm font-semibold text-slate-700 truncate">
                        {d.familyName} · {(d.montant || 0).toFixed(2)}€ · {libelleModeDeclaration(d.mode)}
                      </div>
                      <div className="font-body text-xs text-slate-400 truncate">
                        {d.activityTitle}{quand ? ` · déclarée le ${quand.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}` : ""}
                      </div>
                    </div>
                    <span className={`font-body text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 border ${
                      d.status === "confirmed" ? "bg-green-50 text-green-700 border-green-200"
                      : d.status === "rejected" ? "bg-red-50 text-red-600 border-red-200"
                      : "bg-blue-50 text-blue-700 border-blue-200"}`}>
                      {libelleStatutDeclaration(d.status)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
