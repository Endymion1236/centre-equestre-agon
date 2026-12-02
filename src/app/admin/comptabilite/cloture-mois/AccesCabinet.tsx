"use client";
/**
 * Le lien de l'espace du cabinet (lib/acces-cabinet, route
 * api/admin/acces-cabinet) : créer, envoyer à la comptable, couper.
 * Le lien n'est montré qu'à sa création (seule son empreinte est gardée).
 */
import { useEffect, useState } from "react";
import { KeyRound, Loader2, Send, Copy, Ban } from "lucide-react";
import { authFetch } from "@/lib/auth-fetch";

const dateHeure = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

export default function AccesCabinet() {
  const [etat, setEtat] = useState<any | null>(null);
  const [lien, setLien] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  const charger = async () => {
    const r = await authFetch("/api/admin/acces-cabinet");
    const d = await r.json().catch(() => null);
    if (r.ok && d) setEtat(d);
  };
  useEffect(() => { void charger(); }, []);

  const action = async (corps: any, succes: (d: any) => string) => {
    setOccupe(true); setMessage(null);
    try {
      const r = await authFetch("/api/admin/acces-cabinet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) throw new Error(d?.error || `erreur ${r.status}`);
      if (d.lien) setLien(d.lien);
      if (corps.action === "couper") setLien("");
      setMessage({ ok: true, texte: succes(d) });
      await charger();
    } catch (e: any) { setMessage({ ok: false, texte: e?.message || String(e) }); }
    setOccupe(false);
  };

  const creer = () => {
    if (etat?.actif && !window.confirm("Un lien existe déjà. En créer un nouveau coupe l'ancien : la comptable devra utiliser le nouveau. Continuer ?")) return;
    void action({ action: "creer" }, () => "Lien créé. Envoyez-le à la comptable (bouton ci-dessous) : il ne sera plus affiché ensuite.");
  };
  const couper = () => {
    if (!window.confirm("Couper l'accès ? Le lien de la comptable ne marchera plus (l'envoi mensuel par email continue).")) return;
    void action({ action: "couper" }, () => "Accès coupé.");
  };
  const copier = async () => {
    try { await navigator.clipboard.writeText(lien); setMessage({ ok: true, texte: "Lien copié." }); } catch { setMessage({ ok: false, texte: "Copie impossible : sélectionnez le lien à la main." }); }
  };

  const dernier = etat?.acces?.[0];
  return (
    <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/40 p-3">
      <div className="flex items-center gap-2 font-body text-sm font-semibold text-blue-800"><KeyRound size={15} /> Accès de la comptable aux pièces</div>
      <p className="font-body text-xs text-slate-600 mt-1">
        Un lien personnel, sans mot de passe, vers une page où la comptable télécharge le colis de n&apos;importe quel mois depuis juillet 2026 (le même que l&apos;envoi mensuel, refait au moment du clic). Elle ne voit rien d&apos;autre et ne peut rien modifier.
      </p>
      {etat && (
        <p className="font-body text-xs mt-2 text-slate-700">
          {etat.actif ? <>✓ Accès ouvert depuis le {dateHeure(etat.creeLe)}{dernier ? ` · dernière visite le ${dateHeure(dernier.at)}${dernier.mois ? ` (colis ${dernier.mois})` : ""}` : " · pas encore utilisé"}.</> : "Aucun accès ouvert."}
        </p>
      )}
      <div className="flex flex-wrap gap-2 mt-2">
        <button type="button" onClick={creer} disabled={occupe}
          className="flex items-center gap-1.5 font-body text-xs font-semibold text-white bg-blue-600 px-3 py-2 rounded-lg border-none cursor-pointer disabled:opacity-50">
          {occupe ? <Loader2 size={13} className="animate-spin" /> : <KeyRound size={13} />} {etat?.actif ? "Refaire un lien" : "Créer le lien"}
        </button>
        {etat?.actif && (
          <button type="button" onClick={couper} disabled={occupe}
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-red-700 bg-white border border-red-200 px-3 py-2 rounded-lg cursor-pointer disabled:opacity-50">
            <Ban size={13} /> Couper l&apos;accès
          </button>
        )}
      </div>
      {lien && (
        <div className="mt-3 bg-white rounded-lg border border-blue-200 p-2">
          <div className="font-body text-[11px] text-slate-500 mb-1">Lien de la comptable (affiché une seule fois) :</div>
          <div className="font-mono text-[11px] break-all text-slate-800">{lien}</div>
          <div className="flex flex-wrap gap-2 mt-2">
            <button type="button" onClick={() => action({ action: "envoyer", lien }, (d) => `Lien et mode d'emploi envoyés à ${d.to.join(", ")} (copie à vous).`)} disabled={occupe || !etat?.emailComptable}
              className="flex items-center gap-1.5 font-body text-xs font-semibold text-white bg-green-600 px-3 py-2 rounded-lg border-none cursor-pointer disabled:opacity-50">
              <Send size={13} /> Envoyer à {etat?.emailComptable || "la comptable"}
            </button>
            <button type="button" onClick={copier} className="flex items-center gap-1.5 font-body text-xs text-blue-700 bg-white border border-blue-200 px-3 py-2 rounded-lg cursor-pointer">
              <Copy size={13} /> Copier
            </button>
          </div>
        </div>
      )}
      {message && <p className={`font-body text-xs mt-2 ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.texte}</p>}
    </div>
  );
}
