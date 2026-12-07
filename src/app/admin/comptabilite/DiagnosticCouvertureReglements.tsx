"use client";
import { useState, type FormEvent } from "react";
import { authFetch } from "@/lib/auth-fetch";
import type { mesurerCouvertureReglements } from "@/lib/diagnostic-couverture-reglements";

import type { resumerCommandesSansLien } from "@/lib/diagnostic-commandes-zero";
import type { pistesCarte } from "@/lib/diagnostic-pistes-carte";

type Bilan = Extract<ReturnType<typeof mesurerCouvertureReglements>, { etat: "controle_disponible" }> & {
  natureSansLien?: ReturnType<typeof resumerCommandesSansLien> | null;
  pistesCarte?: ReturnType<typeof pistesCarte>;
  pistesSepa?: { pisteSepaUnique: number; pisteSepaAmbigue: number; sansPisteSepa: number } | null;
};
const moisParis = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" });
const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

export function DiagnosticCouvertureReglements() {
  const [mois, setMois] = useState(() => moisParis.format(new Date()));
  const [bilan, setBilan] = useState<Bilan>();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState("");
  async function lancer(e: FormEvent) {
    e.preventDefault();
    if (enCours) return;
    setBilan(undefined); setErreur(""); setEnCours(true);
    try {
      const r = await authFetch("/api/admin/diagnostic-couverture-reglements?" + new URLSearchParams({ mois }), { cache: "no-store" });
      if (!r.ok) {
        setErreur(r.status === 422 ? "Aucun bilan partiel n’est affiché." : "Comparaison indisponible.");
        return;
      }
      const d = await r.json();
      if (d.etat !== "controle_disponible" || d.mois !== mois) { setErreur("Comparaison indisponible."); return; }
      setBilan(d);
    } catch { setErreur("Comparaison indisponible."); } finally { setEnCours(false); }
  }
  return <section aria-label="Comparaison des commandes et du journal" className="mt-4 border-t pt-4 text-sm">
    <form onSubmit={lancer} className="flex flex-wrap gap-2">
      <label>Mois de la commande <input type="month" required disabled={enCours} value={mois}
        onChange={e => { setMois(e.target.value); setBilan(undefined); setErreur(""); }} /></label>
      <button type="submit" disabled={enCours}>Comparer les commandes au journal</button>
    </form>
    {erreur && <p role="alert">{erreur}</p>}
    {bilan && <div role="status">
      <p>{bilan.commandesExaminees} commandes signalées payées ou réglées en partie pour {bilan.mois}.</p>
      <p>{bilan.liees} avec une écriture initiale positive liée · {bilan.sansLien} sans lien direct
        {" · "}{bilan.avecLienSansLignePositiveInitiale} avec un lien, mais sans écriture initiale positive.</p>
      {bilan.avecLienSansLignePositiveInitiale > 0 && bilan.natureLiensSansInitiale && <p>Pour les commandes liées sans encaissement d’origine :
        {" "}{bilan.natureLiensSansInitiale.avoirOuBon} avec avoir ou bon seul,
        {" "}{bilan.natureLiensSansInitiale.correctionOuRemboursement} avec correction ou remboursement seul,
        {" "}{bilan.natureLiensSansInitiale.tresorerie} avec mouvement de caisse seul,
        {" "}{bilan.natureLiensSansInitiale.mixtes} avec plusieurs types,
        {" "}{bilan.natureLiensSansInitiale.aVerifier} à vérifier. Ces liens ne prouvent pas un règlement.</p>}
      {bilan.sansLien > 0 && (bilan.pistesSepa
        ? <p>Sur les commandes sans lien direct : {bilan.pistesSepa.pisteSepaUnique} avec une piste SEPA cohérente,
          {" "}{bilan.pistesSepa.pisteSepaAmbigue} ambiguë(s), {bilan.pistesSepa.sansPisteSepa} sans piste SEPA.
          Une piste ne confirme pas le paiement.</p>
        : <p>Vérification complémentaire SEPA indisponible.</p>)}
      {bilan.sansLien > 0 && (bilan.pistesCarte
        ? <p>Paiements en ligne : {bilan.pistesCarte.pisteCarte} référence(s) retrouvée(s) au journal,
          {" "}{bilan.pistesCarte.traceSeule} trace(s) de traitement sans écriture correspondante,
          {" "}{bilan.pistesCarte.ambiguite} cas ambigu(s), {bilan.pistesCarte.sansIndiceCarte} sans indice.
          Ce contrôle ne confirme aucun règlement.</p>
        : <p>Vérification complémentaire des paiements en ligne indisponible.</p>)}
      {bilan.sansLien > 0 && bilan.natureSansLien && <p>Parmi ces commandes sans lien : {bilan.natureSansLien.offertes} offerte(s),
        {" "}{bilan.natureSansLien.institutionnelles} avec facturation à part prévue, {bilan.natureSansLien.aVerifier} à vérifier.
        Un montant à zéro ne suffit pas pour classer une commande.</p>}
      <p>Montant déclaré payé sur les commandes sans lien : {euros.format(bilan.montantMarquePayeSansLienCentimes / 100)}.</p>
      <p>{bilan.montantNonExploitable} montant(s) payé(s) non exploitable(s) pour ce mois ; {bilan.sansDate} commande(s) sans date, tous mois confondus.</p>
      <p>Un lien absent ne prouve pas qu’un paiement manque. Les paiements groupés, imports et corrections restent à vérifier.
        Aucune écriture modifiée, aucune inscription ouverte.</p>
    </div>}
  </section>;
}
