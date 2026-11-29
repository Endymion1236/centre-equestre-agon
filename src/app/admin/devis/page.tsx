"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import { lirePrefillDevis, noteDevisDepuisMail } from "@/lib/devis-depuis-mail";
import { collection, getDocs, addDoc, updateDoc, deleteDoc, doc, getDoc, serverTimestamp, query, orderBy } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Card, Badge } from "@/components/ui";
import { useAgentContext } from "@/hooks/useAgentContext";
import { Plus, Trash2, Send, Check, Loader2, X, Copy, FileText, ChevronDown, ChevronUp, Pencil } from "lucide-react";
import type { Family } from "@/types";
import { authFetch } from "@/lib/auth-fetch";
import { calculerForfaitAnnuel, type ForfaitTarifs, type FamilyDiscountRule } from "@/lib/forfait-pricing";
import { coordonneesFacturation, nomsServices, serviceParNom } from "@/lib/services-etablissement";
import { estClientEtablissement, nouveauJetonDevis } from "@/lib/devis-reponse";
import { avertissementModification, etatApresModification, peutModifierDevis } from "./devis-modification";
import { paramsPdfDevis } from "./devis-pdf";
import { facturePdfEnBase64 } from "@/lib/download-invoice";
import RelanceDevis from "./RelanceDevis";
import { peutRelancer } from "@/lib/devis-relance";
import {
  emailLayout, emailPanneau, emailTitre, emailParagraphe as P,
  emailSignature, emailCouleurs as CE, emailButton,
} from "@/lib/email-templates";

const POLICE_DEVIS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

interface DevisItem {
  label: string;
  description?: string;
  qty: number;
  priceTTC: number;       // prix unitaire TTC (plein)
  tva: number;
  remisePct?: number;     // remise en % appliquée à la ligne
}

/** Total TTC d'une ligne, remise comprise. */
const lineTTC = (i: { qty?: number; priceTTC?: number; remisePct?: number }) =>
  Math.round((i.qty || 1) * (i.priceTTC || 0) * (1 - (i.remisePct || 0) / 100) * 100) / 100;

// Tarifs par défaut (fallback si settings absent). Source réelle : Firestore
// settings/inscription + settings/degressivite (mêmes valeurs que l'inscription).
const TARIFS_DEFAUT: ForfaitTarifs = {
  forfait1x: 650, forfait2x: 1100, forfait3x: 1400,
  adhesion1: 60, adhesion2: 40, adhesion3: 20, adhesion4plus: 0,
  licenceMoins18: 25, licencePlus18: 36,
};

interface Devis {
  id?: string;
  numero: string;
  familyId: string;
  familyName: string;
  /** Site facturé quand le client est une structure à plusieurs services. */
  serviceFacture?: string;
  /** Jeton du lien de réponse par email, pour les clients sans espace client. */
  token?: string;
  familyEmail: string;
  items: DevisItem[];
  totalTTC: number;
  status: "draft" | "sent" | "accepted" | "refused" | "converted";
  /** Modifié après envoi ou réponse : à renvoyer (devis-modification). */
  modifieApresEnvoi?: boolean;
  note?: string;
  createdAt?: any;
  sentAt?: any;
  validUntil?: string;
  /** Relances envoyées (RelanceDevis). */
  relances?: { le?: string; objet?: string }[];
}

/**
 * Un devis qui contient un forfait annuel ne se convertit PAS en commande.
 *
 * La conversion ne crée qu'un paiement : pas d'inscription aux créneaux, pas
 * de document forfait, pas de contrôle de capacité. Et le parcours
 * d'inscription annuelle (Planning → mode annuel) facture lui-même — convertir
 * puis inscrire doublerait la facturation. Le devis accepté sert de trace ;
 * l'inscription au Planning fait le reste.
 */
const contientForfait = (d: Devis) => d.items.some(i => /forfait/i.test(i.label));

const statusColors: Record<string, "gray"|"blue"|"green"|"red"|"orange"> = {
  draft: "gray", sent: "blue", accepted: "green", refused: "red", converted: "orange",
};
const statusLabels: Record<string, string> = {
  draft: "Brouillon", sent: "Envoyé", accepted: "Accepté", refused: "Refusé", converted: "Converti",
};

const inp = "w-full px-3 py-2 rounded-lg border border-blue-500/8 font-body text-sm bg-cream focus:border-blue-500 focus:outline-none";

export default function DevisPage() {
  const [devisList, setDevisList] = useState<Devis[]>([]);
  const [families, setFamilies] = useState<(Family & { firestoreId: string })[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  /** Devis en cours de modification (null = nouveau devis). */
  const [enEdition, setEnEdition] = useState<Devis | null>(null);
  const [saving, setSaving] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [relanceDe, setRelanceDe] = useState<Devis | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>("all");

  // Form state
  const [selFamily, setSelFamily] = useState("");
  const [selChild, setSelChild] = useState("");
  /** Service facturé — une collectivité règle pour plusieurs sites. */
  const [serviceFacture, setServiceFacture] = useState("");
  const [familySearch, setFamilySearch] = useState("");
  const [items, setItems] = useState<DevisItem[]>([{ label: "", qty: 1, priceTTC: 0, tva: 5.5 }]);

  // Tarifs + règles de dégressivité (mêmes valeurs que l'inscription annuelle)
  const [tarifs, setTarifs] = useState<ForfaitTarifs>(TARIFS_DEFAUT);
  const [familyRules, setFamilyRules] = useState<FamilyDiscountRule[]>([]);

  // Panneau "Inscription annuelle" (génère des lignes avec dégressivité)
  const [showInscr, setShowInscr] = useState(false);
  const [pFreq, setPFreq] = useState<1 | 2 | 3>(1);
  const [pRang, setPRang] = useState(1);
  const [pDeja, setPDeja] = useState(0);          // fréquence déjà inscrite (différentiel cours)
  const [pAdhesion, setPAdhesion] = useState(true);
  const [pLicence, setPLicence] = useState(true);
  const [pMoins18, setPMoins18] = useState(true);
  const [note, setNote] = useState("");
  const [validUntil, setValidUntil] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 30);
    return d.toISOString().split("T")[0];
  });
  const [showQuick, setShowQuick] = useState(false);

  const { setAgentContext } = useAgentContext("devis");

  const fetchData = async () => {
    const [devSnap, famSnap] = await Promise.all([
      getDocs(query(collection(db, "devis"), orderBy("createdAt", "desc"))),
      getDocs(collection(db, "families")),
    ]);
    const devData = devSnap.docs.map(d => ({ id: d.id, ...d.data() })) as Devis[];
    setDevisList(devData);
    setFamilies(famSnap.docs.map(d => ({ firestoreId: d.id, ...d.data() })) as any);
    setLoading(false);

    // Contexte agent
    setAgentContext({
      devis_en_cours: devData.filter(d => d.status === "draft" || d.status === "sent").map(d => ({
        numero: d.numero,
        famille: d.familyName,
        total: `${d.totalTTC.toFixed(2)}€`,
        statut: d.status,
        valide_jusqu: d.validUntil,
      })),
      devis_count: devData.length,
      devis_draft: devData.filter(d => d.status === "draft").length,
      devis_envoyes: devData.filter(d => d.status === "sent").length,
    });
  };
  useEffect(() => { fetchData(); }, []);

  // Ouvert depuis la boîte mail (lib/devis-depuis-mail) : formulaire
  // pré-rempli sur la fiche de l'expéditeur, après le premier chargement
  // (fetchData remet le formulaire à zéro).
  const prefillFait = useRef(false);
  useEffect(() => {
    if (loading || prefillFait.current || typeof window === "undefined") return;
    prefillFait.current = true;
    const p = lirePrefillDevis(new URLSearchParams(window.location.search).get("prefill"));
    if (!p) return;
    const fam = families.find(f => f.firestoreId === p.familyId);
    setEnEdition(null);
    setSelFamily(p.familyId); setSelChild(""); setServiceFacture("");
    setFamilySearch(fam?.parentName || "");
    setItems(p.lignes.length ? p.lignes.map(l => ({ label: l.label, qty: l.qty, priceTTC: l.priceTTC, tva: 5.5 })) : [{ label: "", qty: 1, priceTTC: 0, tva: 5.5 }]);
    setNote(noteDevisDepuisMail(p));
    setShowForm(true);
    window.history.replaceState(null, "", "/admin/devis");
  }, [loading, families]);

  // Charge tarifs (settings/inscription) + dégressivité famille (settings/degressivite)
  useEffect(() => {
    (async () => {
      try {
        const s = await getDoc(doc(db, "settings", "inscription"));
        if (s.exists()) {
          const d = s.data() as any;
          setTarifs({
            forfait1x: d.forfait1x ?? TARIFS_DEFAUT.forfait1x,
            forfait2x: d.forfait2x ?? TARIFS_DEFAUT.forfait2x,
            forfait3x: d.forfait3x ?? TARIFS_DEFAUT.forfait3x,
            adhesion1: d.adhesion1 ?? TARIFS_DEFAUT.adhesion1,
            adhesion2: d.adhesion2 ?? TARIFS_DEFAUT.adhesion2,
            adhesion3: d.adhesion3 ?? TARIFS_DEFAUT.adhesion3,
            adhesion4plus: d.adhesion4plus ?? TARIFS_DEFAUT.adhesion4plus,
            licenceMoins18: d.licenceMoins18 ?? TARIFS_DEFAUT.licenceMoins18,
            licencePlus18: d.licencePlus18 ?? TARIFS_DEFAUT.licencePlus18,
          });
        }
      } catch (e) { console.warn("settings/inscription:", e); }
      try {
        const g = await getDoc(doc(db, "settings", "degressivite"));
        if (g.exists()) {
          const rules = (g.data() as any).familyDiscount;
          if (Array.isArray(rules)) setFamilyRules(rules);
        }
      } catch (e) { console.warn("settings/degressivite:", e); }
    })();
  }, []);

  const totalTTC = items.reduce((s, i) => s + lineTTC(i), 0);

  // Lignes rapides : forfaits / adhésions / licences pilotés par les Paramètres,
  // stages & assurance en valeurs fixes (hors réglages d'inscription).
  const quickLines = useMemo(() => [
    { label: "Forfait annuel 1×/semaine", priceTTC: tarifs.forfait1x, tva: 5.5 },
    { label: "Forfait annuel 2×/semaine", priceTTC: tarifs.forfait2x, tva: 5.5 },
    { label: "Forfait annuel 3×/semaine", priceTTC: tarifs.forfait3x, tva: 5.5 },
    { label: "Adhésion 1er enfant", priceTTC: tarifs.adhesion1, tva: 5.5 },
    { label: "Adhésion 2ème enfant", priceTTC: tarifs.adhesion2, tva: 5.5 },
    { label: "Adhésion 3ème enfant", priceTTC: tarifs.adhesion3, tva: 5.5 },
    { label: "Licence FFE -18 ans", priceTTC: tarifs.licenceMoins18 ?? 25, tva: 0 },
    { label: "Licence FFE +18 ans", priceTTC: tarifs.licencePlus18 ?? 36, tva: 0 },
    { label: "Stage vacances semaine", priceTTC: 175, tva: 5.5 },
    { label: "Stage journée", priceTTC: 45, tva: 5.5 },
    { label: "Assurance occasionnelle 1 mois", priceTTC: 10, tva: 20 },
  ], [tarifs]);
  const fam = families.find(f => f.firestoreId === selFamily);

  /**
   * Nom du client à afficher pour un devis.
   *
   * Le devis fige `familyName` à sa création : c'est voulu pour un devis déjà
   * parti, qui doit garder le nom sous lequel le client l'a reçu. Mais tant
   * qu'il est en brouillon, ce nom figé peut être périmé — renommer la fiche
   * ne le mettait pas à jour, et aucun rafraîchissement n'y changeait rien
   * puisque la valeur est en base, pas en cache. On relit donc la fiche pour
   * les brouillons.
   */
  const nomClient = (d: Devis) =>
    d.status === "draft"
      ? (families.find(f => f.firestoreId === d.familyId)?.parentName || d.familyName)
      : d.familyName;
  const child = fam?.children?.find((c: any) => c.id === selChild);
  const servicesFacturables: string[] = nomsServices((fam as any)?.services);

  // Déduit -18/+18 de la date de naissance de l'enfant sélectionné
  useEffect(() => {
    if (!(child as any)?.birthDate) return;
    const b = new Date((child as any).birthDate);
    if (isNaN(b.getTime())) return;
    const age = Math.floor((Date.now() - b.getTime()) / (365.25 * 24 * 3600 * 1000));
    setPMoins18(age < 18);
  }, [selChild]); // eslint-disable-line react-hooks/exhaustive-deps
  const filteredFams = familySearch
    ? families.filter(f => f.parentName?.toLowerCase().includes(familySearch.toLowerCase()))
    : families;

  const genNumero = () => {
    const d = new Date();
    return `DEV-${d.getFullYear()}${String(d.getMonth()+1).padStart(2,"0")}-${String(devisList.length + 1).padStart(3,"0")}`;
  };

  const viderFormulaire = () => {
    setShowForm(false); setEnEdition(null);
    setItems([{ label: "", qty: 1, priceTTC: 0, tva: 5.5 }]);
    setSelFamily(""); setSelChild(""); setNote(""); setFamilySearch(""); setServiceFacture("");
  };

  /** Ouvre le formulaire sur un devis existant, lignes et note comprises. */
  const ouvrirModification = (d: Devis) => {
    if (!peutModifierDevis(d.status)) return;
    const avert = avertissementModification(d.status);
    if (avert && !confirm(avert)) return;
    setEnEdition(d);
    setSelFamily(d.familyId); setSelChild(""); setFamilySearch(nomClient(d));
    setServiceFacture(d.serviceFacture || "");
    setItems(d.items.length ? d.items.map(i => ({ ...i })) : [{ label: "", qty: 1, priceTTC: 0, tva: 5.5 }]);
    setNote(d.note || "");
    if (d.validUntil) setValidUntil(d.validUntil);
    setShowForm(true);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSave = async () => {
    if (!selFamily || !fam || items.every(i => !i.label)) return;
    setSaving(true);
    try {
      if (enEdition?.id) {
        // Même numéro ; un devis déjà parti repasse en brouillon avec un nouveau lien.
        await updateDoc(doc(db, "devis", enEdition.id), {
          familyId: selFamily,
          familyName: fam.parentName || "",
          familyEmail: coordonneesFacturation(fam as any, serviceParNom((fam as any).services, serviceFacture)).email,
          serviceFacture: serviceFacture || null,
          items: items.filter(i => i.label),
          totalTTC: Math.round(totalTTC * 100) / 100,
          note,
          validUntil,
          ...etatApresModification(enEdition, nouveauJetonDevis, new Date().toISOString()),
        });
        await fetchData();
        viderFormulaire();
        setSaving(false);
        return;
      }
      const payload: Omit<Devis, "id"> = {
        numero: genNumero(),
        familyId: selFamily,
        familyName: fam.parentName || "",
        // Un site facturable a ses propres coordonnées : le devis d'un centre
        // de loisirs part à son adresse, pas à celle de la collectivité — qui
        // n'en a parfois aucune, d'où le « pas d'email pour cette famille ».
        familyEmail: coordonneesFacturation(fam as any, serviceParNom((fam as any).services, serviceFacture)).email,
        ...(serviceFacture ? { serviceFacture } : {}),
        // Lien de réponse : un établissement n'a pas d'espace client, il
        // valide depuis l'email (cf. lib/devis-reponse).
        token: nouveauJetonDevis(),
        items: items.filter(i => i.label),
        totalTTC: Math.round(totalTTC * 100) / 100,
        status: "draft",
        note,
        validUntil,
        createdAt: serverTimestamp(),
      };
      await addDoc(collection(db, "devis"), payload);
      await fetchData();
      viderFormulaire();
    } catch (e) { console.error(e); }
    setSaving(false);
  };

  /** Génère les lignes d'une inscription annuelle avec TOUTE la dégressivité
   *  (cours via le différentiel, famille via le rang + réduction), identique
   *  au calcul de l'inscription en ligne. */
  const ajouterInscription = () => {
    const res = calculerForfaitAnnuel({
      frequence: pFreq,
      sessionsRestantes: 1, sessionsTotalSaison: 1, // devis = saison pleine (prorata 100%)
      rangEnfant: pRang,
      avecAdhesion: pAdhesion,
      avecLicence: pLicence,
      licenceMoins18: pMoins18,
      tarifs,
      familyDiscountRules: familyRules,
      frequenceDejaInscrite: pDeja,
    });
    const suffixe = child ? ` — ${`${(child as any).firstName || ""} ${(child as any).lastName || ""}`.trim()}` : "";
    const nouvelles: DevisItem[] = res.detailLignes
      .filter(l => Math.round(l.montantTTC * 100) !== 0)
      .map(l => ({ label: l.label + suffixe, qty: 1, priceTTC: Math.round(l.montantTTC * 100) / 100, tva: /licence/i.test(l.label) ? 0 : 5.5 }));
    setItems(prev => [...prev.filter(i => i.label), ...nouvelles]);
    setShowInscr(false);
  };

  const handleSend = async (d: Devis) => {
    // Devis enregistré avant que le site ait ses coordonnées : on relit la
    // fiche au moment de l'envoi plutôt que de refuser.
    // L'adresse de la fiche (ou du site facturé) au moment de l'envoi prime
    // sur celle copiée dans le devis à sa création : une adresse corrigée
    // sur la fiche partait sinon encore à l'ancienne, incomplète
    // (« …@ac-normandie » sans « .fr », octobre 2026).
    {
      const fiche = families.find(f => f.firestoreId === d.familyId);
      const actuelle = fiche ? coordonneesFacturation(fiche as any, serviceParNom((fiche as any)?.services, d.serviceFacture)).email : "";
      const email = actuelle || d.familyEmail;
      if (!email) {
        alert("Aucune adresse email : ni sur la fiche du client, ni sur le site facturé.\nRenseignez-la dans Cavaliers, puis réessayez.");
        return;
      }
      d = { ...d, familyEmail: email };
    }
    setSendingId(d.id!);
    try {
      // Le devis part sous le nom actuel de la fiche, et c'est celui-là qui est
      // figé : ce que le client reçoit doit être ce que le devis conservera.
      const nomEnvoi = nomClient(d);
      d = { ...d, familyName: nomEnvoi };

      // Client sans espace : la validation passe par un lien à jeton. Les
      // devis enregistrés avant cette mécanique en reçoivent un maintenant.
      const fiche = families.find(f => f.firestoreId === d.familyId);
      let lienReponse = "";
      if (estClientEtablissement(fiche as any)) {
        let jeton = d.token || "";
        if (!jeton) {
          jeton = nouveauJetonDevis();
          try {
            await updateDoc(doc(db, "devis", d.id!), { token: jeton });
            d = { ...d, token: jeton };
          } catch (e) { console.warn("[devis] jeton non enregistré :", e); jeton = ""; }
        }
        if (jeton) lienReponse = `${window.location.origin}/devis/${jeton}`;
      }
      // Générer le HTML du devis
      const lignesHtml = d.items.map(i => `
        <tr>
          <td style="padding:9px 10px;border-bottom:1px solid ${CE.bord};font-family:${POLICE_DEVIS};font-size:13px;color:${CE.encre};">${i.label}${i.description ? `<br/><span style="font-size:11px;color:${CE.gris};">${i.description}</span>` : ""}</td>
          <td style="padding:9px 10px;border-bottom:1px solid ${CE.bord};text-align:center;font-family:${POLICE_DEVIS};font-size:13px;color:${CE.texte};">${i.qty}</td>
          <td style="padding:9px 10px;border-bottom:1px solid ${CE.bord};text-align:right;font-family:${POLICE_DEVIS};font-size:13px;color:${CE.texte};">${i.priceTTC.toFixed(2).replace(".", ",")}&nbsp;€${i.remisePct ? ` <span style="color:${CE.rouge};">(−${i.remisePct} %)</span>` : ""}</td>
          <td style="padding:9px 10px;border-bottom:1px solid ${CE.bord};text-align:right;font-family:${POLICE_DEVIS};font-size:13px;font-weight:600;color:${CE.encre};">${lineTTC(i).toFixed(2).replace(".", ",")}&nbsp;€</td>
        </tr>`).join("");

      const html = emailLayout([
        emailTitre(`Devis ${d.numero}`),
        P(`Bonjour <strong>${d.familyName}</strong>,`),
        d.serviceFacture ? P(`Service : <strong>${d.serviceFacture}</strong>`) : "",
        P("Voici votre devis pour la saison équestre. Vous le trouverez aussi en PDF, en pièce jointe."),
        `<table style="width:100%;border-collapse:collapse;margin:18px 0;">
          <thead><tr>
            ${["Prestation", "Qté", "Prix unit.", "Total"].map((t, n) =>
              `<th style="padding:8px 10px;text-align:${n === 0 ? "left" : n === 1 ? "center" : "right"};font-family:${POLICE_DEVIS};font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:${CE.gris};border-bottom:1px solid ${CE.bord};">${t}</th>`).join("")}
          </tr></thead>
          <tbody>${lignesHtml}</tbody>
          <tfoot><tr>
            <td colspan="3" style="padding:12px 10px 0;font-family:${POLICE_DEVIS};font-size:13px;font-weight:700;color:${CE.encre};">Total TTC</td>
            <td style="padding:12px 10px 0;text-align:right;font-family:Georgia,serif;font-size:20px;color:${CE.encre};">${d.totalTTC.toFixed(2).replace(".", ",")}&nbsp;€</td>
          </tr></tfoot>
        </table>`,
        d.note ? emailPanneau("Note", P(d.note, 13)) : "",
        P(`Ce devis est valable jusqu'au <strong>${d.validUntil ? new Date(d.validUntil).toLocaleDateString("fr-FR") : "30 jours"}</strong>.`, 14),
        ...(lienReponse ? [
          P("Vous pouvez accepter ou refuser ce devis directement depuis ce message, sans créer de compte.", 14),
          emailButton("Accepter ou refuser ce devis", lienReponse),
          P(`Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br/><span style="font-size:11px;color:${CE.gris};">${lienReponse}</span>`, 12),
        ] : [
          P("Pour accepter ou refuser ce devis, rendez-vous dans votre espace famille, rubrique Paiements. Pour toute question, appelez-nous au centre équestre.", 14),
        ]),
        emailSignature(),
      ].join("\n"), `Devis ${d.numero} — ${d.totalTTC.toFixed(2).replace(".", ",")} €`);

      // Le devis en PDF, joint à l'email : il partait sans pièce jointe, et le
      // client n'avait rien à imprimer, signer ni transmettre (octobre 2026).
      let pdf = "";
      try {
        const adresse = coordonneesFacturation(fiche as any, serviceParNom((fiche as any)?.services, d.serviceFacture)).adresse;
        pdf = await facturePdfEnBase64(paramsPdfDevis(d, adresse, new Date().toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })));
      } catch (e: any) {
        console.error("[devis] PDF :", e);
        if (!confirm(`Le PDF du devis n'a pas pu être créé (${e?.message || e}).\n\nEnvoyer quand même l'email, sans pièce jointe ?`)) { setSendingId(null); return; }
      }

      const res = await authFetch("/api/send-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: d.familyEmail,
          subject: `Devis ${d.numero} — Centre Équestre d'Agon-Coutainville`,
          html,
          ...(pdf ? { attachments: [{ filename: `devis-${d.numero}.pdf`, content: pdf }] } : {}),
          context: "admin_devis",
          template: "devis",
          familyId: d.familyId,
        }),
      });
      // Un refus du serveur passait inaperçu : le devis était marqué « envoyé ».
      const reponse = await res.json().catch(() => null);
      if (!res.ok) throw new Error(reponse?.error || `erreur ${res.status}`);
      // Envoi écarté par le serveur (mode restreint) : rien n'est parti.
      if (reponse?.skipped) throw new Error(`email non parti (${reponse.reason || reponse.skipped}) — le devis reste à envoyer`);

      await updateDoc(doc(db, "devis", d.id!), { status: "sent", sentAt: serverTimestamp(), familyName: nomEnvoi, familyEmail: d.familyEmail, modifieApresEnvoi: false });
      await fetchData();
    } catch (e: any) { console.error(e); alert(`Erreur envoi email : ${e?.message || e}`); }
    setSendingId(null);
  };

  const handleConvert = async (d: Devis) => {
    // Garde-fou même si le bouton est masqué (voir contientForfait).
    if (contientForfait(d)) {
      alert(`Le devis ${d.numero} contient un forfait annuel : il ne se convertit pas en commande.\n\nInscrivez le cavalier via Planning → inscription en mode annuel — c'est ce parcours qui crée le forfait, l'inscription aux créneaux et la facturation (échéancier compris).`);
      return;
    }
    if (!confirm(`Convertir le devis ${d.numero} en commande pending pour ${d.familyName} ?`)) return;
    try {
      await addDoc(collection(db, "payments"), {
        familyId: d.familyId,
        // Un brouillon converti sans avoir été envoyé prendrait sinon le nom
        // figé à sa création, périmé si la fiche a été renommée depuis.
        familyName: nomClient(d),
        // Le service suit le devis jusqu'à la facture : sans ça, il fallait le
        // resaisir en caisse et un devis accepté pouvait se facturer au mauvais site.
        ...((d as any).serviceFacture ? { serviceFacture: (d as any).serviceFacture } : {}),
        items: d.items.map(i => {
          const unitNet = (i.priceTTC || 0) * (1 - (i.remisePct || 0) / 100);
          return {
            activityTitle: i.label,
            childName: "",
            priceHT: Math.round(unitNet / (1 + i.tva / 100) * 100) / 100,
            tva: i.tva,
            priceTTC: lineTTC(i),
          };
        }),
        totalTTC: d.totalTTC,
        paidAmount: 0,
        status: "pending",
        paymentMode: "",
        source: "devis",
        devisId: d.id,
        devisNumero: d.numero,
        date: serverTimestamp(),
      });
      await updateDoc(doc(db, "devis", d.id!), { status: "converted", convertedAt: serverTimestamp() });
      await fetchData();
      alert(`✅ Commande créée ! Visible dans Paiements → Impayés.`);
    } catch (e) { console.error(e); }
  };

  const handleDelete = async (d: Devis) => {
    if (!confirm(`Supprimer le devis ${d.numero} ?`)) return;
    await deleteDoc(doc(db, "devis", d.id!));
    await fetchData();
  };

  const filtered = filterStatus === "all" ? devisList : devisList.filter(d => d.status === filterStatus);

  return (
    <div>
      <div className="flex justify-between items-start mb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-blue-800">Devis</h1>
          <p className="font-body text-sm text-slate-500 mt-1">Créez et envoyez des devis aux familles</p>
        </div>
        <button type="button" onClick={() => { if (showForm) viderFormulaire(); else { setEnEdition(null); setShowForm(true); } }}
          className="flex items-center gap-2 bg-blue-500 text-white px-4 py-2.5 rounded-xl font-body text-sm font-semibold border-none cursor-pointer hover:bg-blue-400">
          <Plus size={16} /> Nouveau devis
        </button>
      </div>

      {/* Formulaire nouveau devis */}
      {showForm && (
        <Card padding="md" className="mb-6 border-blue-500/20">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-body text-base font-semibold text-blue-800">{enEdition ? `Modifier le devis ${enEdition.numero}` : "Nouveau devis"}</h3>
            <button type="button" onClick={viderFormulaire} className="text-slate-400 bg-transparent border-none cursor-pointer"><X size={20}/></button>
          </div>
          <div className="flex flex-col gap-4">
            {/* Famille */}
            <div>
              <label className="font-body text-xs font-semibold text-blue-800 block mb-1">Famille *</label>
              <input value={familySearch} onChange={e => { setFamilySearch(e.target.value); setSelFamily(""); setSelChild(""); setServiceFacture(""); }}
                placeholder="Rechercher une famille..." className={inp} />
              {familySearch && !selFamily && (
                <div className="mt-1 border border-gray-200 rounded-lg overflow-hidden shadow-sm">
                  {filteredFams.slice(0, 6).map(f => (
                    <button type="button" key={f.firestoreId} onClick={() => { setSelFamily(f.firestoreId); setSelChild(""); setServiceFacture(""); setFamilySearch(f.parentName || ""); }}
                      className="w-full text-left px-3 py-2 font-body text-sm hover:bg-blue-50 bg-white border-none cursor-pointer border-b border-gray-100 last:border-0">
                      <div className="font-semibold text-blue-800">{f.parentName}</div>
                      <div className="text-xs text-slate-400">{(f as any).parentEmail}</div>
                    </button>
                  ))}
                </div>
              )}
              {fam && (fam.children?.length || 0) > 0 && (
                <div className="mt-2">
                  <div className="font-body text-[11px] text-slate-500 mb-1">Enfant concerné (optionnel — nomme les lignes et déduit -18/+18) :</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(fam.children || []).map((c: any) => {
                      const nom = `${c.firstName || ""} ${c.lastName || ""}`.trim();
                      const on = selChild === c.id;
                      return (
                        <button type="button" key={c.id} onClick={() => setSelChild(on ? "" : c.id)}
                          className={`px-3 py-1.5 rounded-lg border font-body text-xs cursor-pointer ${on ? "bg-blue-500 text-white border-blue-500" : "bg-white text-blue-700 border-blue-200 hover:bg-blue-50"}`}>
                          {nom || "Enfant"}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Service facturé — mêmes services que ceux de la fiche client.
                Le devis d'une collectivité doit pouvoir viser un centre puis
                un autre sans changer de client ni de fiche. */}
            {servicesFacturables.length > 0 && (
              <div>
                <label className="font-body text-xs font-semibold text-blue-800 block mb-1">Service facturé</label>
                <select value={serviceFacture} onChange={e => setServiceFacture(e.target.value)} className={inp}>
                  <option value="">Aucun (devis au nom de la structure)</option>
                  {servicesFacturables.map((sv: string) => <option key={sv} value={sv}>{sv}</option>)}
                </select>
                <p className="font-body text-[11px] text-slate-500 mt-1">
                  Apparaîtra sur le devis et sera repris sur la facture à la conversion.
                  La liste se règle sur la fiche du client.
                </p>
                {(() => {
                  const c = coordonneesFacturation(fam as any, serviceParNom((fam as any)?.services, serviceFacture));
                  if (!c.email) {
                    return <p className="font-body text-[11px] text-amber-700 mt-1">Aucune adresse email connue : le devis ne pourra pas être envoyé.</p>;
                  }
                  return (
                    <p className="font-body text-[11px] text-blue-700 mt-1">
                      Sera envoyé à {c.email}{c.duService ? " (adresse du site)" : " (adresse de la structure)"}.
                    </p>
                  );
                })()}
              </div>
            )}

            {/* Validité */}
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="font-body text-xs font-semibold text-blue-800 block mb-1">Valable jusqu'au</label>
                <input type="date" value={validUntil} onChange={e => setValidUntil(e.target.value)} className={inp} />
              </div>
            </div>

            {/* Inscription annuelle (dégressivité câblée) */}
            <div>
              <button type="button" onClick={() => setShowInscr(!showInscr)}
                className="flex items-center gap-2 font-body text-xs text-emerald-700 bg-emerald-50 px-3 py-2 rounded-lg border-none cursor-pointer hover:bg-emerald-100 mb-2">
                🎓 Inscription annuelle (dégressivité) {showInscr ? <ChevronUp size={12}/> : <ChevronDown size={12}/>}
              </button>
              {showInscr && (
                <div className="bg-emerald-50/60 border border-emerald-100 rounded-xl p-3 mb-3 flex flex-col gap-3">
                  <p className="font-body text-[11px] text-emerald-800/80">
                    Génère les lignes avec toute la dégressivité (différentiel cours + rang famille + adhésion/licence), calculées comme l'inscription en ligne. Tarifs lus depuis les Paramètres.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <label className="font-body text-xs text-slate-600">Cours/semaine ajoutés
                      <select value={pFreq} onChange={e => setPFreq(Number(e.target.value) as 1 | 2 | 3)} className={inp}>
                        <option value={1}>1×/semaine</option><option value={2}>2×/semaine</option><option value={3}>3×/semaine</option>
                      </select>
                    </label>
                    <label className="font-body text-xs text-slate-600">Déjà inscrit (×/sem)
                      <select value={pDeja} onChange={e => setPDeja(Number(e.target.value))} className={inp}>
                        <option value={0}>0 (1ère inscr.)</option><option value={1}>1×</option><option value={2}>2×</option>
                      </select>
                    </label>
                    <label className="font-body text-xs text-slate-600">Rang de l'enfant
                      <select value={pRang} onChange={e => setPRang(Number(e.target.value))} className={inp}>
                        <option value={1}>1er enfant</option><option value={2}>2e enfant</option><option value={3}>3e enfant</option><option value={4}>4e+ enfant</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="font-body text-xs text-slate-700 flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={pAdhesion} onChange={e => setPAdhesion(e.target.checked)} /> Adhésion
                    </label>
                    <label className="font-body text-xs text-slate-700 flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={pLicence} onChange={e => setPLicence(e.target.checked)} /> Licence FFE
                    </label>
                    {pLicence && (
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => setPMoins18(true)} className={`px-2 py-1 rounded text-xs font-semibold border ${pMoins18 ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-500 border-slate-200"}`}>-18 ans</button>
                        <button type="button" onClick={() => setPMoins18(false)} className={`px-2 py-1 rounded text-xs font-semibold border ${!pMoins18 ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-500 border-slate-200"}`}>+18 ans</button>
                      </div>
                    )}
                  </div>
                  <button type="button" onClick={ajouterInscription}
                    className="self-start px-3 py-2 rounded-lg bg-emerald-600 text-white font-body text-xs font-semibold border-none cursor-pointer hover:bg-emerald-500">
                    + Ajouter ces lignes au devis
                  </button>
                </div>
              )}
            </div>

            {/* Lignes rapides */}
            <div>
              <button type="button" onClick={() => setShowQuick(!showQuick)}
                className="flex items-center gap-2 font-body text-xs text-blue-500 bg-blue-50 px-3 py-2 rounded-lg border-none cursor-pointer hover:bg-blue-100 mb-2">
                ⚡ Lignes rapides {showQuick ? <ChevronUp size={12}/> : <ChevronDown size={12}/>}
              </button>
              {showQuick && (
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {quickLines.map(q => (
                    <button type="button" key={q.label} onClick={() => setItems(prev => [...prev.filter(i => i.label), { label: q.label, qty: 1, priceTTC: q.priceTTC, tva: q.tva }])}
                      className="px-3 py-1.5 rounded-lg border border-blue-200 bg-white font-body text-xs text-blue-700 cursor-pointer hover:bg-blue-50">
                      {q.label} — {q.priceTTC}€
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Items */}
            <div>
              <label className="font-body text-xs font-semibold text-blue-800 block mb-2">Lignes du devis</label>
              <div className="flex flex-col gap-2">
                {/* Téléphone et tablette : une carte par ligne, champs larges et
                    nommés (les cases d'un douzième de largeur étaient
                    impossibles à remplir, 11/2026). Grand écran : une ligne. */}
                <div className="hidden lg:grid grid-cols-12 gap-2 text-[10px] text-slate-400 px-1">
                  <span className="col-span-4">Libellé</span><span className="col-span-1 text-center">Qté</span>
                  <span className="col-span-2 text-right">Prix TTC</span><span className="col-span-2 text-center">Remise %</span><span className="col-span-2">TVA</span>
                </div>
                {items.map((item, idx) => {
                  const maj = (patch: Partial<typeof item>) => setItems(prev => prev.map((it, i) => i === idx ? { ...it, ...patch } : it));
                  const etiquette = "lg:hidden block font-body text-[11px] text-slate-500 mb-0.5";
                  return (
                  <div key={idx} className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-12 gap-2 items-end lg:items-center bg-sand lg:bg-transparent rounded-lg p-2 lg:p-0">
                    <label className="col-span-2 sm:col-span-4 lg:col-span-4">
                      <span className={etiquette}>Prestation</span>
                      <input value={item.label} onChange={e => maj({ label: e.target.value })}
                        placeholder="Prestation..." className={`w-full ${inp}`} />
                    </label>
                    <label className="lg:col-span-1">
                      <span className={etiquette}>Quantité</span>
                      <input type="number" inputMode="numeric" min="1" value={item.qty} onChange={e => maj({ qty: parseInt(e.target.value) || 1 })}
                        className={`w-full ${inp} text-center text-base lg:text-sm`} />
                    </label>
                    <label className="lg:col-span-2">
                      <span className={etiquette}>Prix TTC (€)</span>
                      <input type="number" inputMode="decimal" step="0.01" value={item.priceTTC} onChange={e => maj({ priceTTC: parseFloat(e.target.value) || 0 })}
                        placeholder="Prix €" className={`w-full ${inp} text-right text-base lg:text-sm`} />
                    </label>
                    <label className="lg:col-span-2">
                      <span className={etiquette}>Remise (%)</span>
                      <input type="number" inputMode="decimal" step="1" min="0" max="100" value={item.remisePct ?? ""} onChange={e => maj({ remisePct: Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)) })}
                        placeholder="0" className={`w-full ${inp} text-center text-base lg:text-sm ${item.remisePct ? "border-rose-400 text-rose-600 font-semibold" : ""}`} />
                    </label>
                    <label className="lg:col-span-2">
                      <span className={etiquette}>TVA</span>
                      <select value={item.tva} onChange={e => maj({ tva: parseFloat(e.target.value) })}
                        className={`w-full ${inp} text-base lg:text-sm`}>
                        <option value={0}>0%</option>
                        <option value={5.5}>5,5%</option>
                        <option value={10}>10%</option>
                        <option value={20}>20%</option>
                      </select>
                    </label>
                    <button type="button" onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}
                      title="Supprimer la ligne"
                      className="col-span-2 sm:col-span-4 lg:col-span-1 text-red-400 hover:text-red-600 bg-transparent border-none cursor-pointer flex justify-center items-center gap-1 py-1 font-body text-xs">
                      <Trash2 size={14}/><span className="lg:hidden">Supprimer la ligne</span>
                    </button>
                  </div>
                  );
                })}
              </div>
              <button type="button" onClick={() => setItems(prev => [...prev, { label: "", qty: 1, priceTTC: 0, tva: 5.5 }])}
                className="mt-2 font-body text-xs text-blue-500 bg-transparent border-none cursor-pointer hover:underline">
                + Ajouter une ligne
              </button>
            </div>

            {/* Note */}
            <div>
              <label className="font-body text-xs font-semibold text-blue-800 block mb-1">Note (optionnel)</label>
              <textarea value={note} onChange={e => setNote(e.target.value)} rows={2}
                placeholder="Conditions particulières, message personnalisé..." className={`${inp} resize-none`} />
            </div>

            {/* Total + bouton */}
            <div className="flex items-center justify-between pt-2 border-t border-blue-500/8">
              <div>
                <div className="font-body text-xs text-slate-500">Total TTC</div>
                <div className="font-body text-2xl font-bold text-blue-500">{totalTTC.toFixed(2)}€</div>
              </div>
              <button type="button" onClick={handleSave} disabled={!selFamily || saving || items.every(i => !i.label)}
                className={`flex items-center gap-2 px-6 py-3 rounded-xl font-body text-sm font-semibold border-none cursor-pointer ${(!selFamily || saving || items.every(i => !i.label)) ? "bg-gray-200 text-slate-400" : "bg-blue-500 text-white hover:bg-blue-400"}`}>
                {saving ? <Loader2 size={16} className="animate-spin"/> : <Check size={16}/>}
                {enEdition ? "Enregistrer les modifications" : "Créer le devis"}
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Filtres */}
      <div className="flex flex-wrap gap-2 mb-4">
        {[["all", "Tous"], ["draft", "Brouillons"], ["sent", "Envoyés"], ["accepted", "Acceptés"], ["converted", "Convertis"], ["refused", "Refusés"]].map(([id, label]) => (
          <button type="button" key={id} onClick={() => setFilterStatus(id)}
            className={`px-4 py-1.5 rounded-full font-body text-xs font-semibold border cursor-pointer transition-all ${filterStatus === id ? "bg-blue-500 text-white border-blue-500" : "bg-white text-slate-600 border-gray-200"}`}>
            {label} {id === "all" ? `(${devisList.length})` : `(${devisList.filter(d => d.status === id).length})`}
          </button>
        ))}
      </div>

      {/* Liste des devis */}
      {loading ? <div className="text-center py-16"><Loader2 className="w-8 h-8 animate-spin text-blue-500 mx-auto"/></div>
      : filtered.length === 0 ? (
        <Card padding="lg" className="text-center">
          <FileText size={32} className="text-slate-300 mx-auto mb-2"/>
          <p className="font-body text-sm text-slate-500">Aucun devis pour l'instant.</p>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map(d => (
            <Card key={d.id} padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-body text-xs text-slate-400">{d.numero}</span>
                    <Badge color={statusColors[d.status]}>{statusLabels[d.status]}</Badge>
                    {d.modifieApresEnvoi && d.status === "draft" && (
                      <span className="font-body text-[10px] text-orange-700 bg-orange-50 px-2 py-0.5 rounded" title="Modifié après envoi : l'ancien lien ne permet plus de l'accepter">Modifié — à renvoyer</span>
                    )}
                    {d.validUntil && new Date(d.validUntil) < new Date() && d.status !== "converted" && (
                      <span className="font-body text-[10px] text-red-500 bg-red-50 px-2 py-0.5 rounded">Expiré</span>
                    )}
                    {d.status === "sent" && (d.relances?.length || 0) > 0 && (
                      <span className="font-body text-[10px] text-purple-700 bg-purple-50 px-2 py-0.5 rounded">
                        Relancé {d.relances!.length} fois · le {new Date(d.relances![d.relances!.length - 1].le || "").toLocaleDateString("fr-FR")}
                      </span>
                    )}
                    {(d as any).decidedBy === "famille" && (d.status === "accepted" || d.status === "refused") && (
                      <span className="font-body text-[10px] text-blue-600 bg-blue-50 px-2 py-0.5 rounded" title="La famille a répondu depuis son espace en ligne">
                        Réponse en ligne
                      </span>
                    )}
                  </div>
                  <div className="font-body text-base font-semibold text-blue-800 mt-1">{nomClient(d)}</div>
                  {d.serviceFacture && (
                    <div className="font-body text-xs text-slate-600">Service : {d.serviceFacture}</div>
                  )}
                  <div className="font-body text-xs text-slate-500">
                    {d.items.length} ligne{d.items.length > 1 ? "s" : ""} · valable jusqu'au {d.validUntil ? new Date(d.validUntil).toLocaleDateString("fr-FR") : "—"}
                    {d.createdAt?.seconds && ` · Créé le ${new Date(d.createdAt.seconds * 1000).toLocaleDateString("fr-FR")}`}
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <div className="font-body text-xl font-bold text-blue-500">{d.totalTTC.toFixed(2)}€</div>
                </div>
              </div>

              {/* Items dépliables */}
              <button type="button" onClick={() => setExpandedId(expandedId === d.id ? null : d.id!)}
                className="flex items-center gap-1 font-body text-xs text-slate-400 mt-2 bg-transparent border-none cursor-pointer hover:text-blue-500">
                {expandedId === d.id ? <ChevronUp size={12}/> : <ChevronDown size={12}/>}
                {expandedId === d.id ? "Masquer" : "Voir le détail"}
              </button>

              {expandedId === d.id && (
                <div className="mt-3 pt-3 border-t border-blue-500/8">
                  {d.items.map((item, i) => (
                    <div key={i} className="flex justify-between font-body text-xs py-1.5 border-b border-gray-50 last:border-0">
                      <span className="text-slate-600">{item.qty > 1 ? `${item.qty}× ` : ""}{item.label}</span>
                      <span className="font-semibold text-blue-800">{((item.qty || 1) * item.priceTTC).toFixed(2)}€</span>
                    </div>
                  ))}
                  {d.note && <div className="mt-2 font-body text-xs text-slate-400 italic">📝 {d.note}</div>}
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-2 mt-3 flex-wrap">
                {(d.status === "draft" || d.status === "sent") && (
                  <button type="button" onClick={() => handleSend(d)} disabled={sendingId === d.id}
                    className="flex items-center gap-1.5 font-body text-xs font-semibold text-white bg-blue-500 hover:bg-blue-600 px-3 py-2 rounded-lg border-none cursor-pointer disabled:opacity-50">
                    {sendingId === d.id ? <Loader2 size={12} className="animate-spin"/> : <Send size={12}/>}
                    {d.status === "sent" ? "Renvoyer" : "Envoyer"}
                  </button>
                )}
                {peutRelancer(d.status) && (
                  <button type="button" onClick={() => setRelanceDe(d)}
                    className="flex items-center gap-1.5 font-body text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 px-3 py-2 rounded-lg border-none cursor-pointer">
                    🔔 Relancer
                  </button>
                )}
                {(d.status === "sent" || d.status === "accepted") && (
                  contientForfait(d) ? (
                    <div className="flex items-center gap-1.5 font-body text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                      🎓 Forfait annuel — pas de conversion : inscrivez le cavalier via <strong>Planning → mode annuel</strong> (l'inscription crée le forfait, les créneaux et la facturation).
                    </div>
                  ) : (
                    <button type="button" onClick={() => handleConvert(d)}
                      className="flex items-center gap-1.5 font-body text-xs font-semibold text-white bg-green-500 hover:bg-green-600 px-3 py-2 rounded-lg border-none cursor-pointer">
                      <Check size={12}/> Convertir en commande
                    </button>
                  )
                )}
                {d.status === "sent" && (
                  <>
                    <button type="button" onClick={async () => { await updateDoc(doc(db, "devis", d.id!), { status: "accepted" }); await fetchData(); }}
                      className="font-body text-xs text-green-600 bg-green-50 px-3 py-2 rounded-lg border-none cursor-pointer hover:bg-green-100">
                      ✓ Marquer accepté
                    </button>
                    <button type="button" onClick={async () => { await updateDoc(doc(db, "devis", d.id!), { status: "refused" }); await fetchData(); }}
                      className="font-body text-xs text-red-400 bg-red-50 px-3 py-2 rounded-lg border-none cursor-pointer hover:bg-red-100">
                      ✕ Refusé
                    </button>
                  </>
                )}
                {peutModifierDevis(d.status) && (
                  <button type="button" onClick={() => ouvrirModification(d)}
                    className="font-body text-xs text-blue-700 bg-blue-50 px-3 py-2 rounded-lg border-none cursor-pointer hover:bg-blue-100">
                    <Pencil size={12} className="inline mr-1"/>Modifier
                  </button>
                )}
                {d.status === "draft" && (
                  <button type="button" onClick={() => handleDelete(d)}
                    className="font-body text-xs text-slate-400 bg-gray-50 px-3 py-2 rounded-lg border-none cursor-pointer hover:bg-gray-100 hover:text-red-400">
                    <Trash2 size={12} className="inline mr-1"/>Supprimer
                  </button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      {relanceDe && (
        <RelanceDevis devis={relanceDe} onFerme={() => setRelanceDe(null)}
          onEnvoye={async () => { setRelanceDe(null); await fetchData(); }} />
      )}
    </div>
  );
}
