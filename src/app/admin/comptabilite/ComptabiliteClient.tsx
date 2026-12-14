"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { collection, getDocs, query, orderBy } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { safeNumber } from "@/lib/utils";
import { Card, Badge } from "@/components/ui";
import { Loader2, Download, FileText, Building2, Receipt, Calculator, Printer, Sparkles, Bot, EyeOff } from "lucide-react";
import { authFetch } from "@/lib/auth-fetch";
import { DiagnosticLiensCaisse } from "./DiagnosticLiensCaisse";
import { DiagnosticClotures } from "./DiagnosticClotures";
import { DiagnosticCouvertureReglements } from "./DiagnosticCouvertureReglements";
import { DiagnosticPointDepart } from "./DiagnosticPointDepart";
import { DiagnosticRepriseCaisseAtelier } from "./DiagnosticRepriseCaisseAtelier";
import { BoutonControleBanque } from "./ControleBanque";
import { BoutonRecapCartes } from "./RecapCartes";
import { PLAN_COMPTABLE } from "@/lib/ventilation-comptable";
import PanneauxDebug from "./PanneauxDebug";
import OngletRemise from "./OngletRemise";
import { useRapprochement } from "./useRapprochement";
import OngletRapprochement from "./OngletRapprochement";
import { CLE_RELEVE_A_RAPPROCHER, deballerReleve } from "./releve-partage";
import { modeLabels } from "./libelles-modes";
import { collecteeEncaissementsParMois } from "@/lib/declaration-tva";
import EncartTvaAPayer from "./EncartTvaAPayer";
import PreparationDeclarationTva from "./PreparationDeclarationTva";
import { bilanTvaMois, type LigneMois } from "@/lib/bilan-justificatifs";
import { trimestreDe } from "@/lib/tva-a-payer";
import {
  calculerSyntheseFactures,
  calculerTotauxJournaliers,
  filtrerFacturesPeriode,
} from "./synthese-compta-utils";
import {
  construireExportComptable,
  type TypeExportComptable,
} from "./exports-csv-utils";

interface Payment {
  id: string;
  familyName: string;
  items: { activityTitle: string; priceHT: number; tva: number; priceTTC: number }[];
  totalTTC: number;
  paymentMode: string;
  paymentRef: string;
  status: string;
  paidAmount: number;
  date: any;
  reconciledByBank?: boolean;
  /** Moyen réellement utilisé sur la page CAWL (paypal, apple_pay…), cf. lib/cawl-moyen-paiement. */
  moyenPaiement?: string;
  moyenPaiementLibelle?: string;
}

// Plan comptable partagé avec l'export CA ventilé (lib/ventilation-comptable).
const accounts = PLAN_COMPTABLE;


export default function ComptabilitePage({ diagnosticReprise = false, diagnosticPointDepart = false }: { diagnosticReprise?: boolean; diagnosticPointDepart?: boolean }) {
  const searchParams = useSearchParams();
  // Les panneaux de maintenance sont montés par PanneauxDebug selon ce
  // paramètre : l'écran comptable n'a plus à connaître lequel s'affiche.
  const debugParam = searchParams?.get("debug") ?? null;


  const [tab, setTab] = useState<"journal" | "tva" | "rapprochement" | "rapprochement_ignores" | "remise" | "fec" | "export">(
    // ?tab=rapprochement : la checklist « Boucler le mois » envoie directement
    // sur le pointage bancaire quand un écart mérite d'être creusé.
    searchParams?.get("tab") === "rapprochement" ? "rapprochement" : "journal",
  );
  const [payments, setPayments] = useState<Payment[]>([]);
  const [remises, setRemises] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // Filtres remise
  // Filtres de la liste "Encaissements à remettre"
  // Édition remise (ajouter/retirer paiements)
  // Pointage manuel remise

  // ── IA ──────────────────────────────────────────────────────────────────────
  const [iaLoading, setIaLoading] = useState(false);
  const [iaAnalysis, setIaAnalysis] = useState<string | null>(null);
  const [iaStats, setIaStats] = useState<any>(null);
  const [iaQuestion, setIaQuestion] = useState("");
  const [iaAnswer, setIaAnswer] = useState<string | null>(null);
  const [iaAnswerLoading, setIaAnswerLoading] = useState(false);
  const [showAssistant, setShowAssistant] = useState(false);
  const [period, setPeriod] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });


  // Sélection manuelle pour bordereau de remise : IDs des encaissements cochés
  // Filtre d'affichage par mode dans la liste à remettre ("" = tous)

  // ─────────────────────────────────────────────────────────────────────────
  //  Diagnostic remises (panel ?debug=diag)
  //  Calcule un rapport read-only à partir des données déjà chargées dans
  //  l'UI (remises, encaissementsCompta, payments). Pas de requête supplémentaire.
  // ─────────────────────────────────────────────────────────────────────────

  const [encaissementsCompta, setEncaissementsCompta] = useState<any[]>([]);
  const [remisesSepa, setRemisesSepa] = useState<any[]>([]);

  // Lectures terminées (paiements, remises, encaissements, remises SEPA) :
  // le rapprochement d'un relevé venu de Dépenses attend les quatre.
  const [lecturesFaites, setLecturesFaites] = useState(0);
  const lectureFaite = () => setLecturesFaites(n => n + 1);
  const fetchData = () => {
    getDocs(query(collection(db, "payments"), orderBy("date", "desc")))
      .then((snap) => setPayments(snap.docs.map((d) => ({ id: d.id, ...d.data() })) as Payment[]))
      .catch(() => {
        getDocs(collection(db, "payments")).then((snap) => setPayments(snap.docs.map((d) => ({ id: d.id, ...d.data() })) as Payment[]));
      })
      .finally(() => { setLoading(false); lectureFaite(); });
    getDocs(collection(db, "remises"))
      .then((snap) => setRemises(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .finally(lectureFaite);
    getDocs(collection(db, "encaissements"))
      .then((snap) => setEncaissementsCompta(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .finally(lectureFaite);
    getDocs(collection(db, "remises-sepa"))
      .then((snap) => setRemisesSepa(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch(() => {})
      .finally(lectureFaite);
  };

  useEffect(() => { fetchData(); }, []);

  // Le rapprochement bancaire — lecture du relevé, rapprochement automatique
  // et report dans la base — vit dans son propre hook (useRapprochement.ts).
  const {
    bankLines, setBankLines,
    handleCSVImport, relancerRapprochement, updateAndSaveBankLines, syncVersementsEspeces, saveBankLinesByMonth,
    importerCsvTexte, periodeChargee,
  } = useRapprochement({ payments, remises, remisesSepa, encaissementsCompta, period, fetchData });

  // Relevé passé depuis Dépenses (?releve=depenses) : le même export
  // bancaire, dont on rapproche ici les recettes (releve-partage.ts). On
  // attend les données et le relevé enregistré du bon mois, puis on le lit
  // une seule fois.
  const [releveVenu, setReleveVenu] = useState<{ etat: "attente" | "fait" | "absent"; message?: string } | null>(
    () => (searchParams?.get("releve") === "depenses" ? { etat: "attente" } : null),
  );
  const releveEnCours = useRef(false);
  useEffect(() => {
    if (releveVenu?.etat !== "attente" || releveEnCours.current || lecturesFaites < 4) return;
    let brut: string | null = null;
    try { brut = localStorage.getItem(CLE_RELEVE_A_RAPPROCHER); } catch { /* stockage bloqué */ }
    const releve = deballerReleve(brut);
    if (!releve) { setReleveVenu({ etat: "absent" }); return; }
    if (period !== releve.mois) { setPeriod(releve.mois); return; }
    if (periodeChargee !== releve.mois) return;
    releveEnCours.current = true;
    try { localStorage.removeItem(CLE_RELEVE_A_RAPPROCHER); } catch { /* rien */ }
    importerCsvTexte(releve.texte)
      .then((n) => setReleveVenu(n === null
        ? { etat: "fait", message: "Import du relevé abandonné." }
        : { etat: "fait", message: `${n} recette${n > 1 ? "s" : ""} du fichier ${releve.nom || "importé dans Dépenses"} lue${n > 1 ? "s" : ""} et rapprochée${n > 1 ? "s" : ""} automatiquement. Vérifiez les lignes restées à traiter.` }))
      .catch((e) => setReleveVenu({ etat: "fait", message: `Lecture du relevé impossible : ${e?.message || e}` }))
      .finally(() => { try { window.history.replaceState(null, "", "/admin/comptabilite?tab=rapprochement"); } catch { /* rien */ } });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [releveVenu, lecturesFaites, period, periodeChargee]);

  const filteredPayments = useMemo(
    () => filtrerFacturesPeriode(payments, period),
    [payments, period],
  );
  const { totalHT, totalTVA, totalTTC, tvaByRate, byMode } = useMemo(
    () => calculerSyntheseFactures(filteredPayments),
    [filteredPayments],
  );
  // Onglet TVA : déclaration trimestrielle. La déductible justifiée de chaque
  // mois du trimestre vient du tableau des opérations (page Dépenses), la
  // collectée des factures déjà chargées ici.
  const [lignesTva, setLignesTva] = useState<Record<string, LigneMois[]> | null>(null);
  // TVA des mois tenus dans Céleris (écritures importées, comptes 445, en centimes).
  // null tant que la liste n'est pas lue : sans elle, juillet-août seraient
  // comptés sur les encaissements en plus de Céleris.
  const [tvaCeleris, setTvaCeleris] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (tab !== "tva") return;
    let actif = true;
    authFetch("/api/admin/comptabilite/celeris")
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (actif) setTvaCeleris(d?.imports ? Object.fromEntries((d.imports as { mois: string; totaux?: { tva?: number } }[]).map(i => [i.mois, (Number(i.totaux?.tva) || 0) / 100])) : {}); })
      .catch(() => { if (actif) setTvaCeleris({}); });
    return () => { actif = false; };
  }, [tab]);
  useEffect(() => {
    if (tab !== "tva" || !/^\d{4}-\d{2}$/.test(period)) return;
    let actif = true;
    setLignesTva(null);
    const mois = trimestreDe(period).mois;
    Promise.all(mois.map(m => authFetch(`/api/admin/depenses/tableau?mois=${m}`).then(r => (r.ok ? r.json() : null)).catch(() => null)))
      .then(ds => { if (actif) setLignesTva(Object.fromEntries(mois.map((m, i) => [m, ds[i]?.lignes || []]))); });
    return () => { actif = false; };
  }, [tab, period]);
  // Collectée : sur les ENCAISSEMENTS du mois (prestations de services, art.
  // 269-2-c du CGI) — même calcul que la déclaration en base encaissements.
  // Mois tenus dans Céleris : la TVA des écritures importées.
  const tvaParMois = useMemo(() => {
    const out: Record<string, { collectee: number; collecteeCeleris?: number; deductibleJustifiee: number; aVerifier: { nb: number; ttc: number } } | null> = {};
    const mois = trimestreDe(period).mois;
    const { collectee } = tvaCeleris
      ? collecteeEncaissementsParMois({ mois, payments: payments as any[], encaissements: encaissementsCompta, moisCeleris: Object.keys(tvaCeleris) })
      : { collectee: {} as Record<string, number> };
    for (const m of mois) {
      if (!lignesTva || !tvaCeleris) { out[m] = null; continue; }
      const bilan = bilanTvaMois(lignesTva[m] || []);
      const celeris = tvaCeleris[m] || 0;
      out[m] = { collectee: (collectee[m] || 0) + celeris, collecteeCeleris: celeris, deductibleJustifiee: bilan.deductibleJustifiee, aVerifier: bilan.aVerifier };
    }
    return out;
  }, [lignesTva, payments, encaissementsCompta, period, tvaCeleris]);
  const dailyTotals = useMemo(
    () => calculerTotauxJournaliers(encaissementsCompta, period),
    [encaissementsCompta, period],
  );

  // CSV import handler — smart matching

  // ── Analyser avec l'IA ───────────────────────────────────────────────────
  const analyserRapprochement = async () => {
    if (bankLines.length === 0) return;
    setIaLoading(true);
    setIaAnalysis(null);
    try {
      const periodEnc = encaissementsCompta.filter(e => {
        const d = e.date?.seconds ? new Date(e.date.seconds * 1000) : null;
        if (!d) return false;
        return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}` === period;
      });
      const res = await authFetch("/api/ia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "rapprochement",
          bankLines: bankLines.map(l => ({ date: l.date, label: l.label, amount: l.amount, matched: l.matched, matchDetail: l.matchDetail })),
          encaissements: periodEnc.map(e => ({
            date: e.date?.seconds ? new Date(e.date.seconds*1000).toLocaleDateString("fr-FR") : "—",
            mode: e.mode, montant: e.montant || 0, familyName: e.familyName || "—",
            activityTitle: e.activityTitle || "",
          })),
          periode: period,
        }),
      });
      const data = await res.json();
      if (data.success) { setIaAnalysis(data.analysis); setIaStats(data.stats); }
      else setIaAnalysis(`Erreur : ${data.error}`);
    } catch (e: any) { setIaAnalysis(`Erreur : ${e.message}`); }
    setIaLoading(false);
  };

  const poserQuestion = async () => {
    if (!iaQuestion.trim()) return;
    setIaAnswerLoading(true);
    setIaAnswer(null);
    try {
      const totalCA = filteredPayments.reduce((s, p) => s + safeNumber(p.totalTTC), 0);
      const totalEnc = filteredPayments.filter(p => p.status === "paid").reduce((s, p) => s + safeNumber(p.paidAmount), 0);
      const modeMap: Record<string, number> = {};
      filteredPayments.filter(p => p.status === "paid").forEach(p => {
        modeMap[modeLabels[p.paymentMode] || p.paymentMode] = (modeMap[modeLabels[p.paymentMode] || p.paymentMode] || 0) + safeNumber(p.paidAmount);
      });
      const topFamilles = Object.entries(
        filteredPayments.filter(p=>p.status==="paid").reduce((acc: any, p) => {
          acc[p.familyName] = (acc[p.familyName] || 0) + safeNumber(p.paidAmount); return acc;
        }, {})
      ).sort((a: any, b: any) => b[1]-a[1]).slice(0,5).map(([name, total]) => ({ name, total: total as number }));
      const res = await authFetch("/api/ia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "assistant",
          question: iaQuestion,
          context: {
            totalCA, totalEncaisse: totalEnc,
            nbPaiements: filteredPayments.length,
            nbImpayés: filteredPayments.filter(p => (p.status === "pending" || p.status === "partial") && p.paymentMode !== "cheque_differe").length,
            topFamilles, periode: period,
            encaissementsParMode: modeMap,
          },
        }),
      });
      const data = await res.json();
      setIaAnswer(data.success ? data.answer : `Erreur : ${data.error}`);
    } catch (e: any) { setIaAnswer(`Erreur : ${e.message}`); }
    setIaAnswerLoading(false);
  };
  const [verifChaine, setVerifChaine] = useState<{ enCours: boolean; rapport: any | null }>({
    enCours: false,
    rapport: null,
  });

  /**
   * Contrôle d'intégrité de la chaîne d'empreintes des encaissements.
   * Lecture seule : rien n'est modifié, c'est l'écran à présenter en cas de
   * contrôle pour montrer que les recettes n'ont pas été retouchées.
   */
  const verifierIntegrite = async () => {
    setVerifChaine({ enCours: true, rapport: null });
    try {
      const res = await authFetch("/api/admin/verifier-chaine");
      const data = await res.json();
      setVerifChaine({ enCours: false, rapport: res.ok ? data : { erreur: data?.error || "Erreur" } });
    } catch (e: any) {
      setVerifChaine({ enCours: false, rapport: { erreur: e?.message || "Erreur réseau" } });
    }
  };

  // Le FEC du mois, construit par le serveur : le même fichier que celui de
  // l'envoi mensuel au cabinet, et le seul moyen d'y mettre les écritures
  // Céleris de juillet-août (le navigateur n'a pas le droit de les lire).
  // Ce que contiendra le FEC du mois, demandé au serveur : le compte des
  // paiements de l'écran ignorait les écritures Céleris (juillet-août 2026)
  // et affichait « 0 paiements » pour un fichier qui n'est pas vide.
  const [apercuFec, setApercuFec] = useState<{ mois: string; source?: string; ventes?: number; reglements?: number; od?: number; achats?: number; banque?: number; erreur?: string } | null>(null);
  useEffect(() => {
    if (tab !== "fec") return;
    let actif = true;
    setApercuFec(null);
    authFetch(`/api/admin/fec?mois=${period}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!actif) return;
        if (!res.ok || !data) { setApercuFec({ mois: period, erreur: data?.error || `erreur ${res.status}` }); return; }
        setApercuFec({ mois: period, source: data.source, ventes: data.ecrituresVentes ?? 0, reglements: data.ecrituresReglements ?? 0, od: data.ecrituresOd ?? 0, achats: data.ecrituresAchats ?? 0, banque: data.ecrituresBanque ?? 0 });
      })
      .catch((e) => { if (actif) setApercuFec({ mois: period, erreur: e?.message || "erreur réseau" }); });
    return () => { actif = false; };
  }, [tab, period]);

  // Les points à regarder dans le FEC, en entier : la fenêtre du navigateur
  // n'en montrait que 8, coupés au milieu (11/2026).
  const [pointsFec, setPointsFec] = useState<{ mois: string; points: string[]; bloquants: string[] } | null>(null);

  const generateFEC = async () => {
    try {
      const res = await authFetch(`/api/admin/fec?mois=${period}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.contenu) { alert(`FEC indisponible : ${data?.error || `erreur ${res.status}`}`); return; }
      const anomalies: string[] = data.anomalies || [];
      // Le fichier reste équilibré ; ce qui mérite un regard est dit avant l'envoi.
      if (anomalies.length > 0) setPointsFec({ mois: period, points: anomalies, bloquants: data.bloquants || [] });
      const blob = new Blob([data.contenu], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = data.fichier;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      alert(`FEC indisponible : ${e?.message || e}`);
    }
  };

  const nbIgnores = bankLines.filter(b => b.matched && b.matchType === "Ignoré").length;

  // Classes Tailwind par couleur — on évite l'interpolation dynamique car Tailwind
  // purge les classes non détectées en compilation. On garde des chaînes complètes.
  type TabColor = "blue" | "purple" | "green" | "indigo" | "slate" | "rose" | "amber";
  const tabClasses: Record<TabColor, { active: string; inactive: string }> = {
    blue:   { active: "bg-blue-500 text-white border-blue-500",       inactive: "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100" },
    purple: { active: "bg-purple-500 text-white border-purple-500",   inactive: "bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100" },
    green:  { active: "bg-green-600 text-white border-green-600",     inactive: "bg-green-50 text-green-700 border-green-200 hover:bg-green-100" },
    indigo: { active: "bg-indigo-500 text-white border-indigo-500",   inactive: "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100" },
    slate:  { active: "bg-slate-500 text-white border-slate-500",     inactive: "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100" },
    rose:   { active: "bg-rose-600 text-white border-rose-600",       inactive: "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100" },
    amber:  { active: "bg-amber-500 text-white border-amber-500",     inactive: "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100" },
  };

  const tabs: Array<{ id: typeof tab; label: string; icon: any; color: TabColor }> = [
    { id: "journal" as const,                label: "Journal des ventes", icon: Receipt,    color: "blue"   },
    { id: "tva" as const,                    label: "TVA",                icon: Calculator, color: "purple" },
    { id: "remise" as const,                 label: "Bordereaux remise",  icon: Printer,    color: "green"  },
    { id: "rapprochement" as const,          label: "Rapprochement",      icon: Building2,  color: "indigo" },
    { id: "rapprochement_ignores" as const,  label: nbIgnores > 0 ? `Ignorées (${nbIgnores})` : "Ignorées", icon: EyeOff, color: "slate" },
    { id: "fec" as const,                    label: "Export FEC",         icon: FileText,   color: "rose"   },
    { id: "export" as const,                 label: "Export CSV",         icon: Download,   color: "amber"  },
  ];

  return (
    <div>
      <div className="flex justify-between items-center mb-6 flex-wrap gap-3">
        <h1 className="font-display text-2xl font-bold text-blue-800">Comptabilité</h1>
        <div className="flex gap-2 items-center flex-wrap">
          <Link href="/admin/comptabilite/diag-especes"
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-100 px-3 py-2 rounded-lg no-underline">
            🔍 Diagnostic
          </Link>
          <Link href="/admin/comptabilite/masse-salariale"
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 px-3 py-2 rounded-lg no-underline">
            👥 Masse salariale
          </Link>
          <Link href="/admin/comptabilite/tresorerie"
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 px-3 py-2 rounded-lg no-underline">
            🏦 Trésorerie
          </Link>
          <Link href="/admin/comptabilite/cloture-mois"
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 hover:bg-teal-100 px-3 py-2 rounded-lg no-underline">
            ✅ Boucler le mois et envoyer à la comptable
          </Link>
          <Link href="/admin/comptabilite/resultat"
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 px-3 py-2 rounded-lg no-underline">
            📈 Résultat
          </Link>
          <Link href="/admin/comptabilite/depenses"
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-orange-700 bg-orange-50 border border-orange-200 hover:bg-orange-100 px-3 py-2 rounded-lg no-underline">
            🧾 Dépenses et justificatifs
          </Link>
          <Link href="/admin/comptabilite/livre-caisse"
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-green-700 bg-green-50 border border-green-200 hover:bg-green-100 px-3 py-2 rounded-lg no-underline">
            💵 Livre de caisse
          </Link>
          <Link href="/admin/comptabilite/cloture-journaliere"
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 px-3 py-2 rounded-lg no-underline">
            🔒 Clôture Z
          </Link>
          <Link href="/admin/comptabilite/fond-caisse"
            className="flex items-center gap-1.5 font-body text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-100 px-3 py-2 rounded-lg no-underline">
            💰 Fond de caisse
          </Link>
          <button
            onClick={async () => {
              try {
                // 1. FEC
                generateFEC();
                // 2. PDF synthèse (ouvre dans nouvel onglet)
                const periodEnc = encaissementsCompta.filter(e => {
                  const d = e.date?.seconds ? new Date(e.date.seconds * 1000) : null;
                  if (!d) return false;
                  const pm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
                  return pm === period;
                });
                const res = await authFetch("/api/compta-export-pdf", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    period,
                    payments: filteredPayments,
                    encaissements: periodEnc,
                  }),
                });
                if (!res.ok) {
                  alert("Erreur génération PDF : " + await res.text());
                  return;
                }
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                window.open(url, "_blank");
                // Ne pas révoquer immédiatement pour que l'onglet puisse charger
                setTimeout(() => URL.revokeObjectURL(url), 5000);
              } catch (e: any) {
                console.error("[export compta] échec:", e);
                alert("Erreur lors de l'export : " + e.message);
              }
            }}
            disabled={filteredPayments.length === 0}
            className="flex items-center gap-2 text-white font-body text-sm font-semibold px-4 py-2 rounded-full border-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-all hover:-translate-y-px active:scale-[0.96]"
            style={{
              background: "linear-gradient(135deg, #2050A0 0%, #122A5A 100%)",
              boxShadow: "0 4px 12px rgba(32, 80, 160, 0.28)",
            }}
            title="Télécharge le FEC (.txt) et ouvre le PDF de synthèse">
            <Download size={16} />
            Export complet du mois
          </button>
          <label className="font-body text-xs text-slate-500">Période :</label>
          <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)}
            className="px-3 py-2 rounded-lg border border-blue-500/8 font-body text-sm bg-cream focus:border-blue-500 focus:outline-none" />
        </div>
      </div>

      {/* KPIs */}
      {(() => {
        const periodEncaissements = encaissementsCompta.filter(e => {
          const d = e.date?.seconds ? new Date(e.date.seconds * 1000) : null;
          if (!d) return false;
          const pm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
          return pm === period;
        });
        const totalEncaisse = periodEncaissements.reduce((s, e) => s + (e.montant || 0), 0);
        const totalAvoirsEmis = periodEncaissements.filter(e => e.isAvoir).reduce((s, e) => s + Math.abs(e.montant || 0), 0);
        return (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 mb-6">
            {[
              { label: "CA HT", value: `${totalHT.toFixed(0)}€`, color: "text-blue-500" },
              { label: "TVA collectée", value: `${totalTVA.toFixed(0)}€`, color: "text-orange-500" },
              { label: "CA TTC (facturé)", value: `${totalTTC.toFixed(0)}€`, color: "text-blue-800" },
              { label: "Total encaissé", value: `${totalEncaisse.toFixed(0)}€`, color: "text-green-600" },
              { label: "Avoirs émis", value: totalAvoirsEmis > 0 ? `-${totalAvoirsEmis.toFixed(0)}€` : "0€", color: totalAvoirsEmis > 0 ? "text-red-500" : "text-slate-400" },
              { label: "Paiements", value: filteredPayments.length.toString(), color: "text-slate-600" },
            ].map((k, i) => (
              <Card key={i} padding="sm">
                <div className={`font-body text-xl font-bold ${k.color}`}>{k.value}</div>
                <div className="font-body text-[10px] text-slate-500 uppercase">{k.label}</div>
              </Card>
            ))}
          </div>
        );
      })()}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-6">
        {tabs.map(({ id, label, icon: Icon, color }) => {
          const isActive = tab === id;
          const cls = tabClasses[color];
          return (
            <button key={id} onClick={() => setTab(id)}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-lg border font-body text-sm font-medium cursor-pointer transition-all
                ${isActive ? cls.active : cls.inactive}`}>
              <Icon size={16} /> {label}
            </button>
          );
        })}
      </div>

      {loading && <div className="text-center py-16"><Loader2 className="w-8 h-8 animate-spin text-blue-500 mx-auto" /></div>}

      {/* ─── Journal des ventes ─── */}
      {!loading && tab === "journal" && (
        <Card className="!p-0 overflow-hidden">
          <div className="overflow-x-auto">
          <div className="min-w-[700px]">
          <div className="px-5 py-3 bg-sand border-b border-blue-500/8 flex font-body text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            <span className="w-20">Date</span>
            <span className="flex-1">Client</span>
            <span className="w-40">Prestation</span>
            <span className="w-20 text-center">Mode</span>
            <span className="w-16 text-right">HT</span>
            <span className="w-16 text-right">TVA</span>
            <span className="w-16 text-right">TTC</span>
          </div>
          {filteredPayments.length === 0 ? (
            <div className="p-8 text-center font-body text-sm text-slate-500">Aucun paiement sur cette période.</div>
          ) : (
            <>
              {filteredPayments.map((p) => {
                const d = p.date?.seconds ? new Date(p.date.seconds * 1000) : new Date();
                const ht = (p.items || []).reduce((s, i) => s + (i.priceHT || 0), 0);
                const tva = (p.totalTTC || 0) - ht;
                return (
                  <div key={p.id} className="px-5 py-3 border-b border-blue-500/8 last:border-b-0 flex items-center hover:bg-blue-50/30">
                    <span className="w-20 font-body text-xs text-slate-500">{d.toLocaleDateString("fr-FR")}</span>
                    <span className="flex-1 font-body text-sm font-semibold text-blue-800">{p.familyName}</span>
                    <span className="w-40 font-body text-xs text-slate-600 truncate">{(p.items || []).map((i) => i.activityTitle).join(", ")}</span>
                    <span className="w-20 text-center"><Badge color="blue">{p.moyenPaiement && p.moyenPaiement !== "carte" ? `${p.moyenPaiementLibelle || p.moyenPaiement} (CAWL)` : modeLabels[p.paymentMode] || p.paymentMode}</Badge></span>
                    <span className="w-16 text-right font-body text-xs text-slate-600">{ht.toFixed(2)}€</span>
                    <span className="w-16 text-right font-body text-xs text-orange-500">{tva.toFixed(2)}€</span>
                    <span className="w-16 text-right font-body text-sm font-semibold text-blue-500">{(p.totalTTC || 0).toFixed(2)}€</span>
                  </div>
                );
              })}

              {/* ── Avoirs (encaissements négatifs) ── */}
              {(() => {
                const avoirEncaissements = encaissementsCompta.filter(e => {
                  if (!e.isAvoir) return false;
                  const d = e.date?.seconds ? new Date(e.date.seconds * 1000) : null;
                  if (!d) return false;
                  const pm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
                  return pm === period;
                });
                if (avoirEncaissements.length === 0) return null;
                const totalAvoirs = avoirEncaissements.reduce((s, e) => s + Math.abs(e.montant || 0), 0);
                return (
                  <>
                    <div className="px-5 py-2 bg-red-50/50 border-b border-red-200/50 flex font-body text-[10px] font-semibold text-red-500 uppercase tracking-wider">
                      <span>Avoirs émis sur la période</span>
                    </div>
                    {avoirEncaissements.map((e: any) => {
                      const d = e.date?.seconds ? new Date(e.date.seconds * 1000) : new Date();
                      return (
                        <div key={e.id} className="px-5 py-3 border-b border-red-100/50 last:border-b-0 flex items-center hover:bg-red-50/20 bg-red-50/10">
                          <span className="w-20 font-body text-xs text-slate-500">{d.toLocaleDateString("fr-FR")}</span>
                          <span className="flex-1 font-body text-sm font-semibold text-red-700">{e.familyName}</span>
                          <span className="w-40 font-body text-xs text-red-500 truncate">{e.activityTitle || e.modeLabel || "Avoir"}</span>
                          <span className="w-20 text-center"><Badge color="red">{e.avoirRef || "Avoir"}</Badge></span>
                          <span className="w-16 text-right font-body text-xs text-red-400">—</span>
                          <span className="w-16 text-right font-body text-xs text-red-400">—</span>
                          <span className="w-16 text-right font-body text-sm font-semibold text-red-600">-{Math.abs(e.montant || 0).toFixed(2)}€</span>
                        </div>
                      );
                    })}
                    <div className="px-5 py-2 bg-red-50/30 flex font-body text-xs font-semibold text-red-600">
                      <span className="flex-1">Total avoirs</span>
                      <span className="w-40"></span><span className="w-20"></span>
                      <span className="w-16"></span><span className="w-16"></span>
                      <span className="w-16 text-right">-{totalAvoirs.toFixed(2)}€</span>
                    </div>
                  </>
                );
              })()}

              <div className="px-5 py-3 bg-sand flex font-body text-sm font-bold">
                <span className="flex-1">TOTAL</span>
                <span className="w-40"></span><span className="w-20"></span>
                <span className="w-16 text-right text-blue-800">{totalHT.toFixed(2)}€</span>
                <span className="w-16 text-right text-orange-500">{totalTVA.toFixed(2)}€</span>
                <span className="w-16 text-right text-blue-500">{totalTTC.toFixed(2)}€</span>
              </div>
            </>
          )}
          </div>
          </div>
        </Card>
      )}

      {/* ─── TVA ─── */}
      {!loading && tab === "tva" && (
        <div className="flex flex-col gap-5">
          <EncartTvaAPayer moisReference={period} parMois={tvaParMois} chargement={!lignesTva || !tvaCeleris} />
          <PreparationDeclarationTva moisReference={period} />
          <Card className="!p-0 overflow-hidden">
            <div className="px-5 py-3 bg-sand border-b border-blue-500/8 flex font-body text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              <span className="flex-1">Taux TVA</span>
              <span className="w-24 text-right">Base HT</span>
              <span className="w-24 text-right">TVA</span>
              <span className="w-24 text-right">TTC</span>
            </div>
            {tvaByRate.map(([rate, data]) => (
              <div key={rate} className="px-5 py-3 border-b border-blue-500/8 flex items-center">
                <span className="flex-1 font-body text-sm font-semibold text-blue-800">{rate}%</span>
                <span className="w-24 text-right font-body text-sm text-slate-600">{data.ht.toFixed(2)}€</span>
                <span className="w-24 text-right font-body text-sm font-semibold text-orange-500">{data.tva.toFixed(2)}€</span>
                <span className="w-24 text-right font-body text-sm font-semibold text-blue-500">{data.ttc.toFixed(2)}€</span>
              </div>
            ))}
            <div className="px-5 py-3 bg-sand flex font-body text-sm font-bold">
              <span className="flex-1">TOTAL</span>
              <span className="w-24 text-right">{totalHT.toFixed(2)}€</span>
              <span className="w-24 text-right text-orange-500">{totalTVA.toFixed(2)}€</span>
              <span className="w-24 text-right text-blue-500">{totalTTC.toFixed(2)}€</span>
            </div>
          </Card>

          <Card padding="md">
            <h3 className="font-body text-base font-semibold text-blue-800 mb-4">Répartition par mode de paiement</h3>
            <div className="flex flex-col gap-2">
              {byMode.map(([mode, amount]) => (
                <div key={mode} className="flex items-center justify-between py-2 border-b border-blue-500/8 last:border-b-0">
                  <span className="font-body text-sm text-slate-600">{modeLabels[mode] || mode}</span>
                  <span className="font-body text-sm font-semibold text-blue-500">{amount.toFixed(2)}€</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* ─── Bordereaux de remise ─── */}
      {/* Monté en permanence : ses états (sélection, filtres, pointage) vivaient
          dans l'écran avant l'extraction et survivaient à un aller-retour
          d'onglet. Le démonter les remettait à zéro. */}
      <div hidden={loading || tab !== "remise"}>
        <OngletRemise payments={payments} remises={remises}
          encaissementsCompta={encaissementsCompta} fetchData={fetchData} />
      </div>

      {/* ─── Rapprochement bancaire ─── */}
      {/* ─── Rapprochement bancaire, pointage manuel et lignes ignorées ─── */}
      {releveVenu && tab === "rapprochement" && (
        <div className={`mb-4 rounded-lg border p-3 font-body text-sm ${releveVenu.etat === "absent" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-green-200 bg-green-50 text-green-900"}`}>
          {releveVenu.etat === "attente" && <><Loader2 className="inline w-4 h-4 animate-spin mr-2" />Lecture des recettes du relevé importé dans Dépenses…</>}
          {releveVenu.etat === "absent" && "Le relevé venu de Dépenses est introuvable ou date de plus d'une heure : relancez « Rapprocher les recettes » depuis Dépenses, ou importez le fichier ci-dessous."}
          {releveVenu.etat === "fait" && <>{releveVenu.message} <button type="button" onClick={() => setReleveVenu(null)} className="ml-2 underline bg-transparent border-none cursor-pointer">Fermer</button></>}
        </div>
      )}
      <OngletRapprochement
        tab={tab} loading={loading} bankLines={bankLines}
        payments={payments} remises={remises} remisesSepa={remisesSepa} encaissementsCompta={encaissementsCompta}
        filteredPayments={filteredPayments}
        handleCSVImport={handleCSVImport} relancerRapprochement={relancerRapprochement}
        updateAndSaveBankLines={updateAndSaveBankLines}
        setBankLines={setBankLines} saveBankLinesByMonth={saveBankLinesByMonth}
        syncVersementsEspeces={syncVersementsEspeces} fetchData={fetchData}
        analyserRapprochement={analyserRapprochement}
        iaLoading={iaLoading} iaAnalysis={iaAnalysis} iaStats={iaStats} />
      {!loading && tab === "fec" && (
        <div className="flex flex-col gap-5">
          <Card padding="md">
            <h3 className="font-body text-base font-semibold text-blue-800 mb-3">Exporter le FEC</h3>
            <p className="font-body text-sm text-slate-600 mb-4">
              Génère le Fichier des Écritures Comptables au format réglementaire (Art. L47 A-I du LPF).
              Ce fichier contient toutes les écritures de la période sélectionnée, prêt à envoyer à votre comptable.
            </p>
            <div className="flex gap-4 mb-4">
              <div>
                <div className="font-body text-xs font-semibold text-slate-500">Période</div>
                <div className="font-body text-sm font-semibold text-blue-800">{new Date(period + "-01").toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</div>
              </div>
              <div>
                <div className="font-body text-xs font-semibold text-slate-500">Écritures</div>
                <div className="font-body text-sm font-semibold text-blue-800">
                  {!apercuFec || apercuFec.mois !== period ? "calcul…"
                    : apercuFec.erreur ? `indisponible (${apercuFec.erreur})`
                    : apercuFec.source === "celeris" ? `${apercuFec.ventes} écritures reprises de Céleris + ${apercuFec.achats || 0} achats (HA) + ${apercuFec.banque || 0} mouvements de banque (BQ)`
                    : (apercuFec.ventes || 0) + (apercuFec.reglements || 0) + (apercuFec.od || 0) + (apercuFec.achats || 0) + (apercuFec.banque || 0) === 0 ? "aucune écriture ce mois-ci"
                    : `${apercuFec.ventes} factures (VE) + ${apercuFec.reglements} règlements (RG) + ${apercuFec.od || 0} opérations diverses (OD) + ${apercuFec.achats || 0} achats (HA) + ${apercuFec.banque || 0} mouvements de banque (BQ)`}
                </div>
              </div>
              <div>
                <div className="font-body text-xs font-semibold text-slate-500">Format</div>
                <div className="font-body text-sm font-semibold text-blue-800">TXT (TAB)</div>
              </div>
            </div>
            {/* Toujours actif : un mois sans facture dans l'application (juillet-
                août 2026, tenus dans Céleris) a quand même son FEC. */}
            <button onClick={generateFEC}
              className="flex items-center gap-2 px-6 py-3 rounded-xl font-body text-sm font-semibold border-none cursor-pointer transition-all bg-blue-500 text-white hover:bg-blue-400">
              <Download size={16} /> Télécharger le FEC — {period}
            </button>
            {/* Le relevé face à la banque du FEC (demande de la comptable, 11/2026). */}
            <BoutonControleBanque period={period} />
            {/* Récapitulatif des frais de carte du Crédit Agricole face à la caisse (01/12/2026). */}
            <BoutonRecapCartes period={period} />
          </Card>

          <Card padding="md">
            <div className="font-body text-sm font-semibold text-blue-800 mb-1">
              Contrôle d'intégrité des recettes
            </div>
            <div className="font-body text-xs text-slate-500 leading-relaxed mb-3">
              Chaque encaissement porte une empreinte qui inclut celle du précédent.
              Ce contrôle les recalcule toutes et signale la moindre écriture modifiée
              ou manquante. Rien n'est modifié : c'est une lecture.
            </div>
            <button onClick={verifierIntegrite} disabled={verifChaine.enCours}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-body text-sm font-semibold border-none cursor-pointer transition-all
                ${verifChaine.enCours ? "bg-gray-200 text-slate-500" : "bg-blue-500 text-white hover:bg-blue-400"}`}>
              {verifChaine.enCours ? "Vérification en cours…" : "Vérifier l'intégrité"}
            </button>
            {verifChaine.rapport && (
              <div className="mt-3 font-body text-xs leading-relaxed">
                {verifChaine.rapport.erreur ? (
                  <div className="text-red-600">{verifChaine.rapport.erreur}</div>
                ) : (
                  <>
                    <div className={verifChaine.rapport.conforme ? "text-green-700 font-semibold" : "text-red-600 font-semibold"}>
                      {verifChaine.rapport.conforme ? "✅ " : "⚠️ "}{verifChaine.rapport.resume}
                    </div>
                    {[
                      { titre: "Écritures modifiées après enregistrement", liste: verifChaine.rapport.empreintesInvalides },
                      { titre: "Maillons rompus", liste: verifChaine.rapport.chainonsRompus },
                      { titre: "Écritures sans empreinte", liste: verifChaine.rapport.sansEmpreinte },
                    ].filter((b) => (b.liste || []).length > 0).map((b) => (
                      <div key={b.titre} className="mt-2">
                        <div className="font-semibold text-slate-600">{b.titre} ({b.liste.length})</div>
                        <ul className="mt-1 pl-4 text-slate-500">
                          {b.liste.slice(0, 10).map((a: any) => (
                            <li key={a.id}>
                              {(a.dateIso || "").slice(0, 10)} — {a.familyName || "—"} — {Number(a.montant).toFixed(2)}€
                            </li>
                          ))}
                          {b.liste.length > 10 && <li>… et {b.liste.length - 10} autre(s).</li>}
                        </ul>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}
            <DiagnosticLiensCaisse />
            <DiagnosticClotures />
            {diagnosticReprise && <><DiagnosticRepriseCaisseAtelier /><DiagnosticCouvertureReglements /></>}
            {diagnosticPointDepart && <DiagnosticPointDepart />}
          </Card>

          <Card padding="md" className="bg-blue-50 border-blue-500/8">
            <div className="font-body text-xs text-blue-800 leading-relaxed">
              <strong>Colonnes du FEC :</strong> JournalCode, JournalLib, EcritureNum, EcritureDate, CompteNum,
              CompteLib, CompAuxNum, CompAuxLib, PieceRef, PieceDate, EcritureLib, Debit, Credit,
              EcritureLet, DateLet, ValidDate, Montantdevise, Idevise.
              <br /><br />
              <strong>Plan comptable utilisé :</strong> {accounts.length} comptes importés de Celeris.
              TVA principale à 5.50% pour l&apos;enseignement équestre.
            </div>
          </Card>
        </div>
      )}

      {/* ─── Export CSV paramétrable ─── */}
      {!loading && tab === "export" && (
        <div className="flex flex-col gap-5">
          <Card padding="md">
            <h3 className="font-body text-base font-semibold text-blue-800 mb-3">Export CSV paramétrable</h3>
            <p className="font-body text-sm text-slate-600 mb-4">
              Exportez vos données comptables au format CSV, compatible avec tous les logiciels comptables
              (Celeris, Sage, Ciel, EBP, QuickBooks, etc.).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
              {[
                { id: "ventes", label: "Journal des ventes", desc: "Toutes les ventes avec détail HT/TVA/TTC par article" },
                { id: "reglements", label: "Journal des règlements", desc: "Tous les encaissements par mode de paiement" },
                { id: "clients", label: "Balance clients", desc: "Solde de chaque client (facturé vs payé)" },
              ].map(exp => (
                <Card key={exp.id} padding="sm" className="flex flex-col">
                  <div className="font-body text-sm font-semibold text-blue-800 mb-1">{exp.label}</div>
                  <div className="font-body text-xs text-slate-500 mb-3 flex-1">{exp.desc}</div>
                  <button onClick={() => {
                    const csv = construireExportComptable(
                      exp.id as TypeExportComptable,
                      filteredPayments,
                      payments,
                    );
                    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url; a.download = exp.id + "_" + period + ".csv"; a.click();
                    URL.revokeObjectURL(url);
                  }}
                    className="flex items-center justify-center gap-2 py-2 rounded-lg font-body text-xs font-semibold text-blue-500 bg-blue-50 border-none cursor-pointer hover:bg-blue-100">
                    <Download size={14} /> Télécharger
                  </button>
                </Card>
              ))}
            </div>
            <Card padding="sm" className="bg-blue-50 border-blue-500/8">
              <div className="font-body text-xs text-blue-800">
                Format CSV avec séparateur point-virgule (;), encodage UTF-8 avec BOM.
                Compatible Excel, Libre Office, et import direct dans les logiciels comptables.
              </div>
            </Card>
          </Card>
        </div>
      )}

      {/* ── Assistant IA flottant ─────────────────────────────────────────── */}
      <div className="fixed bottom-6 right-6 z-[100] flex flex-col items-end gap-3">
        {/* Panel assistant */}
        {showAssistant && (
          <div className="bg-white rounded-2xl shadow-2xl border border-purple-100 w-96 flex flex-col overflow-hidden"
            style={{ maxHeight: "70vh" }}>
            <div className="flex items-center justify-between px-4 py-3 text-white"
              style={{ background: "linear-gradient(135deg,#7c3aed,#2050A0)" }}>
              <div className="flex items-center gap-2">
                <Sparkles size={16} />
                <span className="font-body text-sm font-semibold">Assistant comptable IA</span>
              </div>
              <button onClick={() => setShowAssistant(false)}
                className="text-white/70 hover:text-white bg-transparent border-none cursor-pointer text-lg leading-none">✕</button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3" style={{ minHeight: 200 }}>
              {/* Suggestions */}
              {!iaAnswer && (
                <div className="flex flex-col gap-2">
                  <p className="font-body text-xs text-slate-500 mb-1">Questions fréquentes :</p>
                  {[
                    "Quel est mon taux d'impayés ce mois ?",
                    "Quelles familles doivent le plus ?",
                    "Quel mode de paiement est le plus utilisé ?",
                    "Compare encaissé vs facturé",
                  ].map(q => (
                    <button key={q} onClick={() => { setIaQuestion(q); }}
                      className="text-left font-body text-xs text-blue-600 bg-blue-50 px-3 py-2 rounded-lg border-none cursor-pointer hover:bg-blue-100">
                      {q}
                    </button>
                  ))}
                </div>
              )}

              {/* Réponse IA */}
              {iaAnswerLoading && (
                <div className="flex items-center gap-2 text-purple-600 font-body text-sm">
                  <Loader2 size={14} className="animate-spin" /> Analyse en cours...
                </div>
              )}
              {iaAnswer && (
                <div className="bg-purple-50 rounded-xl p-3 font-body text-sm text-blue-800 whitespace-pre-wrap leading-relaxed">
                  {iaAnswer}
                </div>
              )}
              {iaAnswer && (
                <button onClick={() => { setIaAnswer(null); setIaQuestion(""); }}
                  className="font-body text-xs text-slate-500 bg-transparent border-none cursor-pointer hover:text-blue-500 text-left">
                  ← Nouvelle question
                </button>
              )}
            </div>

            {/* Input question */}
            <div className="border-t border-gray-100 p-3 flex gap-2">
              <input value={iaQuestion} onChange={e => setIaQuestion(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); poserQuestion(); } }}
                placeholder="Posez votre question..."
                className="flex-1 font-body text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-200" />
              <button onClick={poserQuestion} disabled={!iaQuestion.trim() || iaAnswerLoading}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-white border-none cursor-pointer disabled:opacity-40"
                style={{ background: "linear-gradient(135deg,#7c3aed,#2050A0)" }}>
                <Bot size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Bouton flottant */}
        <button onClick={() => setShowAssistant(!showAssistant)}
          className="w-14 h-14 rounded-full flex items-center justify-center text-white shadow-lg border-none cursor-pointer hover:scale-105 transition-transform"
          style={{ background: "linear-gradient(135deg,#7c3aed,#2050A0)" }}
          title="Assistant comptable IA">
          {showAssistant ? <span className="text-xl">✕</span> : <Sparkles size={22} />}
        </button>
      </div>

      {/* Panneaux de maintenance (?debug=…) — voir PanneauxDebug.tsx */}
      <PanneauxDebug debug={debugParam} period={period} remises={remises}
        encaissementsCompta={encaissementsCompta} loading={loading} />
      {pointsFec && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setPointsFec(null)}>
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 border-b border-gray-100">
              <div className="font-display text-lg font-bold text-blue-800">{pointsFec.points.length} point{pointsFec.points.length > 1 ? "s" : ""} à regarder dans le FEC de {pointsFec.mois}</div>
              {pointsFec.bloquants.length > 0 ? (
                <div className="font-body text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mt-2">
                  <strong>Ce fichier ne doit pas être transmis tel quel.</strong> {pointsFec.bloquants.join(" ")} L'envoi au cabinet est bloqué tant que ce n'est pas réglé.
                </div>
              ) : (
                <div className="font-body text-xs text-slate-500 mt-1">Le fichier est équilibré et téléchargé. La même liste, complète, part avec l'envoi mensuel à la comptable.</div>
              )}
            </div>
            <ol className="p-5 overflow-y-auto flex flex-col gap-2 list-decimal pl-10">
              {pointsFec.points.map((p, i) => <li key={i} className="font-body text-sm text-slate-700 leading-snug">{p}</li>)}
            </ol>
            <div className="p-4 border-t border-gray-100 flex justify-end gap-2">
              <button type="button" onClick={() => { navigator.clipboard?.writeText(pointsFec.points.map((p, i) => `${i + 1}. ${p}`).join("\n")).catch(() => {}); }}
                className="font-body text-sm text-blue-700 bg-blue-50 px-4 py-2 rounded-lg border-none cursor-pointer hover:bg-blue-100">Copier la liste</button>
              <button type="button" onClick={() => setPointsFec(null)}
                className="font-body text-sm font-semibold text-white bg-blue-800 px-4 py-2 rounded-lg border-none cursor-pointer">Fermer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
