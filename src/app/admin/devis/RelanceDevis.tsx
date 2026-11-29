"use client";
/**
 * Relance d'un devis envoyé resté sans réponse (29/11/2026).
 * Consigne → l'IA propose objet et texte (api/admin/devis-relance) → Nicolas
 * relit et corrige → envoi par /api/send-email, trace `relances` sur le devis.
 */
import { useState } from "react";
import { arrayUnion, doc, updateDoc } from "firebase/firestore";
import { Loader2, Send, Sparkles, X } from "lucide-react";
import { db } from "@/lib/firebase";
import { authFetch } from "@/lib/auth-fetch";
import { CONSIGNES_RELANCE, paragraphesRelance } from "@/lib/devis-relance";
import { emailButton, emailLayout, emailParagraphe as P, emailSignature, emailTitre } from "@/lib/email-templates";

export interface DevisARelancer {
  id?: string;
  numero: string;
  familyId: string;
  familyName: string;
  familyEmail: string;
  token?: string;
  relances?: { le?: string; objet?: string }[];
}

export default function RelanceDevis({ devis, onFerme, onEnvoye }: { devis: DevisARelancer; onFerme: () => void; onEnvoye: () => void }) {
  const [consigne, setConsigne] = useState(CONSIGNES_RELANCE[0].consigne);
  const [objet, setObjet] = useState("");
  const [message, setMessage] = useState("");
  const [redaction, setRedaction] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const dejaRelance = devis.relances || [];

  const rediger = async () => {
    setRedaction(true); setErreur("");
    try {
      const r = await authFetch("/api/admin/devis-relance", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ devisId: devis.id, consigne }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `erreur ${r.status}`);
      setObjet(j.objet); setMessage(j.message);
    } catch (e: any) { setErreur(e?.message || String(e)); }
    setRedaction(false);
  };

  const envoyer = async () => {
    if (!message.trim() || !objet.trim()) return;
    if (!devis.familyEmail) { setErreur("Ce devis n'a pas d'adresse email."); return; }
    if (!confirm(`Envoyer cette relance à ${devis.familyEmail} ?`)) return;
    setEnvoi(true); setErreur("");
    try {
      const lien = devis.token ? `${window.location.origin}/devis/${devis.token}` : "";
      const html = emailLayout([
        emailTitre(`Devis ${devis.numero}`),
        ...paragraphesRelance(message).map((p) => P(p, 14)),
        lien ? emailButton("Accepter ou refuser ce devis", lien) : "",
        emailSignature(),
      ].join("\n"), objet.trim());
      const r = await authFetch("/api/send-email", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: devis.familyEmail, subject: objet.trim(), html, context: "admin_devis_relance", template: "devis_relance", familyId: devis.familyId }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `erreur ${r.status}`);
      if (j?.skipped) throw new Error(`email non parti (${j.reason || j.skipped})`);
      await updateDoc(doc(db, "devis", devis.id!), {
        relances: arrayUnion({ le: new Date().toISOString(), objet: objet.trim() }),
        derniereRelanceLe: new Date().toISOString(),
      });
      onEnvoye();
    } catch (e: any) { setErreur(e?.message || String(e)); }
    setEnvoi(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onFerme}>
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-lg font-bold text-blue-800">Relancer le devis {devis.numero}</h2>
          <button type="button" onClick={onFerme} className="bg-transparent border-none cursor-pointer text-slate-400"><X size={18} /></button>
        </div>
        <p className="font-body text-xs text-slate-500 mb-3">
          {devis.familyName} · {devis.familyEmail || "sans email"}
          {dejaRelance.length > 0 && ` · déjà relancé ${dejaRelance.length} fois (dernière le ${new Date(dejaRelance[dejaRelance.length - 1].le || "").toLocaleDateString("fr-FR")})`}
        </p>

        <label className="font-body text-xs font-semibold text-slate-600">Consigne pour l'IA</label>
        <div className="flex gap-1.5 flex-wrap my-1.5">
          {CONSIGNES_RELANCE.map((c) => (
            <button key={c.libelle} type="button" onClick={() => setConsigne(c.consigne)}
              className={`font-body text-[11px] px-2.5 py-1 rounded-full border cursor-pointer ${consigne === c.consigne ? "bg-blue-500 text-white border-blue-500" : "bg-white text-blue-700 border-blue-200"}`}>
              {c.libelle}
            </button>
          ))}
        </div>
        <textarea value={consigne} onChange={(e) => setConsigne(e.target.value)} rows={3}
          placeholder="Ex. : rappeler que les places du stage de février partent vite, proposer un appel"
          className="w-full font-body text-sm border border-slate-200 rounded-lg p-2" />
        <button type="button" onClick={rediger} disabled={redaction}
          className="mt-2 flex items-center gap-1.5 font-body text-xs font-semibold text-white bg-purple-500 hover:bg-purple-600 px-3 py-2 rounded-lg border-none cursor-pointer disabled:opacity-50">
          {redaction ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
          {message ? "Rédiger à nouveau" : "Rédiger avec l'IA"}
        </button>

        {(message || objet) && (
          <div className="mt-4">
            <label className="font-body text-xs font-semibold text-slate-600">Objet</label>
            <input value={objet} onChange={(e) => setObjet(e.target.value)} className="w-full font-body text-sm border border-slate-200 rounded-lg p-2 mb-2" />
            <label className="font-body text-xs font-semibold text-slate-600">Message (à relire et corriger)</label>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={10}
              className="w-full font-body text-sm border border-slate-200 rounded-lg p-2" />
            <p className="font-body text-[11px] text-slate-400">
              La signature du club est ajoutée automatiquement{devis.token ? ", ainsi que le bouton « Accepter ou refuser ce devis »" : ""}.
            </p>
          </div>
        )}

        {erreur && <p className="font-body text-xs text-red-600 mt-2">{erreur}</p>}

        <div className="flex justify-end gap-2 mt-4">
          <button type="button" onClick={onFerme} className="font-body text-xs text-slate-500 bg-gray-100 px-3 py-2 rounded-lg border-none cursor-pointer">Annuler</button>
          <button type="button" onClick={envoyer} disabled={envoi || !message.trim() || !objet.trim()}
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-white bg-blue-500 hover:bg-blue-600 px-3 py-2 rounded-lg border-none cursor-pointer disabled:opacity-50">
            {envoi ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Envoyer la relance
          </button>
        </div>
      </div>
    </div>
  );
}
