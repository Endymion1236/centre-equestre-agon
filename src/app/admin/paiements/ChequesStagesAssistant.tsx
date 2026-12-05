"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Card } from "@/components/ui";
import { messageCaisseAtelier } from "@/lib/assistant-atelier-client";
import { authFetch } from "@/lib/auth-fetch";

type Commande = {
  id: string;
  commande: string;
  famille: string;
  stage: string;
  montantAttendu: number;
  dateLimite: string | null;
  montantRecu: number | null;
  statut: "attendu" | "confirme" | "a_verifier";
};
const endpoint = "/api/admin/assistant-cheques";
const heureParis = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long", timeStyle: "short" });
const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const champ = "block w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm";
const boutons = "rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";

function centimes(texte: string) {
  const net = texte.trim();
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(net)) return NaN;
  const [entier, decimal = ""] = net.replace(",", ".").split(".");
  return Number(entier) * 100 + Number(decimal.padEnd(2, "0"));
}

export function ChequesStagesAssistant({ rafraichirPaiements }: { rafraichirPaiements?: () => Promise<void> }) {
  const [commandes, setCommandes] = useState<Commande[] | null>(null);
  const [lectureErreur, setLectureErreur] = useState(false);
  const [saisie, setSaisie] = useState<Commande | null>(null);
  const [feedback, setFeedback] = useState("");
  const [alerte, setAlerte] = useState("");
  const [enCours, setEnCours] = useState(false);
  const verrou = useRef(false);

  const actualiser = useCallback(async (signal?: AbortSignal) => {
    try {
      const rep = await authFetch(endpoint, { cache: "no-store", signal });
      if (!rep.ok) throw new Error("Liste indisponible");
      const data = await rep.json();
      if (signal?.aborted) return;
      setCommandes(data.commandes);
      setLectureErreur(false);
    } catch {
      if (!signal?.aborted) setLectureErreur(true);
    }
  }, []);
  useEffect(() => {
    const controle = new AbortController();
    void actualiser(controle.signal);
    return () => controle.abort();
  }, [actualiser]);

  async function enregistrer(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!saisie || verrou.current) return;
    const fd = new FormData(e.currentTarget);
    const montantCentimes = centimes(String(fd.get("montant") ?? ""));
    if (!Number.isSafeInteger(montantCentimes) || montantCentimes <= 0 || !String(fd.get("reference") ?? "").trim()) {
      setAlerte("Vérifie le montant et la référence du chèque.");
      return;
    }
    const attesteReceptionPhysique = fd.get("recu") === "oui";
    if (!attesteReceptionPhysique) {
      setAlerte("Coche cette case uniquement si le chèque a été remis au bureau.");
      return;
    }
    verrou.current = true;
    setEnCours(true);
    setAlerte("");
    setFeedback("");
    try {
      const rep = await authFetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paiementId: saisie.id, montantCentimes, reference: fd.get("reference"), attesteReceptionPhysique }) });
      const result = await rep.json();
      if (!rep.ok || !result.ok) {
        setAlerte(result.raison === "jour_clos" || result.raison === "journal_a_verifier"
          ? messageCaisseAtelier(result.raison) : rep.status === 409
          ? "Ce dossier a changé ou un chèque a déjà été enregistré. Vérifie la liste avant de réessayer."
          : "La saisie a été refusée. Vérifie la référence et tes droits.");
        if (rep.status === 409) await actualiser();
        return;
      }
      setFeedback(result.decision === "confirme"
        ? "Chèque enregistré. Tous les jours du stage sont confirmés."
        : "Chèque enregistré. Aucun jour n’a été confirmé : dossier à vérifier.");
      setSaisie(null);
      await actualiser();
      await rafraichirPaiements?.().catch(() => undefined);
    } catch {
      setAlerte("Résultat inconnu. Actualise la liste avant de réessayer.");
    } finally {
      verrou.current = false;
      setEnCours(false);
    }
  }

  return (
    <Card padding="md" className="space-y-3">
      <div>
        <h3 className="font-display font-bold text-blue-800">Chèques des stages gérés par l’assistant</h3>
        <p className="text-sm text-slate-600">Atelier local : dossiers fictifs, aucune remise bancaire et aucun e-mail.</p>
      </div>
      {lectureErreur && <p role="alert" className="text-sm text-red-800">Liste indisponible. <button type="button" className="underline" onClick={() => void actualiser()}>Actualiser</button></p>}
      {feedback && <p role="status" className="rounded-md bg-blue-50 p-2 text-sm text-blue-900">{feedback}</p>}
      {alerte && <p role="alert" className="rounded-md bg-red-50 p-2 text-sm text-red-900">{alerte}</p>}
      {!lectureErreur && commandes === null && <p className="text-sm">Chargement…</p>}
      {commandes?.length === 0 && <p className="text-sm">Aucune commande de stage par chèque.</p>}
      {commandes?.map(c => (
        <div key={c.id} className="space-y-2 border-t border-slate-100 pt-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="text-sm">
              <strong>{c.famille || "Famille fictive"}</strong> · {c.stage}
              <div className="text-slate-600">{c.commande} · {euros.format(c.montantAttendu)} attendus (total, pas un acompte)</div>
              {c.dateLimite && c.statut === "attendu" && <div className="text-slate-600">À recevoir avant le {heureParis.format(new Date(c.dateLimite))} (heure de Paris).</div>}
              {c.statut !== "attendu" && <div>
                {c.statut === "confirme" ? "Jours confirmés" : "Dossier à vérifier (jours non confirmés)"}
                {c.montantRecu !== null ? ` · ${euros.format(c.montantRecu)} reçus` : ""}
              </div>}
            </div>
            {c.statut === "attendu" && saisie?.id !== c.id && (
              <button type="button" className={boutons} disabled={enCours}
                onClick={() => { setSaisie(c); setAlerte(""); setFeedback(""); }}>Saisir le chèque reçu</button>
            )}
          </div>
          {saisie?.id === c.id && c.statut === "attendu" && (
            <form key={c.id} onSubmit={enregistrer} className="space-y-2 rounded-md bg-slate-50 p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm">Montant reçu (€)
                  <input name="montant" inputMode="decimal" className={champ} required maxLength={10} />
                </label>
                <label className="text-sm">Référence du chèque
                  <input name="reference" className={champ} required maxLength={40} />
                </label>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" name="recu" value="oui" required /> J’atteste avoir reçu ce chèque au bureau.
              </label>
              <div className="flex gap-2">
                <button type="submit" className={boutons} disabled={enCours}>{enCours ? "Enregistrement…" : "Enregistrer la réception"}</button>
                <button type="button" className="text-sm underline" disabled={enCours} onClick={() => { setSaisie(null); setAlerte(""); }}>Annuler</button>
              </div>
            </form>
          )}
        </div>
      ))}
    </Card>
  );
}
