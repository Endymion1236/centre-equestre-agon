"use client";
import { encoderSuite, urlEvaluation } from "@/lib/evaluation-suite";
import { toParisDateString } from "@/lib/date-local";
import ModaleMontantInscription from "./ModaleMontantInscription";
import { useState, useEffect, useMemo, useRef } from "react";
import { ACOMPTE_PAR_ENFANT, montantsAcompteStage, acompteApplicable } from "@/lib/panier-reservation";
import { collection, getDocs, getDoc, updateDoc, doc, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Badge } from "@/components/ui";
import { useToast } from "@/components/ui/Toast";
import { paymentModes } from "@/app/admin/paiements/types";
import { estQuinzaine, libelleRythme, expliqueRythme, formatFrequence } from "@/lib/rythme";
import { tarifPourFrequence, calculerForfaitAnnuel } from "@/lib/forfait-pricing";
import { isForfaitActif } from "@/lib/forfaits";
import { resumerAttentes } from "@/app/admin/paiements/impayes-utils";




import {
  computeStageReductions,
  computeStageReductionsAsync,
} from "@/lib/planning-services";
import {
  fetchVacationPeriods, fetchDiscountSettings,
  type VacationPeriod, type DiscountSettings,
} from "@/lib/discounts";
import { X, Plus, Check, Loader2, Trash2, Users, UserPlus, Search, Mail, Send, FileText, Printer } from "lucide-react";
import type { Activity, Family } from "@/types";
import { Creneau, EnrolledChild, payModes, typeColors, fmtDate, statutPaiementCavalier, sameStage, ageCavalier } from "./types";
import { MOTIFS_OFFERT } from "@/lib/offerts";
import { useAuth } from "@/lib/auth-context";
import { CONSIGNE_ENSEIGNANT, estEnseignantSeul } from "./inscription-enseignant";
import PanneauPedagogie from "./PanneauPedagogie";
import FormulaireEmailCreneau from "./FormulaireEmailCreneau";
import PanneauListeAttente from "./PanneauListeAttente";
import FormulaireNouvelleFamille from "./FormulaireNouvelleFamille";
import { inscrireDepuisPanneau } from "./inscrire-depuis-panneau";
import { nomDeduitDuParent } from "@/lib/nom-foyer";
import { SepaWarning } from "./SepaWarning";
import { BandeauPrenotificationSepa } from "@/components/admin/BandeauPrenotificationSepa";
import { FormulaireAjoutCavalier } from "./FormulaireAjoutCavalier";
import { PanneauJoursSupplementaires } from "./PanneauJoursSupplementaires";
import { ModaleChangerGroupe } from "./ModaleChangerGroupe";
import { ServicesAInscrire } from "./ServicesAInscrire";
import * as actions from "./enroll-panel-actions";
import { ChoixFormuleSurDemande } from "./ChoixFormuleSurDemande";
import { ChoixNiveauPromenade } from "./ChoixNiveauPromenade";
import { estPromenadeADefinir, titreAvecNiveau } from "@/lib/promenade-niveau";
import { estSurDemande } from "@/lib/creneau-sur-demande";
import { estCoursParticulier, libelleTypeCarte, typeCarteCouvre, typeCarteDuCreneau } from "@/lib/cartes-seances";
import { libellePassages, offrePassages, passagesDuCavalier, titreAvecPassages } from "@/lib/tarifs-passages";
import type { ContexteActions, RappelsActions } from "./enroll-panel-actions";
import {
  libelleModeAcompte, nomActuelInscrit, filtrerFamilles, cavaliersNonAttendusQuinzaine, prixAffiche, prixJourStage, lotUnJourAuPrixJournee,
  holdActifDuCreneau, cavaliersDisponibles, finSaisonEffective,
  rangEnfantFamille as calculerRangEnfantFamille, frequenceDejaInscrite as calculerFrequenceDejaInscrite,
} from "./enroll-panel-utils";

function EnrollPanel({ creneau, families, allCreneaux, payments, allCartes, allForfaits, onClose, onEnroll, onUnenroll, onRefresh }: {
  creneau: Creneau & { id: string }; families: (Family & { firestoreId: string })[]; allCreneaux: (Creneau & { id: string })[]; payments: any[]; allCartes: any[]; allForfaits: any[];  onClose: () => void;
  /** Renvoie l'identifiant de la commande créée ou fusionnée, `false` si l'inscription a échoué. */
  onEnroll: (id: string, c: EnrolledChild, payMode?: string, options?: { skipPayment?: boolean; skipEmail?: boolean; freeReason?: string; rattrapageId?: string; skipRefresh?: boolean }) => Promise<string | boolean | void>;
  onUnenroll: (id: string, childId: string) => Promise<void>;
  // Optionnel : si fourni, appele apres une boucle d'inscriptions (annuel)
  // pour rafraichir creneaux + forfaits une seule fois au lieu de N fois.
  onRefresh?: () => Promise<void>;
}) {
  const { toast: panelToast } = useToast();
  const { isAdmin, isMoniteur, user } = useAuth();
  const [search, setSearch] = useState(""); const [selFam, setSelFam] = useState(""); const [selChild, setSelChild] = useState("");
  const [enrolling, setEnrolling] = useState(false); const [justEnrolled, setJustEnrolled] = useState("");

  // Confirmation de stage en attente d'envoi groupé (lib/stage-confirmations) :
  // ce qui partira, quand, et de quoi le devancer d'un clic.
  const [confirmationEnAttente, setConfirmationEnAttente] = useState<{
    familyId: string; familyName: string; nbStages: number; envoiPrevuA: string;
    /** Le lien de paiement de l'acompte part avec la lettre — montant lu sur la commande. */
    lienAcompte?: boolean; montantLien?: number; email?: string;
  } | null>(null);
  const [envoiConfirmation, setEnvoiConfirmation] = useState<"" | "envoi" | "envoye" | "annule">("");
  // Pré-notification SEPA d'un forfait annuel : à vérifier avant envoi.
  const [prenotificationEnAttente, setPrenotificationEnAttente] = useState<{ paymentId: string; familyName: string } | null>(null);
  const envoyerConfirmationMaintenant = () => actions.envoyerConfirmationMaintenant(ctxActions(), rappelsActions());
  const annulerConfirmationEnAttente = () => actions.annulerConfirmationEnAttente(ctxActions(), rappelsActions());


  // ── Inscription établissement sur TOUTE la saison ──
  // Inscrit l'enfant dans tous les créneaux récurrents à venir (même titre,
  // même heure, même jour de semaine) SANS forfait facturé ni paiement parent.
  // L'établissement est facturé à part (forfait fixe par séance). Le suivi péda
  // (présences, progression) fonctionne normalement sur chaque créneau.
  const [enrollingSaison, setEnrollingSaison] = useState(false);
  const inscrireSaisonEtablissement = (childId: string, childName: string, familyId: string, familyName: string) =>
    actions.inscrireSaisonEtablissement(ctxActions(), rappelsActions(), childId, childName, familyId, familyName);

  // ── Désinscription établissement de TOUTE la saison ──
  // Le miroir exact de l'inscription : les mêmes créneaux récurrents à venir,
  // où l'enfant est inscrit avec le marqueur établissement. Rien d'autre n'est
  // touché : ni paiement, ni avoir, puisque rien n'a été facturé aux parents.
  const [unenrollingSaison, setUnenrollingSaison] = useState("");
  const desinscrireSaisonEtablissement = (childId: string, childName: string) =>
    actions.desinscrireSaisonEtablissement(ctxActions(), rappelsActions(), childId, childName);
  const [showPay, setShowPay] = useState(false); const [payMode, setPayMode] = useState("cb_terminal"); const [unenrolling, setUnenrolling] = useState("");
  const [avoirSolde, setAvoirSolde] = useState<Record<string, number>>({});
  const [freeEnroll, setFreeEnroll] = useState(false);
  // Email à la famille à l'inscription : un choix, jamais automatique (05/11/2026).
  const [prevenirFamille, setPrevenirFamille] = useState(false);
  // PRE-INSCRIPTION : poser un cavalier sur un creneau sans rien declencher —
  // ni paiement, ni facture, ni email. Sert a remplir les cours avant que les
  // mandats de prelevement soient signes. Se supprime comme une inscription
  // ordinaire, ou se transforme en inscription definitive une fois les
  // conditions reunies.
  const [preinscription, setPreinscription] = useState(false);
  const [conversion, setConversion] = useState<string | null>(null);
  // ── Changer de groupe ──
  // Déplacer un cavalier d'un stage à un autre sans le désinscrire : la
  // commande et l'acompte suivent (cf. lib/changement-groupe).
  const [changerGroupePour, setChangerGroupePour] = useState<{ childId: string; childName: string } | null>(null);
  // Corriger le montant de la commande d'un inscrit (ModaleMontantInscription).
  const [montantPour, setMontantPour] = useState<any | null>(null);
  const convertirPreinscription = (e: any) => actions.convertirPreinscription(ctxActions(), rappelsActions(), e);

  /**
   * Transforme une pré-inscription en inscription définitive.
   *
   * On retire la pré-inscription puis on REPASSE PAR LE FORMULAIRE, au lieu de
   * créer le paiement en douce. C'est volontaire : le mode de paiement se
   * choisit ici, et notamment le prélèvement SEPA, qui exige un mandat actif,
   * un échéancier et un montant annuel — rien qu'une conversion silencieuse ne
   * saurait deviner. Le cavalier et sa famille sont pré-sélectionnés, il ne
   * reste qu'à choisir le règlement et valider.
   */
  const [freeReason, setFreeReason] = useState("Rattrapage");
  const [childRattrapages, setChildRattrapages] = useState<any[]>([]);
  const [useRattrapage, setUseRattrapage] = useState<string | null>(null); // rattrapageId
  const [inscriptionMode, setInscriptionMode] = useState<"ponctuel" | "annuel">("ponctuel");
  const [weekCreneaux, setWeekCreneaux] = useState<(Creneau & { id: string })[]>([]);
  const [licenceType, setLicenceType] = useState<"moins18" | "plus18">("moins18");
  // ── Mode compétition ──
  // Compétition, ou créneau au tarif par passages (challenge interne saisi sous un autre type).
  const isCompetition = creneau.activityType === "competition" || offrePassages(creneau as any).length > 0;
  const [compEpreuves, setCompEpreuves] = useState<{ epreuve: string; montant: string }[]>([{ epreuve: "", montant: "" }]);
  const [compCoaching, setCompCoaching] = useState("");
  const [adhesion, setAdhesion] = useState(true);
  const [licence, setLicence] = useState(true);
  const [assuranceOccasionnelle, setAssuranceOccasionnelle] = useState(false);
  const [payPlan, setPayPlan] = useState<"1x" | "3x" | "10x">("1x");
  // Remise famille ajustée à la main : le barème (settings/degressivite) ne
  // prévoit pas tout — une famille de cinq cavaliers qui montent beaucoup ne
  // rentre dans aucune ligne. Vide = barème appliqué tel quel.
  const [remisePctManuel, setRemisePctManuel] = useState("");
  const [remiseMotif, setRemiseMotif] = useState("");
  const [editRemise, setEditRemise] = useState(false);
  const [annualPayMode, setAnnualPayMode] = useState<string>("cb_terminal");
  // Verdict du controle de mandat, remonte par SepaWarning : sans lui, le
  // bouton restait actif et l'inscription echouait au clic.
  const [sepaStatus, setSepaStatus] = useState<"loading" | "ok" | "missing">("loading");
  const sepaBloque =
    inscriptionMode === "annuel" &&
    annualPayMode === "prelevement_sepa" &&
    sepaStatus === "missing" &&
    !preinscription;

  // ── Protection contre fermeture involontaire du panel ──────────────
  // Bug rapporte : un clic mal place sur le fond noir (ou un raccourci
  // navigateur) fermait le panel et faisait perdre la saisie en cours.
  // On considere qu'une saisie est "en cours" des qu'une famille est
  // selectionnee — c'est suffisant pour proteger les cas courants.
  // hasFormChanges centralise ce check.
  const [inscriptionFaite, setInscriptionFaite] = useState(false);
  const hasFormChanges = !!(selFam || selChild) && !inscriptionFaite;

  // confirmClose : remplace les appels onClose() directs. Si une saisie
  // est en cours, demande une confirmation native avant fermeture.
  const confirmClose = () => {
    if (hasFormChanges && !confirm("Une saisie est en cours. Quitter sans enregistrer ?")) {
      return;
    }
    onClose();
  };

  // beforeunload : si l'utilisateur ferme l'onglet, recharge la page,
  // ferme le navigateur ou suit un lien externe pendant qu'une saisie
  // est en cours, on lui montre l'avertissement natif du navigateur.
  // (Texte personnalise non supporte par les navigateurs modernes mais
  // l'evenement bloque la sortie le temps que l'utilisateur confirme.)
  useEffect(() => {
    if (!hasFormChanges) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // requis pour Chrome
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasFormChanges]);

  // ── Création famille inline ──
  const [showNewFamily, setShowNewFamily] = useState(false);
  // Nom de famille deduit de `parentName` : ce formulaire n'a qu'un seul
  // champ (pas de nom/prenom separes comme dans /admin/cavaliers). On retient
  // le mot ECRIT EN MAJUSCULES s'il y en a un ("DUPONT Marie" -> DUPONT),
  // sinon le premier mot. Sert de valeur par defaut au nom des enfants.
  // Nom AFFICHE d'un inscrit : le `childName` est copie dans le creneau au
  // moment de l'inscription, donc il ne suit pas un renommage ulterieur
  // (ex. une date de naissance saisie par erreur dans le champ nom, corrigee
  // ensuite dans la fiche). On lit donc le nom ACTUEL de la fiche famille et
  // on ne retombe sur la copie que si l'enfant n'y est plus.
  // ── Surlignage manuel d'une inscription (usage interne) ───────────────
  // Marqueur libre, porte par l'INSCRIPTION a un creneau precis (pas par le
  // cavalier) : surligner Lola sur le stage de mardi ne marque pas ses
  // autres cours. Un clic pose, un clic retire.
  const nomActuel = (e: any): string => nomActuelInscrit(families, e);
  const [highlightBusy, setHighlightBusy] = useState<string>("");
  const toggleHighlight = (e: any) => actions.toggleHighlight(ctxActions(), rappelsActions(), e);



  // Cavaliers ajoutés depuis cette modale : `families` vient du parent et ne
  // peut pas être muté ici, on superpose donc la liste à jour le temps de la
  // session pour que le nouveau cavalier apparaisse sans recharger le planning.
  const [childOverrides, setChildOverrides] = useState<Record<string, any[]>>({});
  // Les familles créées depuis cet écran, le temps de la session : elles ne
  // sont pas encore dans `families`, qui vient du planning.
  const [localFamilies, setLocalFamilies] = useState<any[]>([]);
  const allFamilies = useMemo(
    () => [...families, ...localFamilies].map((f: any) =>
      childOverrides[f.firestoreId] ? { ...f, children: childOverrides[f.firestoreId] } : f),
    [families, localFamilies, childOverrides]);
  // Ajout d'un cavalier à une famille DÉJÀ existante, sans quitter la modale.
  // Auparavant il fallait sortir du planning, passer par la fiche famille,
  // puis revenir — et souvent reprendre la recherche du créneau.
  const [showAddChild, setShowAddChild] = useState(false);
  const [addingChild, setAddingChild] = useState(false);
  const [childDraft, setChildDraft] = useState({ firstName: "", lastName: "", birthDate: "", galopLevel: "—" });

  // Formulaire d'ajout d'un cavalier, partagé entre les créneaux ordinaires et
  // les stages : composant FormulaireAjoutCavalier, de niveau module.
  const renderAjoutCavalier = (fam: any) => (
    <FormulaireAjoutCavalier fam={fam} childDraft={childDraft} setChildDraft={setChildDraft}
      addingChild={addingChild} setAddingChild={setAddingChild} setChildOverrides={setChildOverrides}
      inscriptionMode={inscriptionMode} selectedChildren={selectedChildren} setSelectedChildren={setSelectedChildren}
      selChild={selChild} setSelChild={setSelChild} setShowAddChild={setShowAddChild} panelToast={panelToast} />
  );


  const planInputRef = useRef<HTMLInputElement>(null);
  const inscritsRef = useRef<HTMLDivElement>(null);
  const hasScrolledToInscrits = useRef(false);


  // La recherche de famille sert à l'inscription comme à la liste d'attente :
  // une seule saisie, une seule liste filtrée.
  const filteredFamilies = useMemo(() => filtrerFamilles(allFamilies, search), [allFamilies, search]);

  // Libérer une place tenue doit faire réapparaître l'entrée en attente : on
  // demande au panneau de se relire plutôt que de partager son état.
  const [rechargerAttente, setRechargerAttente] = useState(0);

  // Charger le solde avoir quand on sélectionne une famille
  useEffect(() => {
    if (!selFam) return;
    if (avoirSolde[selFam] !== undefined) return;
    getDocs(query(collection(db, "avoirs"), where("familyId", "==", selFam)))
      .then(snap => {
        const total = snap.docs.reduce((s, d) => {
          const a = d.data();
          return s + (a.status === "actif" ? (a.remainingAmount || 0) : 0);
        }, 0);
        setAvoirSolde(prev => ({ ...prev, [selFam]: Math.round(total * 100) / 100 }));
      })
      .catch(() => {});
  }, [selFam]);

  // Charger les rattrapages disponibles pour l'enfant sélectionné
  useEffect(() => {
    if (!selChild) { setChildRattrapages([]); setUseRattrapage(null); return; }
    const today = new Date().toISOString().split("T")[0];
    getDocs(query(collection(db, "rattrapages"), where("childId", "==", selChild), where("status", "==", "pending")))
      .then(snap => {
        const valid = snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter((r: any) => !r.expiryDate || r.expiryDate >= today);
        setChildRattrapages(valid);
      })
      .catch(() => setChildRattrapages([]));
    setUseRattrapage(null);
  }, [selChild]);

  const [selectedChildren, setSelectedChildren] = useState<string[]>([]);
  const [stageMode, setStageMode] = useState<"semaine" | "jour">("semaine");
  const [stageDaysCount, setStageDaysCount] = useState<number>(0);
  // Créneaux de la semaine portant le MÊME TITRE mais appartenant à un autre
  // lot de création : ils ressemblent à ce stage sans en faire partie.
  const [stageJoursAutreLot, setStageJoursAutreLot] = useState<string[]>([]);
  const [stagePayChoice, setStagePayChoice] = useState<"acompte" | "total">("total");
  // Enseignant (moniteur, pas administrateur) : il inscrit, le bureau encaisse.
  // Les choix de règlement lui sont cachés plus bas ; ce garde-fou les remet à
  // zéro s'ils étaient restés cochés, et l'inscription les ignore de toute
  // façon (inscription-enseignant.ts).
  const enseignantSeul = estEnseignantSeul({ isAdmin, isMoniteur });
  // Acompte : par lien de paiement (la famille règle en ligne) ou encaissé au
  // comptoir tout de suite. Dans le second cas l'écriture comptable est faite
  // ici même, par la fonction d'encaissement partagée avec la caisse.
  const [acompteReglement, setAcompteReglement] = useState<"lien" | "sur_place">("lien");
  const [acompteMode, setAcompteMode] = useState("cb_terminal");
  useEffect(() => {
    if (!enseignantSeul) return;
    if (showPay) setShowPay(false);
    if (freeEnroll) setFreeEnroll(false);
    if (preinscription) setPreinscription(false);
    if (prevenirFamille) setPrevenirFamille(false);
    if (inscriptionMode === "annuel") setInscriptionMode("ponctuel");
    if (stagePayChoice !== "total") setStagePayChoice("total");
    if (acompteReglement !== "lien") setAcompteReglement("lien");
  });
  const [acompteRef, setAcompteRef] = useState("");
  const [showAddDays, setShowAddDays] = useState<{ familyId: string; enfants: { childId: string; childName: string }[]; joursRestants: { id: string; date: string; label: string }[]; totalJoursStage: number; joursInscrits: number; stageTitle: string; creneauRef: any } | null>(null);
  const isStage = creneau.activityType === "stage" || creneau.activityType === "stage_journee";

  // ── Email créneau ──
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [progressionSending, setProgressionSending] = useState(false);

  // Charger le nombre réel de jours du stage depuis Firestore (pas allCreneaux qui est limité à la vue)
  useEffect(() => {
    if (!isStage) return;
    const creneauDate = new Date(creneau.date);
    const dow = creneauDate.getDay();
    const mon = new Date(creneauDate); mon.setDate(mon.getDate() - ((dow + 6) % 7));
    const sun = new Date(mon); sun.setDate(sun.getDate() + 6);
    const monStr = mon.toISOString().split("T")[0];
    const sunStr = sun.toISOString().split("T")[0];

    getDocs(query(collection(db, "creneaux"), where("date", ">=", monStr), where("date", "<=", sunStr)))
      .then(snap => {
        const semaine = snap.docs
          .map(d => ({ id: d.id, ...(d.data() as any) }))
          .filter(c => c.activityType === "stage" || c.activityType === "stage_journee");

        // Le compte doit reposer sur la MÊME règle que l'inscription.
        // Il comptait auparavant tous les créneaux du même titre, alors que
        // l'inscription n'en retient que ceux du même lot : le panneau
        // annonçait « 5 jours », en inscrivait 2, et facturait 5. Deux
        // définitions du même stage dans le même écran.
        const duStage = semaine.filter(c => sameStage(c, creneau));
        // Ceux qui portent le même titre sans appartenir au lot : ce sont eux
        // qui manquent à l'appel, et c'est à l'admin de trancher.
        const memeTitreAutreLot = semaine
          // Même titre à un autre horaire : c'est un autre stage (le
          // « Premiers Sabots » de 16 h 30 à côté de celui de 10 h), rien à réunir.
          .filter(c => c.activityTitle === creneau.activityTitle && c.startTime === creneau.startTime && !sameStage(c, creneau))
          .map(c => c.date)
          .sort();

        setStageDaysCount(duStage.length || 1);
        setStageJoursAutreLot(memeTitreAutreLot);
        console.log(
          `📋 Stage "${creneau.activityTitle}" : ${duStage.length} jour(s) dans ce lot` +
          (memeTitreAutreLot.length > 0 ? ` · ${memeTitreAutreLot.length} jour(s) de même titre dans un AUTRE lot (${memeTitreAutreLot.join(", ")})` : "")
        );
      })
      .catch(() => setStageDaysCount(1));
  }, [isStage, creneau.date, creneau.activityTitle]);

  // Lot d'un seul jour avec un prix journée : « ce jour uniquement » d'office.
  useEffect(() => {
    if (isStage && stageDaysCount > 0 && lotUnJourAuPrixJournee(creneau, stageDaysCount)) setStageMode("jour");
  }, [isStage, stageDaysCount, creneau]);

  const enrolled = creneau.enrolled || []; const enrolledIds = enrolled.map((e: any) => e.childId);
  const marqueursBureau = enrolled
    .flatMap(e => typeof (e as any).occupationBureau === "string" ? [(e as any).occupationBureau as string] : []).join(",");
  const [rosterBureau, setRosterBureau] = useState<{ cle: string; noms: Record<string, string> }>({ cle: "", noms: {} });
  const cleBureau = creneau.id + ":" + marqueursBureau;
  useEffect(() => {
    if (!user || (!isAdmin && !isMoniteur) || !marqueursBureau) return;
    const abort = new AbortController();
    const charger = async () => {
      const token = await user.getIdToken();
      if (abort.signal.aborted) return;
      const resultat = await fetch("/api/admin/assistant-planning-inscrits?creneau=" + encodeURIComponent(creneau.id), {
        signal: abort.signal, headers: { Authorization: "Bearer " + token }, cache: "no-store",
      });
      if (!resultat.ok) return;
      const donnees = await resultat.json() as { inscrits: { marqueur: string; nom: string }[] };
      if (!abort.signal.aborted) setRosterBureau({ cle: cleBureau,
        noms: Object.fromEntries(donnees.inscrits.map(i => [i.marqueur, i.nom])),
      });
    };
    void charger().catch(() => {});
    return () => abort.abort();
  }, [cleBureau, creneau.id, isAdmin, isMoniteur, marqueursBureau, user]);
  // Liste des inscrits transmise à la page d'évaluation : elle enchaîne les
  // cavaliers sans repasser par le planning (lib/evaluation-suite).
  const suiteEvaluation = encoderSuite(enrolled.map((e: any) => ({ childId: e.childId, familyId: e.familyId || "", prenom: String(e.childName || "").split(" ")[0] })));

  // ── Cavaliers en quinzaine non attendus cette semaine ────────────────
  // Ils ne sont pas dans `enrolled` — c'est voulu, sinon la feuille d'appel
  // les compterait présents. Mais un créneau où il « manque » quelqu'un sans
  // explication inquiète le moniteur et fait rouvrir le dossier. On les
  // affiche donc en grisé, à partir de leur forfait, comme un rappel : ils
  // existent, ils ne sont simplement pas là aujourd'hui.
  const nonAttendusQuinzaine = useMemo(
    () => cavaliersNonAttendusQuinzaine(allForfaits, creneau, enrolledIds, isStage),
    [allForfaits, creneau.date, creneau.activityTitle, creneau.startTime, enrolledIds.join(","), isStage]); // eslint-disable-line react-hooks/exhaustive-deps

  // À l'ouverture, arriver directement sur la liste des inscrits (une seule
  // fois), sur mobile ET desktop — évite de scroller sous le plan et les notes.
  useEffect(() => {
    if (hasScrolledToInscrits.current) return;
    if (typeof window === "undefined") return;
    if (!inscritsRef.current) return;
    hasScrolledToInscrits.current = true;
    setTimeout(() => inscritsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  }, [enrolled]);

  // Verrou de scroll du fond tant que le panneau est ouvert.
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);
  const spots = creneau.maxPlaces - enrolled.length; const color = typeColors[creneau.activityType] || "#666";
  const priceTTC = (creneau as any).priceTTC || (creneau.priceHT || 0) * (1 + (creneau.tvaTaux ?? 5.5) / 100);
  // Prix affiché dans l'en-tête : pour les stages, utiliser le tarif configuré si dispo
  const displayPrice = useMemo(() => prixAffiche(creneau, isStage, priceTTC, stageDaysCount), [isStage, priceTTC, creneau, stageDaysCount]);
  // ── Place tenue pour une famille en liste d'attente ──────────────────
  // Le hold pose par la notification "une place s'est liberee" reste sur le
  // creneau tant que la famille n'a pas reserve. Si l'admin remplit la place
  // entre-temps, le hold devient une trace fantome : l'espace famille ne
  // l'affiche plus (la dispo reelle est verifiee), mais l'entree de liste
  // d'attente reste bloquee en "notifiee" et ne sera jamais renotifiee.
  // On expose donc une liberation EXPLICITE plutot qu'un nettoyage silencieux.
  const [holdReleasing, setHoldReleasing] = useState(false);
  const holdActif = holdActifDuCreneau(creneau, enrolled);
  const libererHold = () => actions.libererHold(ctxActions(), rappelsActions());

  // ── Test « balade sous le minimum » (petit groupe) ───────────────────
  // Rejoue à la demande la vérification que le cron fait chaque soir à J-2,
  // sur LA date de ce créneau : d'abord une simulation (rien n'est envoyé),
  // puis, après confirmation, l'envoi réel des emails de choix aux familles.
  const [petitGroupeEnCours, setPetitGroupeEnCours] = useState(false);
  const testerPetitGroupe = () => actions.testerPetitGroupe(ctxActions(), rappelsActions());

  // Contexte et rappels des actions (enroll-panel-actions.ts). Fonctions et
  // non constantes : certains états lus ici sont déclarés plus bas.
  const ctxActions = (): ContexteActions => ({
    creneau, families, allFamilies, enrolled, confirmationEnAttente, dateFinSaisonEffective,
    highlightBusy, holdActif, holdReleasing, petitGroupeEnCours,
  });
  const rappelsActions = (): RappelsActions => ({
    panelToast, onRefresh, onUnenroll, setEnvoiConfirmation, setEnrollingSaison, setUnenrollingSaison,
    setJustEnrolled, setInscriptionFaite, setConversion, setSelFam, setSelChild, setSelectedChildren,
    setPreinscription, setShowPay, setSearch, setInscriptionMode, setHighlightBusy, setHoldReleasing,
    setRechargerAttente, setPetitGroupeEnCours,
  });

  // ── Ajout MANUEL en liste d'attente (admin) ──────────────────────────
  // Une famille appelle, le créneau est complet : on l'inscrit en attente
  // sans qu'elle ait à passer par l'espace famille. Même structure de
  // document que l'inscription côté client, pour que l'acceptation et la
  // notification fonctionnent à l'identique.

  const fam = allFamilies.find(f => f.firestoreId === selFam); const children = fam?.children || [];
  const available = cavaliersDisponibles(children, enrolledIds, allCreneaux, creneau);

  // ─── Paramètres inscription depuis Firestore ──────────────────────────────
  const [inscParams, setInscParams] = useState({
    forfait1x: 650, forfait2x: 1100, forfait3x: 1400,
    adhesion1: 60, adhesion2: 40, adhesion3: 20, adhesion4plus: 0,
    licenceMoins18: 25, licencePlus18: 36,
    totalSessionsSaison: 35, dateFinSaison: "2026-06-30",
    assuranceOccasionnelle: 10,
  });

  useEffect(() => {
    getDocs(collection(db, "settings")).then(snap => {
      const inscDoc = snap.docs.find(d => d.id === "inscription");
      if (inscDoc) setInscParams(prev => ({ ...prev, ...inscDoc.data() }));
    }).catch(() => {});
  }, []);

  // Charger TOUS les créneaux de la semaine pour les extra slots (2x/3x semaine)
  // Indépendamment de la vue courante du planning (jour/semaine)
  useEffect(() => {
    const creneauDate = new Date(creneau.date + "T12:00:00");
    const dow = creneauDate.getDay();
    const mon = new Date(creneauDate); mon.setDate(creneauDate.getDate() - ((dow + 6) % 7));
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    const monStr = fmtDate(mon); const sunStr = fmtDate(sun);
    getDocs(query(collection(db, "creneaux"), where("date", ">=", monStr), where("date", "<=", sunStr)))
      .then(snap => {
        setWeekCreneaux(snap.docs.map(d => ({ id: d.id, ...d.data() })) as (Creneau & { id: string })[]);
      })
      .catch(() => setWeekCreneaux(allCreneaux));
  }, [creneau.id, creneau.date]);

  // Calcul forfait annuel avec prorata
  const prixLicence = licenceType === "moins18" ? inscParams.licenceMoins18 : inscParams.licencePlus18;
  // Forfait selon fréquence (sélectionnable)
  const [frequenceCours, setFrequenceCours] = useState<1 | 2 | 3>(1);
  // Une semaine sur deux : cas des gardes alternées. Le cavalier ne vient que
  // la moitié des séances, le forfait est donc calculé sur la moitié du tarif.
  // `semainePaire` dit QUELLES semaines, au sens du numéro ISO de semaine.
  const [quinzaine, setQuinzaine] = useState(false);
  const [semainePaire, setSemainePaire] = useState(true);
  const [extraSlots, setExtraSlots] = useState<string[]>([]); // 2ème + 3ème créneaux pour 2×/3×/sem
  const [extraSlotSearch, setExtraSlotSearch] = useState("");
  // Échelle tarifaire partagée avec l'espace famille, demi-fréquences comprises
  // (une quinzaine vaut 0,5×/semaine). Voir src/lib/forfait-pricing.ts.
  const prixForfaitPlein = (f: number) => tarifPourFrequence(inscParams, f);
  const totalSessionsSaison = inscParams.totalSessionsSaison * frequenceCours;
  const dateFinSaisonRef = inscParams.dateFinSaison;
  const dateFinSaisonEffective = useMemo(() => finSaisonEffective(dateFinSaisonRef, creneau.date), [dateFinSaisonRef, creneau.date]);

  /**
   * Calcule la fin de saison "effective" pour un créneau donné.
   *
   * Une saison court de septembre à juin (fin = 30/06 par convention).
   * - Si le créneau est dans la saison en cours (avant `dateFinSaisonRef`),
   *   on garde la fin de saison de référence définie dans les paramètres.
   * - Si le créneau est postérieur (ex: pré-inscription pour la saison
   *   suivante en septembre), on bascule sur la fin de saison N+1 :
   *   30/06 de l'année qui suit le 1er septembre précédant le créneau.
   *
   * Cela permet de pré-inscrire un cavalier pour la saison suivante au
   * tarif plein, sans avoir à modifier les paramètres globaux.
   */

  // Calculer 2 compteurs depuis Firestore en une seule requête :
  //   - sessionsTotalSaison : nombre de séances générées pour ce cours sur
  //     toute la saison du créneau (du 1er septembre au 30 juin). Sert de
  //     référence pour le prorata.
  //   - sessionsRestantes : nombre de séances entre [start, finSaison].
  //
  // Le prorata = sessionsRestantes / sessionsTotalSaison reflète le ratio
  // entre ce que le cavalier fera réellement et ce qu'il aurait fait en
  // s'inscrivant au début de la saison. Si on l'inscrit au début → 100%.
  //
  // Critères de comptage : même activityTitle + même startTime + même jour de
  // semaine que le créneau cliqué. Pas de filtre moniteur (changements possibles).
  const [sessionsRestantes, setSessionsRestantes] = useState<number>(0);
  const [sessionsTotalSaison, setSessionsTotalSaison] = useState<number>(inscParams.totalSessionsSaison || 35);
  const [loadingSessions, setLoadingSessions] = useState<boolean>(true);
  useEffect(() => {
    let cancelled = false;
    setLoadingSessions(true);
    const computeSessions = async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const creneauDate = new Date(creneau.date);
      creneauDate.setHours(0, 0, 0, 0);
      const start = creneauDate > today ? creneauDate : today;
      const startStr = start.toISOString().split("T")[0];
      const endStr = dateFinSaisonEffective.toISOString().split("T")[0];
      const jourSemaineRef = creneauDate.getDay(); // 0=dim, 1=lun, ... 6=sam

      // Borne basse de la SAISON (1er septembre de l'année où démarre la saison).
      // Saison sept-juin : si dateFinSaisonEffective = 30/06/Y, début saison = 01/09/(Y-1)
      const finYear = dateFinSaisonEffective.getFullYear();
      const debutSaison = new Date(finYear - 1, 8, 1); // mois 8 = septembre
      const debutSaisonStr = debutSaison.toISOString().split("T")[0];

      try {
        // Une seule requête : tous les créneaux de la saison entière.
        // On filtre ensuite côté client pour les 2 compteurs.
        const snap = await getDocs(query(
          collection(db, "creneaux"),
          where("date", ">=", debutSaisonStr),
          where("date", "<=", endStr),
        ));
        let totalSaison = 0;
        let restantes = 0;
        for (const d of snap.docs) {
          const c = d.data() as any;
          if (c.activityTitle !== creneau.activityTitle) continue;
          if (c.startTime !== creneau.startTime) continue;
          const cdow = new Date(c.date + "T12:00:00").getDay();
          if (cdow !== jourSemaineRef) continue;
          totalSaison++;
          if (c.date >= startStr) restantes++;
        }
        if (!cancelled) {
          setSessionsRestantes(restantes);
          // Garde-fou : si aucun créneau trouvé pour la saison, on retombe
          // sur le paramètre statique pour éviter une division par zéro.
          setSessionsTotalSaison(totalSaison > 0 ? totalSaison : (inscParams.totalSessionsSaison || 35));
          setLoadingSessions(false);
        }
      } catch (e) {
        console.error("Erreur calcul sessions", e);
        if (!cancelled) {
          setSessionsRestantes(0);
          setSessionsTotalSaison(inscParams.totalSessionsSaison || 35);
          setLoadingSessions(false);
        }
      }
    };
    computeSessions();
    return () => { cancelled = true; };
  }, [creneau.id, creneau.date, creneau.activityTitle, creneau.startTime, dateFinSaisonEffective, inscParams.totalSessionsSaison]);

  // Prorata = ratio sur la saison REELLE (créneaux générés), plafonné à 100%
  // pour gérer le cas où le cavalier s'inscrit au tout début (start <= debut saison).
  const prorata = Math.min(1, sessionsTotalSaison > 0 ? sessionsRestantes / sessionsTotalSaison : 0);
  // prixForfaitBrut est calculé plus bas, après prixForfaitAnnuel (différentiel).

  // ── Helper : déduire la saison FFE d'une date ──────────────────────
  // La saison FFE va du 1er septembre Y au 30 juin Y+1.
  // - mois >= 8 (sept-déc) → saison Y/Y+1, on retourne Y
  // - mois <= 7 (janv-août) → saison Y-1/Y, on retourne Y-1

  // Adhésion dégressive : compter enfants déjà inscrits en forfait annuel
  // POUR LA MÊME SAISON que le créneau qu'on est en train d'inscrire.
  // Sans ce filtre, le code comptait aussi les forfaits de la saison
  // précédente — donc un 1er enfant d'une nouvelle saison apparaissait
  // comme N+1 si la famille avait des forfaits encore actifs de l'an
  // dernier (non encore passés en 'completed').
  //
  // Source de la saison cible : la date du créneau cliqué.
  // Source de la saison d'un forfait existant : son createdAt à défaut
  // d'un champ dédié (les anciens forfaits n'avaient pas seasonStartYear).
  const rangEnfantFamille = useMemo(() => calculerRangEnfantFamille(fam, allForfaits, selChild, creneau.date), [fam, allForfaits, selChild, creneau.date]);

  // Fréquence (cours/semaine) déjà inscrite pour CET enfant cette saison.
  // Sert à facturer une heure supplémentaire au DIFFÉRENTIEL (dégressivité
  // horaire) plutôt qu'à plein tarif, comme côté famille.
  //
  // Un forfait en quinzaine ne compte que pour MOITIÉ : le cavalier en garde
  // alternée inscrit samedi les semaines paires et mercredi les impaires ne
  // monte qu'une fois par semaine. Le compter 2 le faisait passer au tarif
  // 2×/semaine, et son second forfait était facturé au différentiel 1×→2×.
  const frequenceDejaInscrite = useMemo(() => calculerFrequenceDejaInscrite(fam, allForfaits, selChild, creneau.date), [fam, allForfaits, selChild, creneau.date]);
  // Place restante sous le plafond de 3×/semaine, exprimée en créneaux à
  // cocher : sous rythme quinzaine, chaque créneau ne consomme que 0,5.
  const coefRythme = quinzaine ? 0.5 : 1;
  const placeRestante = Math.max(0, 3 - frequenceDejaInscrite);
  const freqMaxAjoutable = Math.floor(placeRestante / coefRythme);
  // Vrai quand il reste de la place, mais pas assez pour un créneau au rythme
  // choisi : typiquement 0,5 restant alors qu'on demande un créneau hebdo.
  // Le message doit dire quoi faire, pas seulement « c'est plein ».
  const placeInsuffisantePourLeRythme = freqMaxAjoutable === 0 && placeRestante > 0;
  // Le plafond de 3×/semaine doit bloquer l'inscription, pas seulement masquer
  // les boutons : `frequenceCours` garde sa valeur quand on change de cavalier
  // dans le même panneau, et on pouvait valider une fréquence devenue
  // impossible pour le nouvel enfant.
  const frequenceHorsPlafond = inscriptionMode === "annuel"
    && (freqMaxAjoutable === 0 || frequenceCours > freqMaxAjoutable);

  // Prix plein du forfait :
  //  - 1re inscription → tarif plein de la fréquence choisie
  //  - ajout d'heure(s) (frequenceDejaInscrite > 0) → DIFFÉRENTIEL vers la
  //    fréquence cumulée (plafonnée à 3×/sem). Aligné sur l'espace famille.
  const ajoutHeureAdmin = frequenceDejaInscrite > 0;
  // Ce que ce forfait ajoute, en fréquence hebdomadaire équivalente : une
  // quinzaine 1×/sem ajoute 0,5, pas 1. C'est ce qui remplace l'ancien
  // « coefficient 0,5 appliqué au prix » — la moitié est désormais portée par
  // la fréquence elle-même, donc le cumul de deux quinzaines retombe bien sur
  // le tarif 1×/semaine au lieu de grimper vers le 2×/semaine.
  const freqAjouteeAdmin = frequenceCours * coefRythme;
  const freqCumuleeAdmin = Math.min(3, frequenceDejaInscrite + freqAjouteeAdmin);

  // Réduction famille sur le forfait (chargée depuis settings/degressivite)
  const [familyDiscountRules, setFamilyDiscountRules] = useState<{ nth: number; discount: number }[]>([]);
  useEffect(() => {
    getDoc(doc(db, "settings", "degressivite")).then(snap => {
      if (snap.exists() && snap.data().familyDiscount) {
        setFamilyDiscountRules(snap.data().familyDiscount);
      }
    }).catch(() => {});
  }, []);

  // Le prix du forfait annuel vient de calculerForfaitAnnuel, la même fonction
  // que l'espace famille et les devis. Cet écran le recalculait à la main :
  // les deux versions avaient déjà divergé, et la remise saisie à la main
  // n'existait qu'ici. Un tarif annoncé à la famille ne peut pas différer de
  // celui que l'inscription facture.
  const remiseSaisie = remisePctManuel.trim() !== "" && Number.isFinite(Number(remisePctManuel));
  const calculForfait = useMemo(() => calculerForfaitAnnuel({
    frequence: freqAjouteeAdmin,
    sessionsRestantes,
    sessionsTotalSaison,
    rangEnfant: rangEnfantFamille,
    avecAdhesion: adhesion,
    avecLicence: licence,
    licenceMoins18: licenceType === "moins18",
    tarifs: inscParams,
    familyDiscountRules,
    frequenceDejaInscrite,
    remisePersonnaliseePercent: remiseSaisie ? Number(remisePctManuel) : null,
  }), [
    freqAjouteeAdmin, sessionsRestantes, sessionsTotalSaison, rangEnfantFamille,
    adhesion, licence, licenceType, inscParams, familyDiscountRules,
    frequenceDejaInscrite, remiseSaisie, remisePctManuel,
  ]);

  const prixForfaitAnnuel = calculForfait.prixForfaitAnnuelPlein;
  const prixForfaitBrut = calculForfait.prixForfaitBrut;
  const remiseBaremePercent = calculForfait.remiseBaremePercent;
  const familyDiscountPercent = calculForfait.familyDiscountPercent;
  const remiseHorsBareme = calculForfait.remiseHorsBareme;
  const familyDiscountAmount = calculForfait.familyDiscountAmount;
  const prixForfait = calculForfait.prixForfaitNet;
  const prixAdhesionDegressif = calculForfait.prixAdhesion || (
    rangEnfantFamille === 1 ? inscParams.adhesion1 :
    rangEnfantFamille === 2 ? inscParams.adhesion2 :
    rangEnfantFamille === 3 ? inscParams.adhesion3 :
    inscParams.adhesion4plus
  );
  const totalAnnuel = calculForfait.totalAnnuel;

  // Calcul stage : réductions fratrie uniquement sur les enfants inscrits EN MÊME TEMPS
  // Pas de cumul avec les inscriptions passées — une fois encaissé, compteur reset
  const existingStageCount = 0;

  // Barèmes + périodes de vacances (chargés au montage pour applyDiscounts)
  const [discountSettings, setDiscountSettings] = useState<DiscountSettings>({
    familyDiscount: [], multiStageDiscount: [],
  });
  const [vacationPeriods, setVacationPeriods] = useState<VacationPeriod[]>([]);
  useEffect(() => {
    fetchDiscountSettings().then(setDiscountSettings).catch(console.error);
    fetchVacationPeriods().then(setVacationPeriods).catch(console.error);
  }, []);

  // stageLines est calculé async (via applyDiscounts) en période de vacances
  // scolaires, et tombe en fallback sur le prix plein sinon.
  const [stageLines, setStageLines] = useState<any[]>([]);

  useEffect(() => {
    // Tant qu'aucune famille n'est sélectionnée, children peut être un
    // tableau vide recréé au rendu. Ne pas relancer un rendu vide en boucle.
    if (!isStage || selectedChildren.length === 0 || !fam) {
      setStageLines(lignes => lignes.length === 0 ? lignes : []);
      return;
    }

    // Nombre de jours réel du stage
    const nbJoursStage = stageDaysCount || 1;

    // Prix effectif selon mode + tarifs configurés sur le créneau
    const configuredPrices: Record<number, number> = {};
    const cr = creneau as any;
    if (cr.price1day) configuredPrices[1] = cr.price1day;
    if (cr.price2days) configuredPrices[2] = cr.price2days;
    if (cr.price3days) configuredPrices[3] = cr.price3days;
    if (cr.price4days) configuredPrices[4] = cr.price4days;

    const prixStageComplet = priceTTC;
    // Prix d'UN jour = prorata prixComplet / nbJours par défaut. Un tarif jour
    // Mode jour : on facture le PRIX JOUR DÉFINI dans le stage (price1day),
    // brut, sans prorata ni réduction ni plancher. Fallback prorata seulement
    // si price1day n'est pas configuré du tout.
    const prixJourDefini = prixJourStage(creneau, prixStageComplet, nbJoursStage).prix;
    const prixEffectif = stageMode === "jour"
      ? prixJourDefini
      : (configuredPrices[nbJoursStage] && configuredPrices[nbJoursStage] <= prixStageComplet ? configuredPrices[nbJoursStage] : prixStageComplet);

    // En mode JOUR : aucune réduction, aucun plancher. Prix jour brut par enfant.
    if (stageMode === "jour") {
      const lines: any[] = selectedChildren.map((childId) => {
        const child = children.find((c: any) => c.id === childId);
        const fullName = (child as any)?.lastName
          ? `${(child as any).firstName} ${(child as any).lastName}`
          : ((child as any)?.firstName || (child as any)?.name || "");
        return {
          childId,
          childName: fullName,
          prixBase: prixEffectif,
          prixReduit: prixEffectif,
          remiseEuros: 0,
          rang: 0,
          discountPercent: 0,
          discountReasons: [],
          originalPriceTTC: prixEffectif,
        };
      });
      setStageLines(lines);
      return;
    }

    // Calcul async via applyDiscounts
    let cancelled = false;
    (async () => {
      try {
        const lines = await computeStageReductionsAsync({
          selectedChildren,
          children,
          prixBase: prixEffectif,
          familyId: fam.firestoreId,
          stageDate: creneau.date,
          stageType: creneau.activityType,
          creneauId: creneau.id!,
          settings: discountSettings,
          periods: vacationPeriods,
        });
        if (!cancelled) {
          // Adapter childName avec le nom complet si disponible (compat avec l'UI)
          const adjusted = lines.map((l) => {
            const child = children.find((c: any) => c.id === l.childId);
            const fullName = (child as any)?.lastName
              ? `${(child as any).firstName} ${(child as any).lastName}`
              : ((child as any)?.firstName || l.childName);
            return { ...l, childName: fullName };
          });
          setStageLines(adjusted);
        }
      } catch (e) {
        console.error("[EnrollPanel] computeStageReductionsAsync failed, fallback synchrone:", e);
        if (!cancelled) {
          // Fallback en cas d'erreur : ancien comportement (sans cumul)
          setStageLines(computeStageReductions(selectedChildren, children, prixEffectif, existingStageCount));
        }
      }
    })();

    return () => { cancelled = true; };
  }, [isStage, selectedChildren, children, priceTTC, stageMode, stageDaysCount, creneau, fam, discountSettings, vacationPeriods]);

  const stageTotalTTC = stageLines.reduce((s, l) => s + l.prixReduit, 0);
  // L'acompte suit la même règle qu'en ligne (panier-reservation) : un montant
  // fixe par enfant, jamais plus que le total. Cet écran la recalculait pour
  // son compte ; une famille ne peut pas lire un chiffre en ligne et en voir
  // un autre sur sa facture.
  const showAcompte = stageMode === "semaine" && stagePayChoice === "acompte"
    && acompteApplicable(stageLines.length, stageTotalTTC);
  const { acompte: acompteDuStage, solde: soldeDuStage } =
    montantsAcompteStage(stageLines.length, stageTotalTTC);
  const stageAcompte = showAcompte ? acompteDuStage : stageTotalTTC;
  const stageSolde = showAcompte ? soldeDuStage : 0;

  // ─────────────────────────────────────────────────────────────────────
  //  Alerte "créneau complet" après inscription
  // ─────────────────────────────────────────────────────────────────────
  // Demande Nicolas : quand une inscription remplit un stage (ou un cours)
  // au max des places, on affiche un toast warning longue durée qui suggère
  // d'ouvrir un nouveau créneau.
  //
  // Approche : on rafraîchit allCreneaux via onRefresh, puis on relit le
  // créneau impacté dans Firestore pour avoir l'état réel (les onEnroll
  // précédents peuvent avoir skipRefresh:true → allCreneaux pas à jour).
  // Plus fiable que de tenter de calculer enrolled+1 nous-mêmes (cas des
  // conflits horaires, doublons childId, etc. qui font qu'un onEnroll
  // n'incrémente pas toujours le compteur).

  const checkAndAlertIfFull = (creneauIds: string[]) => actions.checkAndAlertIfFull(ctxActions(), rappelsActions(), creneauIds);

  // Ce que l'inscription consulte et remet à zéro, en toutes lettres :
  // voir inscrire-depuis-panneau.ts.
  const handleEnroll = async () => {
    await inscrireDepuisPanneau({
      children, panelToast, acompteMode, acompteRef, acompteReglement,
      adhesion, ajoutHeureAdmin, allCreneaux, annualPayMode, assuranceOccasionnelle,
      checkAndAlertIfFull, compCoaching, compEpreuves, conversion,
      creneau, dateFinSaisonEffective, extraSlots, fam, familyDiscountAmount,
      familyDiscountPercent, freeEnroll, freeReason, freqCumuleeAdmin, frequenceCours,
      frequenceDejaInscrite, inscParams, inscriptionMode, isCompetition, isStage,
      licence, licenceType, onEnroll, onRefresh, payMode,
      payPlan, payments, preinscription, prevenirFamille, priceTTC, prixAdhesionDegressif,
      prixForfait, prixForfaitAnnuel, prixForfaitBrut, prixLicence, prorata, quinzaine,
      rangEnfantFamille, remiseBaremePercent, remiseHorsBareme, remiseMotif, selChild,
      selectedChildren, semainePaire, sessionsRestantes, showAcompte, showPay,
      enseignantSeul,
      stageAcompte, stageLines, stageMode, stageSolde, stageTotalTTC,
      status, totalAnnuel, totalSessionsSaison, useRattrapage, weekCreneaux,
      setAnnualPayMode, setConfirmationEnAttente, setPrenotificationEnAttente, setEditRemise, setEnrolling, setEnvoiConfirmation,
      setExtraSlotSearch, setExtraSlots, setFreeEnroll, setFreeReason, setInscriptionFaite,
      setInscriptionMode, setJustEnrolled, setPreinscription, setRemiseMotif, setRemisePctManuel,
      setSearch, setSelChild, setSelFam, setSelectedChildren, setShowAddDays,
      setShowPay, setUseRattrapage,
    });
  };

  const handleUnenroll = async (childId: string) => {
    setUnenrolling(childId);
    // La notification du premier en liste d'attente (email + hold 24h sur la
    // place) est gérée de manière centralisée dans onUnenroll (planning/page.tsx).
    // Ne PAS renvoyer d'email ici : cela créait un doublon de notification.
    await onUnenroll(creneau.id!, childId);
    setUnenrolling("");
  };

  // ── Email créneau : envoi à toutes les familles inscrites ──

  // ── Fiches de progression (stage) ──────────────────────────────────
  const handlePrintProgressions = () => actions.imprimerProgressions(ctxActions(), rappelsActions());
  const sendProgressionTo = (e: any) => actions.envoyerProgressionA(ctxActions(), rappelsActions(), e);

  // Envoie la fiche de progression (bilan + commentaire ⭐) d'UN enfant à SA famille.
  // Retourne true si envoyé. Réutilisé par l'envoi groupé et le bouton individuel.

  const handleEmailProgressions = async () => {
    if (enrolled.length === 0) return;
    setProgressionSending(true);
    let sent = 0;
    for (const e of enrolled) {
      if ((await sendProgressionTo(e)).ok) sent++;
    }
    panelToast(`Fiches envoyées à ${sent} famille${sent > 1 ? "s" : ""}`, "success");
    setProgressionSending(false);
  };

  // Envoi INDIVIDUEL de la fiche d'un enfant (bouton ✉️ sur sa ligne).
  const [sendingFicheFor, setSendingFicheFor] = useState<string | null>(null);
  const handleSendOneFiche = async (e: any) => {
    if (sendingFicheFor) return;
    setSendingFicheFor(e.childId);
    const res = await sendProgressionTo(e);
    panelToast(
      res.ok ? `Fiche de ${e.childName} envoyée à la famille` : `${e.childName} : ${res.reason || "échec d'envoi"}`,
      res.ok ? "success" : "error"
    );
    setSendingFicheFor(null);
  };

  return (
    <div className="fixed inset-0 bg-black/30 backdrop-blur-sm z-50 flex items-start md:items-center justify-center p-3 pb-6 md:p-4 overflow-y-auto">
      {/* La barre de navigation mobile s'escamote quand cet overlay est monte
          (cf. admin/layout) : plus besoin de reserver 96px en bas, la modale
          peut prendre presque toute la hauteur. dvh plutot que vh pour tenir
          compte de la barre d'URL mobile qui se retracte au defilement. */}
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] md:max-h-[88vh] my-auto flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="flex-1 overflow-auto">
        <div className="p-5 border-b border-blue-500/8" style={{ borderLeftWidth: 4, borderLeftColor: color }}>
          <div className="flex justify-between items-start"><div><div className="font-body text-sm font-semibold" style={{ color }}>{creneau.startTime}–{creneau.endTime}</div><h2 className="font-display text-lg font-bold text-blue-800">{estPromenadeADefinir(creneau as any) ? titreAvecNiveau(creneau as any) : creneau.activityTitle}</h2><div className="font-body text-xs text-slate-500 mt-1">{new Date(creneau.date).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · {creneau.monitor}{displayPrice > 0 ? ` · ${displayPrice.toFixed(2)}€${isStage ? "" : "/séance"}` : ""}</div></div><button type="button" onClick={confirmClose} className="text-slate-500 hover:text-gray-600 bg-transparent border-none cursor-pointer"><X size={20} /></button></div>
          <div className="flex items-center gap-3 mt-3">
            <Badge color={spots > 2 ? "green" : spots > 0 ? "orange" : "red"}>{spots > 0 ? `${spots} place${spots > 1 ? "s" : ""}` : "COMPLET"}</Badge>
            <span className="font-body text-xs text-slate-500">{enrolled.length}/{creneau.maxPlaces}</span>
            {(creneau as any).status === "closed" && <Badge color="gray">Clôturée</Badge>}
            {creneau.activityType === "balade" && (
              <button type="button" disabled={petitGroupeEnCours} onClick={testerPetitGroupe}
                title="Rejoue la vérification que le cron fait chaque soir à J-2 : si les inscrits confirmés sont sous le minimum de l'activité, propose l'envoi des emails de choix (supplément / report / avoir) aux familles."
                className="ml-auto flex items-center gap-1 font-body text-[11px] font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-2.5 py-1.5 rounded-lg cursor-pointer hover:bg-orange-100 disabled:opacity-50">
                {petitGroupeEnCours ? <Loader2 size={11} className="animate-spin" /> : "🌙"} Tester « petit groupe »
              </button>
            )}
          </div>

          <PanneauPedagogie creneau={creneau as any} />
        </div>
        {(creneau as any).status === "closed" && (
          <div className="p-5 bg-gray-50 border-b border-gray-200">
            <p className="font-body text-sm text-slate-600 mb-2">Cette séance est clôturée. Les inscriptions et modifications sont verrouillées.</p>
            <button type="button" onClick={async () => {
              if (!confirm("Réouvrir cette séance ?\n\nLes modifications seront à nouveau possibles.\nLes traces pédagogiques et débits de cartes déjà créés ne seront pas affectés.")) return;
              await updateDoc(doc(db, "creneaux", creneau.id!), { status: "planned" });
              onClose();
            }} className="font-body text-xs text-orange-600 bg-orange-50 px-3 py-1.5 rounded-lg border-none cursor-pointer hover:bg-orange-100">
              Réouvrir la séance
            </button>
          </div>
        )}
        <div ref={inscritsRef} className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-body text-sm font-semibold text-blue-800"><Users size={16} className="inline mr-1"/>Inscrits ({enrolled.length})</h3>
            {enrolled.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={handlePrintProgressions}
                  className="flex items-center gap-1 font-body text-xs text-purple-500 bg-purple-50 px-2.5 py-1.5 rounded-lg border-none cursor-pointer hover:bg-purple-100"
                  title="Imprimer les fiches de progression">
                  <Printer size={12} /> Fiches
                </button>
                <button type="button" onClick={handleEmailProgressions} disabled={progressionSending}
                  className="flex items-center gap-1 font-body text-xs text-green-600 bg-green-50 px-2.5 py-1.5 rounded-lg border-none cursor-pointer hover:bg-green-100 disabled:opacity-50"
                  title="Envoyer les fiches de progression par email">
                  {progressionSending ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} />} Envoyer fiches
                </button>
                <button type="button" onClick={() => setShowEmailForm(!showEmailForm)}
                  className="flex items-center gap-1 font-body text-xs text-blue-500 bg-blue-50 px-2.5 py-1.5 rounded-lg border-none cursor-pointer hover:bg-blue-100">
                  <Mail size={12} /> Email
                </button>
              </div>
            )}
          </div>

          {/* ── Formulaire email créneau ── */}
          <FormulaireEmailCreneau
            creneau={creneau} enrolled={enrolled} families={families}
            panelToast={panelToast} ouvert={showEmailForm}
            onFermer={() => setShowEmailForm(false)} />
          {enrolled.length === 0 ? <p className="font-body text-sm text-slate-500 italic mb-4">Aucun</p> :
          <div className="flex flex-col gap-2 mb-4">{enrolled.map((e: any) => {
            if (typeof e.occupationBureau === "string") {
              const nom = rosterBureau.cle === cleBureau && (isAdmin || isMoniteur)
                ? rosterBureau.noms[e.occupationBureau] : undefined;
              return <div key={e.occupationBureau} className="bg-sand rounded-lg px-3 py-2 font-body text-sm">
                {nom ? <><span className="font-semibold">{nom}</span><span className="ml-2 text-slate-500">Inscription bureau</span></> : "Place retenue par le bureau"}
              </div>;
            }
            // Rouge rien reçu, orange partiellement réglé, vert réglé.
            //
            // Le planning regardait le STATUT de la commande, et rangeait
            // `pending` (créée, jamais payée) avec `partial` (acompte reçu)
            // sous le même « en attente » orange : une famille relancée par
            // lien de paiement, qui n'a rien envoyé, s'affichait comme celle
            // qui avait versé son acompte. La couleur suit maintenant
            // l'argent encaissé — cf. statutPaiementCavalier dans types.ts,
            // partagé avec les trois autres vues.
            const statut = statutPaiementCavalier(e, payments, creneau);
            const enrolledFam = allFamilies.find(f => f.firestoreId === e.familyId);
            const enrolledChild = (enrolledFam?.children || []).find((c: any) => c.id === e.childId);
            const ageInfo = ageCavalier(e, allFamilies);
            const age = ageInfo.label;
            const galop = (enrolledChild as any)?.galopLevel || "—";
            const statusLabel = statut.label;
            const statusColor = statut.point;
            return (
              <div key={e.childId} className="flex flex-wrap items-center justify-between gap-y-1.5 bg-sand rounded-lg px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 flex-1">
                  {/* Point rouge ou orange : un clic ouvre les impayés de la famille. */}
                  {isAdmin && statut.etat !== "regle" && e.familyId ? (
                    <a href={`/admin/paiements?tab=impayes&family=${encodeURIComponent(e.familyId)}`}
                      title={`${statusLabel} — ${statut.detail} · cliquer pour voir les impayés de la famille`}
                      className="flex-shrink-0 p-1.5 -m-1.5 rounded-full hover:bg-red-100" onClick={ev => ev.stopPropagation()}>
                      <span className={`block w-2.5 h-2.5 rounded-full ${statusColor}`}></span>
                    </a>
                  ) : (
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${statusColor}`} title={`${statusLabel} — ${statut.detail}`}></span>
                  )}
                  <a
                    href={
                      isMoniteur && !isAdmin
                        // Moniteur : on va directement à la page progression (pas accès à /admin/cavaliers)
                        ? urlEvaluation({ childId: e.childId, familyId: e.familyId || "", prenom: e.childName || "" }, suiteEvaluation)
                        // Admin : fiche famille complète avec le bon enfant ciblé
                        : `/admin/cavaliers?search=${encodeURIComponent(e.familyName || e.childName)}&showProgression=${e.childId}`
                    }
                    target="_blank" rel="noopener noreferrer"
                    className={`font-body text-sm font-semibold hover:text-blue-500 hover:underline no-underline cursor-pointer truncate ${e.highlight ? "text-slate-900 px-1 rounded" : "text-blue-800"}`}
                    style={e.highlight ? { backgroundColor: "#fef08a", boxShadow: "0 0 0 2px #fef08a" } : undefined}
                    title="Ouvrir la fiche cavalier">
                    {nomActuel(e)}
                  </a>
                  {(() => { const n = offrePassages(creneau as any).length ? passagesDuCavalier(e, creneau.id!, payments as any) : null; return n ? <span className="font-body text-[10px] font-bold text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded-full flex-shrink-0" title="Nombre de passages choisi">🏁 {libellePassages(n)}</span> : null; })()}
                  {age && <span className="font-body text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-full flex-shrink-0">{age}</span>}
                  {!age && ageInfo.ficheSansDate && (
                    <span className="font-body text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-1.5 py-0.5" title="Date de naissance absente de la fiche cavalier — à compléter dans Cavaliers">âge ?</span>
                  )}
                  {galop && galop !== "—" && <span className="font-body text-[10px] font-semibold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-full flex-shrink-0">{galop}</span>}
                  {statusLabel && <span title={statut.detail} className={`font-body text-[10px] px-1.5 py-0.5 rounded-full flex-shrink-0 hidden sm:inline ${statut.etat === "regle" ? "text-green-700 bg-green-50" : statut.etat === "partiel" ? "text-orange-600 bg-orange-50" : "text-red-600 bg-red-50"}`}>{statusLabel}</span>}
                  {(e as any).preinscription && (
                    <span title="Pré-inscription : aucun paiement ni facture n'a été créé"
                      className="font-body text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0 text-indigo-700 bg-indigo-100">
                      ✎ pré-inscrit
                    </span>
                  )}
                  {/* Rythme quinzaine : dit au moniteur que ce cavalier ne
                      revient pas la semaine prochaine, avant qu'il ne le
                      cherche. */}
                  {estQuinzaine(e) && (
                    <span title={expliqueRythme(creneau.date, e)}
                      className="font-body text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0 text-sky-700 bg-sky-100">
                      ⇄ {libelleRythme(e)}
                    </span>
                  )}
                  {/* Place TENUE : inscription provisoire posée le temps d'un
                      paiement en ligne. Elle se libère toute seule à
                      expiration — à ne pas confondre avec une inscription
                      ferme en attente de chèque. */}
                  {(e as any).pending && (e as any).holdUntil && (() => {
                    const fin = new Date((e as any).holdUntil);
                    const expiree = fin.getTime() < Date.now();
                    return (
                      <span
                        title={expiree
                          ? `Place tenue expirée le ${fin.toLocaleString("fr-FR")} — sera libérée au prochain passage automatique`
                          : `Place tenue pendant le paiement, jusqu'à ${fin.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`}
                        className={`font-body text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0 ${
                          expiree ? "text-rose-700 bg-rose-100" : "text-violet-700 bg-violet-100"
                        }`}>
                        {expiree ? "⏳ hold expiré" : "⏳ place tenue"}
                      </span>
                    );
                  })()}
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button type="button" onClick={() => toggleHighlight(e)} disabled={highlightBusy === e.childId}
                    title={e.highlight ? "Retirer le surlignage" : "Surligner"}
                    className={`border-none cursor-pointer px-1.5 py-0.5 rounded text-sm leading-none disabled:opacity-40 ${e.highlight ? "bg-yellow-200 opacity-100" : "bg-transparent opacity-40 hover:opacity-80"}`}>
                    🖍️
                  </button>
                  <a
                    href={urlEvaluation({ childId: e.childId, familyId: e.familyId || "", prenom: e.childName || "" }, suiteEvaluation)}
                    target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-1 font-body text-xs text-purple-500 hover:text-purple-700 bg-transparent no-underline px-2 py-1 rounded hover:bg-purple-50"
                    title={`Progression de ${e.childName}`}>
                    <span>📊</span>
                  </a>
                  <button type="button" onClick={() => handleSendOneFiche(e)} disabled={sendingFicheFor !== null}
                    className="flex items-center gap-1 font-body text-xs text-green-500 hover:text-green-700 bg-transparent border-none cursor-pointer px-2 py-1 rounded hover:bg-green-50 flex-shrink-0 disabled:opacity-40"
                    title={`Envoyer la fiche d'évaluation de ${e.childName} par email à la famille`}>
                    {sendingFicheFor === e.childId ? <Loader2 size={12} className="animate-spin" /> : <span>✉️</span>}
                  </button>
                  {(e as any).preinscription && (
                    <button type="button" onClick={() => convertirPreinscription(e)} disabled={conversion === e.childId}
                      title="Transformer en inscription définitive : le paiement sera créé"
                      className="flex items-center gap-1 font-body text-xs font-semibold text-indigo-600 hover:text-indigo-800 bg-transparent border-none cursor-pointer px-2 py-1 rounded hover:bg-indigo-50 flex-shrink-0 disabled:opacity-40">
                      {conversion === e.childId ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                      <span className="hidden sm:inline">Confirmer</span>
                    </button>
                  )}
                  {(e as any).institutional && (
                    <button type="button" onClick={() => desinscrireSaisonEtablissement(e.childId, e.childName)} disabled={unenrollingSaison === e.childId}
                      title="Inscription établissement : retirer de toutes les séances de la saison de ce cours"
                      className="flex items-center gap-1 font-body text-xs font-semibold text-purple-600 hover:text-purple-800 bg-transparent border-none cursor-pointer px-2 py-1 rounded hover:bg-purple-50 flex-shrink-0 disabled:opacity-40">
                      {unenrollingSaison === e.childId ? <Loader2 size={12} className="animate-spin" /> : <span>🏫</span>}
                      <span className="hidden sm:inline">Retirer de la saison</span>
                    </button>
                  )}
                  {isStage && !(e as any).preinscription && (
                    <button type="button" onClick={() => setChangerGroupePour({ childId: e.childId, childName: e.childName })}
                      title={`Déplacer ${e.childName} vers un autre groupe ou un autre stage, sans perdre l'acompte`}
                      className="flex items-center gap-1 font-body text-xs font-semibold text-blue-500 hover:text-blue-700 bg-transparent border-none cursor-pointer px-2 py-1 rounded hover:bg-blue-50 flex-shrink-0">
                      <span>🔀</span>
                      <span className="hidden sm:inline">Changer de groupe</span>
                    </button>
                  )}
                  {isAdmin && !(e as any).preinscription && (e as any).paymentSource !== "card" && (e as any).paymentSource !== "celeris" && (
                    <button type="button" onClick={() => setMontantPour(e)}
                      title={`Corriger le montant de la commande de ${e.childName} (prélèvements et échéances recalculés)`}
                      className="flex items-center gap-1 font-body text-xs text-amber-600 hover:text-amber-800 bg-transparent border-none cursor-pointer px-2 py-1 rounded hover:bg-amber-50 flex-shrink-0">
                      <span>💶</span>
                    </button>
                  )}
                  <button type="button" onClick={() => handleUnenroll(e.childId)} disabled={unenrolling===e.childId}
                    title={(e as any).institutional ? "Retirer de cette séance seulement" : "Désinscrire"}
                    className="flex items-center gap-1 font-body text-xs text-red-400 hover:text-red-600 bg-transparent border-none cursor-pointer px-2 py-1 rounded hover:bg-red-50 flex-shrink-0">
                    {unenrolling===e.childId ? <Loader2 size={12} className="animate-spin"/> : <Trash2 size={12}/>}
                  </button>
                </div>
              </div>
            );
          })}</div>}

          {/* ── Quinzaine : attendus la semaine prochaine ── */}
          {nonAttendusQuinzaine.length > 0 && (
            <div className="mb-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5">
              <div className="font-body text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Pas attendus cette semaine ({nonAttendusQuinzaine.length})
              </div>
              <div className="mt-1.5 flex flex-col gap-1">
                {nonAttendusQuinzaine.map((f: any) => (
                  <div key={f.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-body text-sm text-slate-400 line-through">{f.childName}</span>
                    <span title={expliqueRythme(creneau.date, f)}
                      className="font-body text-[10px] font-semibold px-1.5 py-0.5 rounded-full text-slate-500 bg-slate-200">
                      ⇄ {libelleRythme(f)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-1.5 font-body text-[11px] text-slate-500">
                Garde alternée : ils reviennent la semaine prochaine. Ce n&apos;est pas une
                absence, ne les comptez pas sur la feuille d&apos;appel.
              </div>
            </div>
          )}

          {/* ── Place tenue pour une famille notifiée ── */}
          {holdActif && (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
              <div className="font-body text-xs font-semibold text-amber-800">
                🔒 Place réservée à {holdActif.childName}
              </div>
              <div className="mt-0.5 font-body text-[11px] text-amber-700">
                Prévenue par email qu&apos;une place s&apos;est libérée, cette famille a jusqu&apos;au{" "}
                {new Date(holdActif.until).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} à{" "}
                {new Date(holdActif.until).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} pour réserver.
                Si vous inscrivez quelqu&apos;un d&apos;autre sur cette place, libérez d&apos;abord la réservation —
                sinon sa demande resterait bloquée et elle ne serait plus jamais renotifiée.
              </div>
              <button type="button" onClick={libererHold} disabled={holdReleasing}
                className="mt-2 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-body text-[11px] font-semibold text-amber-800 cursor-pointer hover:bg-amber-100 disabled:opacity-50">
                {holdReleasing ? <Loader2 size={12} className="animate-spin inline" /> : "Libérer la réservation"}
              </button>
            </div>
          )}

          {/* ── Liste d'attente et ajout manuel quand la séance est pleine ── */}
          <PanneauListeAttente
            creneau={creneau} allCreneaux={allCreneaux} allFamilies={allFamilies}
            spots={spots} enrolled={enrolled}
            selFam={selFam} setSelFam={setSelFam} selChild={selChild} setSelChild={setSelChild}
            search={search} setSearch={setSearch} panelToast={panelToast}
            onClose={onClose} onRefresh={onRefresh}
            filteredFamilies={filteredFamilies}
            setInscriptionFaite={setInscriptionFaite} rechargerToken={rechargerAttente} />

          {/* Promenade « niveau à définir » : niveau retenu, à fixer quand le club inscrit */}
          <ChoixNiveauPromenade creneau={creneau}
            onFixer={(n) => actions.fixerNiveauPromenade(ctxActions(), rappelsActions(), n)} />
          {spots > 0 && (creneau as any).status !== "closed" && (<div className="border-t border-blue-500/8 pt-4"><h3 className="font-body text-sm font-semibold text-blue-800 mb-3"><UserPlus size={16} className="inline mr-1"/>Inscrire</h3><div className="flex flex-col gap-3">
            {/* Créneau sur demande : la formule se choisit ici (rien pour un cours ordinaire) */}
            <ChoixFormuleSurDemande creneau={creneau}
              onChoisir={(id) => actions.choisirFormuleSurDemande(ctxActions(), rappelsActions(), id)}
              onRendre={() => actions.rendreFormuleAuChoix(ctxActions(), rappelsActions())} />
            {enseignantSeul && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 font-body text-xs text-blue-800">
                {CONSIGNE_ENSEIGNANT}
              </div>
            )}
            {/* Recherche famille */}
            <div className="relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>{setSearch(e.target.value);setSelFam("");setSelChild("");setInscriptionFaite(false);}} placeholder="Nom parent, prénom enfant, email..." className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-blue-500/8 font-body text-sm bg-cream focus:border-blue-500 focus:outline-none"/></div>
            <select value={selFam} onChange={e=>{setSelFam(e.target.value);setSelChild("");}} className="w-full px-3 py-2.5 rounded-lg border border-blue-500/8 font-body text-sm bg-cream"><option value="">Famille ({filteredFamilies.length})</option>{filteredFamilies.map(f=>{const n=(f.children||[]).map((c:any)=>c.firstName).join(", ");return<option key={f.firestoreId} value={f.firestoreId}>{f.parentName} {n?`(${n})`:""}</option>})}</select>

            {/* Bouton nouvelle famille */}
            {!selFam && !showNewFamily && (
              <button type="button" onClick={() => setShowNewFamily(true)}
                className="flex items-center gap-1.5 font-body text-xs font-semibold text-green-600 bg-green-50 px-3 py-2 rounded-lg border-none cursor-pointer hover:bg-green-100 self-start">
                <UserPlus size={12} /> Nouvelle famille
              </button>
            )}

            {/* Formulaire création famille inline */}
            {showNewFamily && (
              <FormulaireNouvelleFamille
                panelToast={panelToast}
                onFermer={() => setShowNewFamily(false)}
                onCreee={(famille, premierCavalierId) => {
                  setLocalFamilies(prev => [...prev, famille as any]);
                  setSelFam(famille.firestoreId);
                  setSelChild(premierCavalierId);
                  setShowNewFamily(false);
                  setSearch(famille.parentName || "");
                }} />
            )}
            {fam && !isStage && (
              <div>
                {available.length === 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 mb-2 font-body text-xs text-amber-800">
                    Tous les cavaliers de cette famille sont déjà inscrits sur ce créneau
                    ou occupés au même horaire. Vous pouvez en ajouter un nouveau.
                  </div>
                )}
                {available.length > 1 && (
                  <div className="font-body text-xs font-semibold text-slate-500 mb-2">
                    {inscriptionMode === "annuel"
                      ? "Sélectionner le cavalier"
                      : `Sélectionner les cavaliers ${selectedChildren.length > 1 ? "(un paiement séparé par enfant)" : ""}`}
                  </div>
                )}
                {/* En mode annuel : indication que l'inscription est mono-enfant */}
                {inscriptionMode === "annuel" && fam && available.length > 0 && (
                  <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 mb-2">
                    <div className="font-body text-xs text-blue-700">
                      <span className="font-semibold">Mode annuel :</span> inscription d'un seul cavalier à la fois. Pour inscrire plusieurs enfants, faites-le un par un.
                    </div>
                  </div>
                )}
                <ServicesAInscrire fam={fam} setChildOverrides={setChildOverrides} multiple={inscriptionMode !== "annuel"}
                  selectedChildren={selectedChildren} setSelectedChildren={setSelectedChildren} selChild={selChild} setSelChild={setSelChild} panelToast={panelToast} />
                <div className="flex flex-wrap gap-2">{available.map((c:any) => {
                  const sel = selectedChildren.includes(c.id);
                  return (
                    <button key={c.id} onClick={() => {
                      // En mode annuel : mono-selection (remplace) plutot que multi
                      if (inscriptionMode === "annuel") {
                        setSelectedChildren([c.id]);
                        setSelChild(c.id);
                        return;
                      }
                      if (sel) {
                        // Désélectionner
                        const next = selectedChildren.filter(x => x !== c.id);
                        setSelectedChildren(next);
                        // selChild reflète le premier pour compat avec le reste du code
                        setSelChild(next[0] || "");
                      } else {
                        // Sélectionner
                        const next = [...selectedChildren, c.id];
                        setSelectedChildren(next);
                        if (!selChild) setSelChild(c.id);
                      }
                    }}
                      className={`flex items-center gap-2 px-4 py-2 rounded-lg border font-body text-sm cursor-pointer ${sel ? "bg-blue-500 text-white border-blue-500" : "bg-white text-slate-600 border-gray-200"}`}>
                      {sel ? <Check size={12}/> : <Users size={12}/>} {c.firstName}
                    </button>
                  );
                })}
                  {/* Ajout d'un membre de la famille sans quitter la modale */}
                  <button onClick={() => { setChildDraft({ firstName: "", lastName: fam.children?.[0]?.lastName || nomDeduitDuParent(fam.parentName), birthDate: "", galopLevel: "—" }); setShowAddChild(v => !v); }}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg border border-dashed border-blue-300 bg-blue-50 text-blue-700 font-body text-sm cursor-pointer hover:bg-blue-100">
                    <Plus size={12}/> Ajouter un cavalier
                  </button>
                </div>

                {showAddChild && renderAjoutCavalier(fam)}
              </div>
            )}

            {/* Message explicite si aucun enfant disponible */}
            {fam && children.length > 0 && available.length === 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <div className="font-body text-xs font-semibold text-amber-800 mb-2">
                  Aucun cavalier disponible pour ce créneau
                </div>
                <ul className="font-body text-xs text-amber-700 space-y-1">
                  {children.map((c: any) => {
                    const isEnrolled = enrolledIds.includes(c.id);
                    const conflict = !isEnrolled && allCreneaux.find(other => {
                      if (other.id === creneau.id || other.date !== creneau.date) return false;
                      if (!(other.enrolled || []).some((e: any) => e.childId === c.id)) return false;
                      return creneau.startTime < other.endTime && other.startTime < creneau.endTime;
                    });
                    return (
                      <li key={c.id}>
                        <strong>{c.firstName}</strong>
                        {isEnrolled && <span> — déjà inscrit(e) sur ce créneau</span>}
                        {conflict && <span> — déjà inscrit(e) sur « {(conflict as any).activityTitle} » à {(conflict as any).startTime}</span>}
                        {!isEnrolled && !conflict && <span> — indisponible</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {fam && children.length === 0 && !(fam as any).services?.length && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 font-body text-xs text-red-700">
                Cette famille n'a aucun cavalier enregistré. Ajoutez-en un depuis la fiche famille.
              </div>
            )}

            {/* Stage : sélection multiple d'enfants */}
            {fam && isStage && (
              <div>
                <div className="font-body text-xs font-semibold text-slate-500 mb-2">Sélectionner les enfants (multi-sélection)</div>
                {available.length === 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 mb-2 font-body text-xs text-amber-800">
                    Tous les cavaliers de cette famille sont déjà inscrits sur ce stage
                    ou occupés au même horaire. Vous pouvez en ajouter un nouveau.
                  </div>
                )}
                <ServicesAInscrire fam={fam} setChildOverrides={setChildOverrides} multiple
                  selectedChildren={selectedChildren} setSelectedChildren={setSelectedChildren} selChild={selChild} setSelChild={setSelChild} panelToast={panelToast} />
                <div className="flex flex-wrap gap-2 mb-3">
                  {available.map((c: any) => {
                    const sel = selectedChildren.includes(c.id);
                    return (
                      <button key={c.id} onClick={() => setSelectedChildren(sel ? selectedChildren.filter(x => x !== c.id) : [...selectedChildren, c.id])}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg border font-body text-sm cursor-pointer ${sel ? "bg-green-600 text-white border-green-600" : "bg-white text-slate-600 border-gray-200"}`}>
                        {sel ? <Check size={12}/> : <Users size={12}/>} {c.firstName}
                      </button>
                    );
                  })}
                  <button onClick={() => { setChildDraft({ firstName: "", lastName: fam.children?.[0]?.lastName || nomDeduitDuParent(fam.parentName), birthDate: "", galopLevel: "—" }); setShowAddChild(v => !v); }}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg border border-dashed border-green-400 bg-green-50 text-green-700 font-body text-sm cursor-pointer hover:bg-green-100">
                    <Plus size={12}/> Ajouter un cavalier
                  </button>
                </div>
                {showAddChild && renderAjoutCavalier(fam)}

                {/* Pré-inscription : retenir les places d'un stage à venir
                    (Toussaint, vacances) avant d'ouvrir les paiements. */}
                {!enseignantSeul && <label className={`flex items-start gap-2 mt-3 p-2.5 rounded-lg border cursor-pointer ${
                  preinscription ? "bg-indigo-50 border-indigo-300" : "bg-white border-gray-200"}`}>
                  <input type="checkbox" checked={preinscription}
                    onChange={e => setPreinscription(e.target.checked)}
                    className="mt-0.5 cursor-pointer" />
                  <span className="font-body text-xs text-slate-700 leading-relaxed">
                    <strong>Pré-inscription</strong> — retenir la place sans créer
                    de paiement, de facture ni d'email.
                  </span>
                </label>}

                {/* Récap stage */}
                {selectedChildren.length > 0 && (() => {
                  // Utiliser stageDaysCount chargé depuis Firestore
                  const nbJours = stageDaysCount || 1;

                  return (
                  <div className="bg-green-50 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="font-body text-xs font-semibold text-green-700 uppercase tracking-wider">Récapitulatif stage</div>
                      <Badge color="blue">{stageMode === "semaine" ? `${nbJours} jour${nbJours > 1 ? "s" : ""}` : "1 jour"}</Badge>
                    </div>

                    {/* Des jours du même titre existent mais hors de ce lot :
                        ils ne seront NI inscrits NI facturés. Le dire ici, avant
                        d'inscrire, plutôt que de le découvrir sur le planning. */}
                    {stageJoursAutreLot.length > 0 && (
                      <div className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-2">
                        <div className="font-body text-[11px] text-orange-900 leading-relaxed">
                          <strong>{stageJoursAutreLot.length} autre(s) jour(s) « {creneau.activityTitle} » cette
                          semaine n&apos;appartiennent pas à ce stage</strong> ({stageJoursAutreLot
                            .map(d => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" }))
                            .join(", ")}). Ils ont été créés séparément : l&apos;inscription « semaine complète »
                          ne les prendra pas, et ils ne seront pas facturés.
                        </div>
                        <a href="/admin/diag-stages" target="_blank" rel="noopener noreferrer"
                          className="inline-block mt-1.5 font-body text-[11px] font-semibold text-orange-800 underline">
                          Les réunir sous un même stage →
                        </a>
                      </div>
                    )}
                    {/* Choix semaine ou jour */}
                    {nbJours > 1 && (
                      <div className="flex gap-2">
                        <button onClick={() => setStageMode("semaine")}
                          className={`flex-1 py-2 rounded-lg font-body text-xs font-semibold border cursor-pointer ${stageMode === "semaine" ? "bg-blue-500 text-white border-blue-500" : "bg-white text-slate-600 border-gray-200"}`}>
                          Semaine complète ({nbJours}j)
                        </button>
                        <button onClick={() => setStageMode("jour")}
                          className={`flex-1 py-2 rounded-lg font-body text-xs font-semibold border cursor-pointer ${stageMode === "jour" ? "bg-blue-500 text-white border-blue-500" : "bg-white text-slate-600 border-gray-200"}`}>
                          Ce jour uniquement
                        </button>
                      </div>
                    )}
                    <div className="font-body text-[10px] text-blue-500 bg-blue-50 rounded px-2 py-1">
                      {(() => {
                        // Doit refléter ce qui sera RÉELLEMENT facturé : le tarif
                        // configuré fait foi dès qu'il existe. On retenait avant
                        // le moins cher des deux, d'où un stage annoncé 37,50 €
                        // et facturé 45 €.
                        const { prix: prixJourAff, origine } = prixJourStage(creneau, priceTTC, nbJours);
                        return stageMode === "semaine"
                          ? `${nbJours} jour${nbJours > 1 ? "s" : ""} — ${priceTTC.toFixed(2)}€`
                          : `1 jour sur ${nbJours} — ${prixJourAff.toFixed(2)}€/jour (${origine})`;
                      })()}
                    </div>
                    {existingStageCount > 0 && (
                      <div className="font-body text-[10px] text-orange-500 bg-orange-50 rounded px-2 py-1">
                        {existingStageCount} inscription(s) stage déjà enregistrée(s) pour cette famille — réductions cumulées
                      </div>
                    )}
                    {stageLines.map(l => (
                      <div key={l.childId} className="flex items-center justify-between font-body text-sm">
                        <div className="flex items-center gap-2">
                          <span className="text-blue-800 font-semibold">{l.childName}</span>
                          {l.remiseEuros > 0 && (() => {
                            // Construire un libellé fidèle à la VRAIE cause de la remise.
                            // discountReasons (rempli par computeStageReductionsAsync) contient
                            // p.ex. "(plafond au prix plancher 152€)" ou "2ème enfant famille (-X%)".
                            const reasons: string[] = (l as any).discountReasons || [];
                            const isPlancher = reasons.some(r => r.includes("plancher"));
                            const hasFratrieOrMulti = reasons.some(r => r.includes("enfant famille") || r.includes("stage"));
                            let label: string;
                            if (isPlancher && !hasFratrieOrMulti) {
                              label = "tarif plancher";
                            } else if (hasFratrieOrMulti) {
                              // Reprend les raisons (sans le suffixe plancher éventuel)
                              label = reasons.filter(r => !r.includes("plancher")).join(" + ") || "remise";
                            } else {
                              label = "remise";
                            }
                            return <Badge color="green">-{l.remiseEuros}€ ({label})</Badge>;
                          })()}
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500 line-through text-xs mr-1">{l.prixBase.toFixed(2)}€</span>
                          <span className="font-bold text-blue-500">{l.prixReduit.toFixed(2)}€</span>
                        </div>
                      </div>
                    ))}
                    <div className="pt-2 border-t border-green-200 font-body">
                      <div className="flex items-center justify-between">
                        {/* En mode acompte, 180€ n'est PAS ce qui va être
                            encaissé : le libellé le dit, et la ligne dessous
                            annonce ce qui part maintenant. */}
                        <span className="text-sm font-bold text-blue-800">
                          {showAcompte ? "Total du stage" : "Total à régler"}
                        </span>
                        <span className="text-2xl font-bold text-green-600">{stageTotalTTC.toFixed(2)}€</span>
                      </div>
                      {showAcompte && (
                        <div className="font-body text-xs text-slate-600 mt-1">
                          dont <strong className="text-blue-800">{stageAcompte.toFixed(2)}€</strong>
                          {acompteReglement === "sur_place" ? " encaissés maintenant" : " par lien de paiement"}
                          {" · "}
                          <strong className="text-blue-800">{stageSolde.toFixed(2)}€</strong> au solde J-7
                        </div>
                      )}
                    </div>
                    {!enseignantSeul && stageMode === "semaine" && stageTotalTTC > ACOMPTE_PAR_ENFANT * stageLines.length && (
                      <div className="mt-1">
                        <div className="font-body text-xs font-semibold text-slate-600 mb-1.5">Mode de paiement :</div>
                        <div className="flex gap-2">
                          <button onClick={() => setStagePayChoice("total")}
                            className={`flex-1 py-2 rounded-lg font-body text-xs font-semibold border cursor-pointer ${stagePayChoice === "total" ? "bg-green-600 text-white border-green-600" : "bg-white text-slate-600 border-gray-200"}`}>
                            💶 Paiement total ({stageTotalTTC.toFixed(0)}€)
                          </button>
                          <button onClick={() => setStagePayChoice("acompte")}
                            className={`flex-1 py-2 rounded-lg font-body text-xs font-semibold border cursor-pointer ${stagePayChoice === "acompte" ? "bg-orange-500 text-white border-orange-500" : "bg-white text-slate-600 border-gray-200"}`}>
                            💳 Acompte ({stageAcompte}€ + solde J-7)
                          </button>
                        </div>
                      </div>
                    )}
                    {showAcompte && (
                      <div className="bg-blue-50 rounded-lg p-3 mt-1">
                        <div className="flex justify-between font-body text-xs text-blue-800 mb-1">
                          <span>💳 Acompte ({selectedChildren.length} × {ACOMPTE_PAR_ENFANT}€)</span>
                          <span className="font-bold">{stageAcompte.toFixed(2)}€</span>
                        </div>
                        <div className="flex justify-between font-body text-xs text-slate-500">
                          <span>Solde à régler J-7 avant le stage</span>
                          <span className="font-semibold">{stageSolde.toFixed(2)}€</span>
                        </div>

                        {/* Comment l'acompte est réglé : en ligne par la famille,
                            ou tout de suite au comptoir. */}
                        <div className="mt-2.5 pt-2.5 border-t border-blue-200">
                          <div className="font-body text-xs font-semibold text-slate-600 mb-1.5">Règlement de l&apos;acompte :</div>
                          <div className="flex gap-2">
                            <button onClick={() => setAcompteReglement("lien")}
                              className={`flex-1 py-2 rounded-lg font-body text-xs font-semibold border cursor-pointer ${acompteReglement === "lien" ? "bg-blue-500 text-white border-blue-500" : "bg-white text-slate-600 border-gray-200"}`}>
                              ✉️ Envoyer le lien
                            </button>
                            <button onClick={() => setAcompteReglement("sur_place")}
                              className={`flex-1 py-2 rounded-lg font-body text-xs font-semibold border cursor-pointer ${acompteReglement === "sur_place" ? "bg-green-600 text-white border-green-600" : "bg-white text-slate-600 border-gray-200"}`}>
                              💶 Encaisser maintenant
                            </button>
                          </div>

                          {acompteReglement === "sur_place" && (
                            <div className="mt-2 flex flex-col gap-2">
                              {/* Mêmes moyens qu'à la caisse — les chèques-vacances
                                  sont acceptés par le centre (cf. CGV) et manquaient ici. */}
                              <div className="grid grid-cols-2 gap-2">
                                {([["cb_terminal", "💳 CB"], ["cheque", "📝 Chèque"], ["especes", "💶 Espèces"], ["cheque_vacances", "🎫 Chq. vacances papier"], ["cheque_vacances_connect", "📱 Chq. vacances Connect"], ["bon_cadeau", "🎁 Bon cadeau"]] as const).map(([id, label]) => (
                                  <button key={id} onClick={() => setAcompteMode(id)}
                                    className={`py-1.5 px-2 rounded-lg font-body text-xs font-semibold border cursor-pointer ${acompteMode === id ? "bg-blue-500 text-white border-blue-500" : "bg-white text-slate-600 border-gray-200"}`}>
                                    {label}
                                  </button>
                                ))}
                              </div>
                              {acompteMode === "cheque" && (
                                <input value={acompteRef} onChange={e => setAcompteRef(e.target.value)}
                                  placeholder="N° de chèque (facultatif)"
                                  className="w-full px-3 py-2 rounded-lg border border-gray-200 font-body text-xs bg-white focus:outline-none focus:border-blue-400"/>
                              )}
                              {acompteMode === "bon_cadeau" && (
                                <>
                                  <input value={acompteRef} onChange={e => setAcompteRef(e.target.value.toUpperCase())}
                                    placeholder="Code du bon cadeau (BON-XXXX) — obligatoire"
                                    className="w-full px-3 py-2 rounded-lg border border-emerald-300 font-body text-xs bg-white focus:outline-none focus:border-emerald-500 uppercase"/>
                                  <p className="font-body text-[10px] text-slate-500">Le bon règle l'acompte (crédit déjà payé). S'il ne le couvre pas entièrement, le reste sera demandé avec le solde.</p>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="bg-white rounded-lg p-3">
                      <div className="font-body text-xs text-slate-600 text-center">
                        {showAcompte
                          ? acompteReglement === "sur_place"
                            ? <>L&apos;acompte de {stageAcompte.toFixed(2)}€ sera encaissé maintenant ({libelleModeAcompte(acompteMode)}) et écrit au journal.<br/>Le solde de {stageSolde.toFixed(2)}€ sera demandé automatiquement 7 jours avant le stage.</>
                            : <>Un email avec le lien de paiement pour l&apos;acompte sera envoyé à la famille.<br/>Le solde sera demandé automatiquement 7 jours avant le stage.</>
                          : enseignantSeul
                            ? <>La commande sera ajoutée aux impayés de la famille.<br/>Le bureau s&apos;occupe du règlement.</>
                            : <>La commande sera ajoutée aux impayés.<br/>Encaissement possible depuis <strong>Paiements → Encaisser</strong>.</>
                        }
                      </div>
                    </div>
                  </div>
                  );
                })()}
              </div>
            )}

            {/* Choix du mode d'inscription — COURS réguliers uniquement */}
            {/* ── Mode Compétition : un engagement par épreuve/passage + coaching global ── */}
            {selChild && isCompetition && (() => {
              const totalEngagement = compEpreuves.reduce((s, e) => s + (parseFloat(e.montant) || 0), 0);
              const totalCoaching = parseFloat(compCoaching) || 0;
              return (
              <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 flex flex-col gap-3">
                <div className="font-body text-sm font-semibold text-orange-800">🏆 Compétition — tarifs libres</div>

                <div className="flex flex-col gap-2">
                  <label className="font-body text-xs font-semibold text-slate-600">Épreuves / passages</label>
                  {offrePassages(creneau as any).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {offrePassages(creneau as any).map(o => (
                        <button key={o.n} type="button"
                          onClick={() => setCompEpreuves([{ epreuve: titreAvecPassages(creneau.activityTitle, o.n), montant: String(o.prix) }])}
                          className={`font-body text-xs font-semibold px-3 py-1.5 rounded-lg border cursor-pointer ${compEpreuves.length === 1 && compEpreuves[0].epreuve === titreAvecPassages(creneau.activityTitle, o.n) ? "bg-orange-500 text-white border-orange-500" : "bg-white text-orange-700 border-orange-200 hover:bg-orange-100"}`}>
                          {libellePassages(o.n)} · {o.prix.toFixed(2).replace(".", ",")} €
                        </button>
                      ))}
                    </div>
                  )}
                  {compEpreuves.map((ep, i) => (
                    <div key={i} className="flex gap-2 items-center">
                      <input value={ep.epreuve}
                        onChange={e => setCompEpreuves(prev => prev.map((x, idx) => idx === i ? { ...x, epreuve: e.target.value } : x))}
                        placeholder="Ex: CSO 70cm, Pony Games..."
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-orange-200 font-body text-sm bg-white focus:outline-none focus:border-orange-400" />
                      <input type="number" min="0" step="0.50" value={ep.montant}
                        onChange={e => setCompEpreuves(prev => prev.map((x, idx) => idx === i ? { ...x, montant: e.target.value } : x))}
                        placeholder="€"
                        className="w-20 shrink-0 px-2 py-2 rounded-lg border border-orange-200 font-body text-sm bg-white focus:outline-none focus:border-orange-400" />
                      <button onClick={() => setCompEpreuves(prev => prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev)}
                        disabled={compEpreuves.length === 1}
                        className="px-1 text-slate-300 hover:text-red-500 disabled:opacity-30 disabled:cursor-not-allowed shrink-0" title="Retirer cette épreuve">
                        <X size={16} />
                      </button>
                    </div>
                  ))}
                  <button onClick={() => setCompEpreuves(prev => [...prev, { epreuve: "", montant: "" }])}
                    className="self-start font-body text-xs text-orange-700 font-semibold inline-flex items-center gap-1 hover:underline">
                    <Plus size={13} /> épreuve
                  </button>
                  <div className="font-body text-[10px] text-slate-400">Un engagement par passage. Le cavalier reste inscrit une seule fois au créneau.</div>
                </div>

                <div>
                  <label className="font-body text-xs font-semibold text-slate-600 block mb-1">Coaching (€)</label>
                  <input type="number" min="0" step="0.50" value={compCoaching} onChange={e => setCompCoaching(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 rounded-lg border border-orange-200 font-body text-sm bg-white focus:outline-none focus:border-orange-400" />
                  <div className="font-body text-[10px] text-slate-400 mt-0.5">Accompagnement moniteur (global, une seule fois)</div>
                </div>

                {(totalEngagement > 0 || totalCoaching > 0) && (
                  <div className="bg-white rounded-lg px-3 py-2 border border-orange-100">
                    <div className="font-body text-xs text-slate-600 mb-1">Récapitulatif :</div>
                    {compEpreuves.filter(e => (parseFloat(e.montant) || 0) > 0).map((e, i) => (
                      <div key={i} className="font-body text-xs text-slate-700">Engagement{e.epreuve ? ` — ${e.epreuve}` : ""} : <strong>{(parseFloat(e.montant) || 0).toFixed(2)}€</strong></div>
                    ))}
                    {totalCoaching > 0 && <div className="font-body text-xs text-slate-700">Coaching : <strong>{totalCoaching.toFixed(2)}€</strong></div>}
                    <div className="font-body text-sm font-bold text-orange-700 mt-1">
                      Total : {(totalEngagement + totalCoaching).toFixed(2)}€
                    </div>
                  </div>
                )}
                {!enseignantSeul && <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={showPay} onChange={e => setShowPay(e.target.checked)} className="accent-orange-500 w-4 h-4" />
                  <span className="font-body text-sm text-orange-800 font-semibold">Encaisser maintenant</span>
                </label>}
                {!showPay && <div className="font-body text-[11px] text-orange-700">Non coché : l'engagement part dans les impayés, à régler plus tard.</div>}
                {showPay && <div className="flex flex-wrap gap-1.5">{payModes.filter(m => m.id !== "carte" && m.id !== "avoir").map(m =>
                  <button key={m.id} onClick={() => setPayMode(m.id)}
                    className={`px-3 py-1.5 rounded-lg border font-body text-[11px] font-medium cursor-pointer ${payMode === m.id ? "bg-orange-500 text-white border-orange-500" : "bg-white text-slate-600 border-gray-200"}`}>
                    {m.icon} {m.label}
                  </button>
                )}</div>}
              </div>
              );
            })()}

            {selChild && !isStage && !isCompetition && (() => {
              const isCours = typeCarteDuCreneau(creneau.activityType) === "cours" || estCoursParticulier(creneau as any);
              const isBalade = ["balade","promenade","ponyride"].includes(creneau.activityType);
              // SlotKey du créneau courant pour vérification précise du forfait
              const currentSlotKey = `${creneau.activityTitle} — ${new Date(creneau.date).toLocaleDateString("fr-FR", { weekday: "long" })} ${creneau.startTime}`;
              // Forfait actif pour CE créneau précis ?
              const hasForfaitPourCeCreneau = allForfaits.some((f: any) => {
                if (f.childId !== selChild || !isForfaitActif(f.status)) return false;
                const ft = f.activityType || "cours";
                const typeMatch = ft === "all" || (ft === "cours" && isCours) || (ft === "balade" && isBalade);
                if (!typeMatch) return false;
                // Si slotKey défini, doit correspondre exactement
                if (f.slotKey && f.slotKey !== currentSlotKey) return false;
                return true;
              });
              // Détecter une carte active compatible pour cet enfant (seulement si pas de forfait actif)
              const carteActive = hasForfaitPourCeCreneau ? null : allCartes.find((c: any) => {
                if (c.status !== "active" || (c.remainingSessions || 0) <= 0) return false;
                if (c.dateFin && new Date(c.dateFin) < new Date()) return false;
                if (c.familiale) {
                  if (c.familyId !== fam?.firestoreId) return false;
                } else {
                  if (c.childId !== selChild) return false;
                }
                // Règle unique du type de carte (lib/cartes-seances).
                return typeCarteCouvre(c.activityType, creneau as any);
              });
              return isCours ? (
              <div className="bg-sand rounded-xl p-4 space-y-3">
                <div className="font-body text-xs font-semibold text-slate-600 uppercase tracking-wider">Type d'inscription</div>

                {/* Bannière carte active */}
                {carteActive && (
                  <div className="bg-gold-50 border border-gold-300 rounded-xl p-3 flex items-center gap-3">
                    <span className="text-2xl">🎟️</span>
                    <div className="flex-1 min-w-0">
                      <div className="font-body text-sm font-bold text-gold-700">Carte de séances disponible</div>
                      <div className="font-body text-xs text-gold-600">
                        {carteActive.remainingSessions} séance{carteActive.remainingSessions > 1 ? "s" : ""} restante{carteActive.remainingSessions > 1 ? "s" : ""} · {libelleTypeCarte(carteActive.activityType)}
                        {carteActive.dateFin ? ` · valide jusqu'au ${new Date(carteActive.dateFin).toLocaleDateString("fr-FR", { day:"numeric", month:"short", year:"numeric" })}` : ""}
                      </div>
                      <div className="font-body text-[10px] text-gold-500 mt-0.5">La séance sera débitée à la confirmation de présence au montoir.</div>
                    </div>
                  </div>
                )}

                <div className={`grid gap-2 ${estSurDemande(creneau) || enseignantSeul ? "grid-cols-1" : "grid-cols-2"}`}>
                  <button onClick={() => setInscriptionMode("ponctuel")}
                    className={`p-3 rounded-lg border-2 text-left cursor-pointer transition-all ${inscriptionMode === "ponctuel" ? "border-gold-400 bg-gold-50" : "border-gray-200 bg-white"}`}>
                    <div className="font-body text-sm font-semibold text-blue-800">Séance ponctuelle</div>
                    {carteActive ? (
                      <>
                        <div className="font-body text-xs text-gold-600 mt-0.5">Débit sur la carte 🎟️</div>
                        <div className="font-body text-lg font-bold text-gold-500 mt-1">0€</div>
                      </>
                    ) : (
                      <>
                        <div className="font-body text-xs text-slate-500 mt-0.5">Paiement à l'unité</div>
                        {priceTTC > 0 && <div className="font-body text-lg font-bold text-blue-500 mt-1">{priceTTC.toFixed(2)}€</div>}
                      </>
                    )}
                  </button>
                  {/* Pas de forfait à l'année sur un créneau sur demande */}
                  {!estSurDemande(creneau) && !enseignantSeul && <button onClick={() => {
                    setInscriptionMode("annuel");
                    // Le mode annuel ne supporte qu'un enfant à la fois : on garde le premier sélectionné
                    if (selectedChildren.length > 1) {
                      const first = selectedChildren[0];
                      setSelectedChildren([first]);
                      setSelChild(first);
                    }
                  }}
                    className={`p-3 rounded-lg border-2 text-left cursor-pointer transition-all ${inscriptionMode === "annuel" ? "border-green-500 bg-green-50" : "border-gray-200 bg-white"}`}>
                    <div className="font-body text-sm font-semibold text-green-700">Forfait à l'année</div>
                    {loadingSessions ? (
                      <div className="font-body text-xs text-slate-400 mt-0.5 italic">Calcul des séances restantes…</div>
                    ) : (
                      <>
                        <div className="font-body text-xs text-slate-500 mt-0.5">{sessionsRestantes} séances restantes × {frequenceCours}× ({sessionsRestantes * frequenceCours} total)</div>
                        <div className="font-body text-lg font-bold text-green-600 mt-1">{totalAnnuel.toFixed(2)}€</div>
                        {prorata < 1 && <div className="font-body text-[10px] text-orange-500 mt-0.5">Prorata : {Math.round(prorata * 100)}% du tarif annuel</div>}
                      </>
                    )}
                  </button>}
                </div>

                {/* Inscription Établissement : disponible même sans prix de séance.
                    L'enfant est inscrit au suivi péda, l'établissement est facturé
                    à part (forfait). Ne compte PAS comme séance offerte. */}
                {!enseignantSeul && inscriptionMode === "ponctuel" && !showPay && !useRattrapage && (
                  <div className="bg-purple-50 border border-purple-200 rounded-lg p-3 mb-2">
                    {freeEnroll && freeReason === "Établissement" ? (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-body text-xs font-semibold text-purple-700">🏫 Inscription établissement — aucune facture aux parents</span>
                          <button onClick={() => { setFreeEnroll(false); setFreeReason("Rattrapage"); }}
                            className="font-body text-[10px] text-slate-500 bg-transparent border-none cursor-pointer underline">Annuler</button>
                        </div>
                        {/* Inscrire sur toute la saison récurrente, sans facturation */}
                        {/* Inscrire sur toute la saison récurrente, sans facturation.
                            Marche pour tous les cavaliers sélectionnés (multi). */}
                        {selectedChildren.length > 0 && selFam && (() => {
                          const fam = families.find((f: any) => f.firestoreId === selFam);
                          if (!fam) return null;
                          const cavaliers = selectedChildren.map((cid: string) => {
                            const c: any = (fam.children || []).find((x: any) => x.id === cid);
                            return c ? { id: cid, name: `${c.firstName}${c.lastName ? " " + c.lastName : ""}` } : null;
                          }).filter(Boolean) as { id: string; name: string }[];
                          return (
                            <button onClick={async () => {
                              for (const cav of cavaliers) {
                                await inscrireSaisonEtablissement(cav.id, cav.name, fam.firestoreId, fam.parentName || "—");
                              }
                            }}
                              disabled={enrollingSaison}
                              className="w-full flex items-center justify-center gap-1.5 font-body text-xs font-semibold text-white bg-purple-500 hover:bg-purple-600 rounded-lg px-3 py-2 cursor-pointer border-none disabled:opacity-50">
                              {enrollingSaison ? "Inscription en cours…" : `📅 Inscrire ${cavaliers.length > 1 ? `les ${cavaliers.length} cavaliers` : "sur toute la saison"} (créneaux récurrents)`}
                            </button>
                          );
                        })()}
                        <p className="font-body text-[10px] text-purple-400">
                          « Inscrire » ci-dessous = cette séance seulement. Le bouton ci-dessus = toutes les séances récurrentes de la saison.
                        </p>
                      </div>
                    ) : (
                      <button onClick={() => { setFreeEnroll(true); setFreeReason("Établissement"); setShowPay(false); }}
                        className="w-full flex items-center justify-center gap-1.5 font-body text-xs font-semibold text-purple-700 bg-white border border-purple-200 rounded-lg px-3 py-2 cursor-pointer hover:bg-purple-50">
                        🏫 Inscrire pour un établissement (collège, hôpital…)
                      </button>
                    )}
                  </div>
                )}

                {/* Mode ponctuel */}
                {/* Pre-inscription : poser le cavalier sans rien declencher.
                    Presentee AVANT le bloc paiement, qu'elle escamote — sinon
                    on propose d'encaisser quelque chose qui n'existe pas. */}
                {!enseignantSeul && <label className={`flex items-start gap-2 mb-3 p-2.5 rounded-lg border cursor-pointer ${
                  preinscription ? "bg-indigo-50 border-indigo-300" : "bg-white border-gray-200"}`}>
                  <input type="checkbox" checked={preinscription}
                    onChange={e => setPreinscription(e.target.checked)}
                    className="mt-0.5 cursor-pointer" />
                  <span className="font-body text-xs text-slate-700 leading-relaxed">
                    <strong>Pré-inscription</strong> — retenir la place sans créer
                    de paiement, de facture ni d&apos;email. À transformer en
                    inscription définitive plus tard.
                  </span>
                </label>}

                {!preinscription && inscriptionMode === "ponctuel" && priceTTC > 0 && !(freeEnroll && freeReason === "Établissement") && (
                  <div className="bg-white rounded-lg p-3">
                    {carteActive ? (
                      <div className="font-body text-xs text-gold-600 bg-gold-50 rounded-lg px-3 py-2">
                        🎟️ La carte sera débitée automatiquement à la clôture du montoir si l'enfant est présent. Aucun paiement à encaisser maintenant.
                      </div>
                    ) : freeEnroll ? (
                      <div className="bg-green-50 rounded-lg px-3 py-2">
                        <div className="font-body text-sm font-semibold text-green-700">🎁 Inscription offerte</div>
                        <div className="font-body text-[10px] text-green-600 mt-0.5">Un paiement à 0€ sera créé avec le motif ci-dessous (traçabilité).</div>
                        <div className="mt-2">
                          <label className="font-body text-[10px] font-semibold text-green-800 block mb-1">Motif</label>
                          <select value={freeReason} onChange={e => setFreeReason(e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-green-200 font-body text-xs bg-white focus:border-green-500 focus:outline-none cursor-pointer">
                            {MOTIFS_OFFERT.map(m => (
                              <option key={m.value} value={m.value}>{m.label}</option>
                            ))}
                          </select>
                        </div>
                        <button onClick={() => setFreeEnroll(false)} className="font-body text-[10px] text-slate-500 mt-2 bg-transparent border-none cursor-pointer underline">Annuler</button>
                      </div>
                    ) : (
                      <>
                        <label className={enseignantSeul ? "hidden" : "flex items-center gap-2 cursor-pointer"}>
                          <input type="checkbox" checked={showPay} onChange={e => { setShowPay(e.target.checked); setFreeEnroll(false); }} className="accent-blue-500 w-4 h-4"/>
                          {/* Le montant annoncé est celui qui sera réellement encaissé :
                              une seule ligne au journal pour tous les cavaliers cochés.
                              Afficher le prix unitaire faisait croire que seul le
                              premier enfant serait réglé. */}
                          <span className="font-body text-sm text-blue-800 font-semibold">
                            Encaisser maintenant ({(priceTTC * Math.max(1, selectedChildren.length)).toFixed(2)}€)
                            {selectedChildren.length > 1 && (
                              <span className="font-normal text-slate-500"> — {selectedChildren.length} × {priceTTC.toFixed(2)}€</span>
                            )}
                          </span>
                        </label>
                        <div className="font-body text-[10px] text-slate-500 mt-1 ml-6">
                          {showPay ? "Le paiement sera enregistré immédiatement dans le journal." : "La prestation sera ajoutée aux impayés de la famille."}
                        </div>
                        {showPay && <div className="flex flex-wrap gap-1.5 mt-2">{payModes.filter(m => m.id !== "carte").map(m=>{
                          const isAvoir = m.id === "avoir";
                          const solde = isAvoir ? (avoirSolde[selFam] || 0) : 0;
                          const disabled = isAvoir && solde <= 0;
                          return <button key={m.id} onClick={()=>!disabled && setPayMode(m.id)} disabled={disabled} className={`px-3 py-1.5 rounded-lg border font-body text-[11px] font-medium cursor-pointer ${disabled ? "opacity-40 cursor-not-allowed bg-gray-50 text-gray-400 border-gray-200" : payMode===m.id?"bg-blue-500 text-white border-blue-500":"bg-white text-slate-600 border-gray-200"}`}>{m.icon} {m.label}{isAvoir && solde > 0 ? ` (${solde.toFixed(0)}€)` : ""}</button>;
                        })}</div>}
                        {!showPay && !freeEnroll && (
                          <div className="mt-2 ml-6 flex flex-col gap-1.5">
                            {/* ── Avoir disponible : raccourci d'utilisation ─────
                                L'avoir n'apparaissait que dans la liste des modes
                                d'encaissement, donc invisible si l'admin ne cochait
                                pas "Encaisser maintenant". Or l'avoir EST l'argent
                                de la famille — il devrait être proposé en évidence
                                dès qu'il existe. Le clic active automatiquement le
                                mode encaissement + sélectionne 'avoir', réutilisant
                                toute la mécanique existante. */}
                            {!enseignantSeul && (avoirSolde[selFam] || 0) > 0 && !useRattrapage && (
                              <div className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                                <div className="font-body text-xs font-semibold text-blue-700">💰 Avoir disponible : {(avoirSolde[selFam] || 0).toFixed(2)}€</div>
                                <button
                                  onClick={() => { setShowPay(true); setPayMode("avoir"); setFreeEnroll(false); }}
                                  className="flex items-center justify-between w-full mt-1.5 px-2 py-1.5 rounded bg-white border border-blue-100 font-body text-[10px] text-blue-700 cursor-pointer hover:bg-blue-50 text-left"
                                >
                                  <span>Déduire de l'avoir famille</span>
                                  <span className="text-blue-500 font-semibold ml-2">Utiliser →</span>
                                </button>
                              </div>
                            )}
                            {childRattrapages.length > 0 && !useRattrapage && (
                              <div className="bg-purple-50 border border-purple-200 rounded-lg px-3 py-2">
                                <div className="font-body text-xs font-semibold text-purple-700">🔄 {childRattrapages.length} rattrapage{childRattrapages.length > 1 ? "s" : ""} disponible{childRattrapages.length > 1 ? "s" : ""}</div>
                                <div className="flex flex-col gap-1 mt-1.5">
                                  {childRattrapages.map((r: any) => (
                                    <button key={r.id} onClick={() => { setUseRattrapage(r.id); setShowPay(false); setFreeEnroll(false); }}
                                      className="flex items-center justify-between px-2 py-1.5 rounded bg-white border border-purple-100 font-body text-[10px] text-purple-700 cursor-pointer hover:bg-purple-50 text-left">
                                      <span>Absent le {new Date(r.sourceDate).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} — {r.sourceActivity}</span>
                                      <span className="text-purple-500 font-semibold ml-2">Utiliser →</span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                            {useRattrapage && (
                              <div className="bg-purple-50 border border-purple-200 rounded-lg px-3 py-2">
                                <div className="font-body text-sm font-semibold text-purple-700">🔄 Rattrapage sélectionné</div>
                                <div className="font-body text-[10px] text-purple-600 mt-0.5">
                                  {(() => { const r = childRattrapages.find((x: any) => x.id === useRattrapage); return r ? `Absence du ${new Date(r.sourceDate).toLocaleDateString("fr-FR")} — ${r.sourceActivity}` : ""; })()}
                                </div>
                                <div className="font-body text-[10px] text-green-600 mt-0.5">Aucun paiement ne sera créé.</div>
                                <button onClick={() => setUseRattrapage(null)} className="font-body text-[10px] text-slate-500 mt-1 bg-transparent border-none cursor-pointer underline">Annuler</button>
                              </div>
                            )}
                            {!useRattrapage && !enseignantSeul && (
                              <button onClick={() => { setFreeEnroll(true); setShowPay(false); }}
                                className="flex items-center justify-center gap-1.5 font-body text-xs font-semibold text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2 cursor-pointer hover:bg-green-100">
                                🎁 Inscrire sans facturation (offert / établissement)
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Mode annuel */}
                {inscriptionMode === "annuel" && preinscription && (
                  <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3">
                    <div className="font-body text-xs font-semibold text-indigo-800">
                      Pré-inscription à l&apos;année
                    </div>
                    <div className="mt-1 font-body text-[11px] text-indigo-700 leading-relaxed">
                      La place est retenue sur ce créneau. Aucun forfait, aucun
                      échéancier et aucune facture ne sont créés — le tarif sera
                      calculé au moment où vous confirmerez l&apos;inscription.
                    </div>
                  </div>
                )}
                {inscriptionMode === "annuel" && !preinscription && (
                  <div className="bg-white rounded-lg p-3 space-y-3">
                    <div className="font-body text-xs font-semibold text-green-600 uppercase tracking-wider">Détail du forfait</div>

                    {/* Une semaine sur deux — gardes alternées */}
                    <label className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer ${
                      quinzaine ? "bg-sky-50 border-sky-300" : "bg-white border-gray-200"}`}>
                      <input type="checkbox" checked={quinzaine}
                        onChange={e => setQuinzaine(e.target.checked)}
                        className="mt-0.5 cursor-pointer" />
                      <span className="font-body text-xs text-slate-700 leading-relaxed">
                        <strong>Une semaine sur deux</strong> — garde alternée. Moitié
                        des séances, donc moitié du tarif.
                      </span>
                    </label>
                    {quinzaine && (
                      <div className="flex gap-2">
                        {([[true, "Semaines paires"], [false, "Semaines impaires"]] as const).map(([v, label]) => (
                          <button key={label} onClick={() => setSemainePaire(v)}
                            className={`flex-1 py-2 rounded-lg font-body text-xs font-semibold border cursor-pointer ${
                              semainePaire === v ? "bg-sky-600 text-white border-sky-600" : "bg-white text-slate-600 border-gray-200"}`}>
                            {label}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Fréquence hebdomadaire */}
                    <div>
                      <div className="font-body text-xs text-slate-500 mb-2">
                        {ajoutHeureAdmin ? "Heures à ajouter par semaine" : "Fréquence hebdomadaire"}
                      </div>
                      {ajoutHeureAdmin && (
                        <div className="mb-2 p-2 bg-green-50 border border-green-200 rounded-lg">
                          <p className="font-body text-[11px] text-green-700">
                            🏇 Déjà <strong>{formatFrequence(frequenceDejaInscrite)}×/sem</strong> cette saison — heures ajoutées au <strong>tarif dégressif</strong> (différentiel), pas à plein tarif.
                          </p>
                        </div>
                      )}
                      {freqMaxAjoutable === 0 ? (
                        <div className="p-2 bg-amber-50 border border-amber-200 rounded-lg font-body text-xs text-amber-800">
                          {placeInsuffisantePourLeRythme
                            ? <>Il ne reste que <strong>{formatFrequence(placeRestante)}×/sem</strong> sous le plafond de 3×/sem. Cochez « une semaine sur deux » ci-dessous pour ajouter un créneau à mi-temps.</>
                            : <>Déjà au maximum (3×/sem) cette saison.</>}
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          {([1, 2, 3] as const).filter(f => f <= freqMaxAjoutable).map(f => {
                            // Même échelle que le calcul réel : la quinzaine
                            // divise la fréquence ajoutée, pas le prix final.
                            const fEquiv = f * coefRythme;
                            const prixF = Math.round(ajoutHeureAdmin
                              ? Math.max(0, prixForfaitPlein(Math.min(3, frequenceDejaInscrite + fEquiv)) - prixForfaitPlein(frequenceDejaInscrite))
                              : prixForfaitPlein(fEquiv));
                            return (
                            <button key={f} onClick={() => { setFrequenceCours(f); setExtraSlots([]); setExtraSlotSearch(""); }}
                              className={`flex-1 py-2 rounded-lg border font-body text-sm font-semibold cursor-pointer transition-all ${frequenceCours === f ? "border-green-500 bg-green-50 text-green-700" : "border-gray-200 bg-white text-slate-500"}`}>
                              {ajoutHeureAdmin ? `+${f}×/sem` : `${f}×/sem`}
                              <div className="font-body text-[10px] font-normal mt-0.5">{prixF}€/an</div>
                            </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Créneaux supplémentaires si 2×/sem ou 3×/sem */}
                    {frequenceCours >= 2 && (() => {
                      const creneauDow = new Date(creneau.date + "T12:00:00").getDay();
                      const creneauKey = `${creneauDow}-${creneau.startTime}-${creneau.activityTitle}-${creneau.monitor || ""}`;
                      // Tous les créneaux de la semaine sauf stages et le créneau principal
                      // Utiliser weekCreneaux (toute la semaine) et non allCreneaux (vue courante seulement)
                      const autresSlots = weekCreneaux.filter(c =>
                        c.activityType !== "stage" &&
                        c.activityType !== "stage_journee" &&
                        c.id !== creneau.id
                      );
                      const uniqueSlots = [...new Map(autresSlots.map(c => {
                        const dow = new Date(c.date + "T12:00:00").getDay();
                        const key = `${dow}-${c.startTime}-${c.activityTitle}-${c.monitor || ""}`;
                        return [key, { key, dow, startTime: c.startTime, endTime: c.endTime, activityTitle: c.activityTitle, activityId: c.activityId, monitor: c.monitor || "", label: `${["Dim","Lun","Mar","Mer","Jeu","Ven","Sam"][dow]} ${c.startTime}` }];
                      })).values()].filter(s => s.key !== creneauKey); // Exclure le créneau principal

                      // Filtrer par recherche
                      const searchFiltered = extraSlotSearch.trim()
                        ? uniqueSlots.filter(s =>
                            s.activityTitle.toLowerCase().includes(extraSlotSearch.toLowerCase()) ||
                            s.label.toLowerCase().includes(extraSlotSearch.toLowerCase())
                          )
                        : uniqueSlots;

                      const maxExtra = frequenceCours - 1; // 1 extra pour 2×, 2 extras pour 3×

                      const toggleExtraSlot = (key: string) => {
                        setExtraSlots(prev => {
                          if (prev.includes(key)) return prev.filter(k => k !== key);
                          if (prev.length >= maxExtra) return prev;
                          return [...prev, key];
                        });
                      };

                      return (
                        <div>
                          <div className="font-body text-xs text-slate-500 mb-2">
                            {frequenceCours === 2 ? "2ème" : "2ème et 3ème"} créneau hebdomadaire <span className="text-red-500">*</span>
                            {extraSlots.length > 0 && <span className="text-green-600 ml-1">({extraSlots.length}/{maxExtra})</span>}
                          </div>

                          {/* Barre de recherche */}
                          <div className="relative mb-2">
                            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-300" />
                            <input value={extraSlotSearch} onChange={e => setExtraSlotSearch(e.target.value)}
                              placeholder="Rechercher cours, jour, horaire..."
                              className="w-full pl-7 pr-3 py-1.5 rounded-lg border border-gray-200 font-body text-xs bg-white focus:border-blue-400 focus:outline-none" />
                          </div>

                          {/* Badges des créneaux sélectionnés */}
                          {extraSlots.length > 0 && (
                            <div className="flex flex-wrap gap-1 mb-2">
                              {extraSlots.map((key, i) => {
                                const s = uniqueSlots.find(us => us.key === key);
                                return s ? (
                                  <span key={key} className="inline-flex items-center gap-1 bg-green-50 border border-green-200 text-green-700 px-2 py-0.5 rounded font-body text-[10px] font-semibold">
                                    {s.activityTitle} — {s.label}{s.monitor ? ` (${s.monitor})` : ""}
                                    <button onClick={() => setExtraSlots(prev => prev.filter(k => k !== key))} className="text-green-400 hover:text-red-500 bg-transparent border-none cursor-pointer"><X size={10} /></button>
                                  </span>
                                ) : null;
                              })}
                            </div>
                          )}

                          {/* Liste des slots */}
                          <div className="max-h-36 overflow-auto flex flex-wrap gap-1.5">
                            {searchFiltered.length === 0 ? (
                              <p className="font-body text-[10px] text-gray-400 py-2">
                                {extraSlotSearch ? `Aucun créneau pour « ${extraSlotSearch} »` : "Aucun autre créneau cours disponible"}
                              </p>
                            ) : searchFiltered.map(s => {
                              const isSelected = extraSlots.includes(s.key);
                              const maxReached = !isSelected && extraSlots.length >= maxExtra;
                              const isDisabled = maxReached;
                              return (
                                <button key={s.key} onClick={() => !isDisabled && toggleExtraSlot(s.key)}
                                  className={`px-3 py-1.5 rounded-lg border font-body text-xs cursor-pointer transition-all ${
                                    isSelected ? "border-green-500 bg-green-50 text-green-700 font-semibold" :
                                    isDisabled ? "border-gray-100 bg-gray-50 text-gray-300 cursor-not-allowed" :
                                    "border-gray-200 bg-white text-slate-600 hover:border-green-300"
                                  }`} title={`${s.activityTitle} — ${s.monitor || "?"}`}>
                                  <span className="text-[10px] opacity-60 mr-1">{s.activityTitle}</span>
                                  {s.label}
                                  {s.monitor && <span className="text-[9px] opacity-50 ml-1">({s.monitor})</span>}
                                  {isSelected && <Check size={10} className="inline ml-1" />}
                                </button>
                              );
                            })}
                          </div>
                          {extraSlots.length < maxExtra && <p className="font-body text-[10px] text-red-500 mt-1">Sélectionnez {maxExtra - extraSlots.length} créneau(x) supplémentaire(s)</p>}
                        </div>
                      );
                    })()}

                    {/* Adhésion dégressive */}
                    <label className="flex items-center justify-between cursor-pointer">
                      <div className="flex items-center gap-2">
                        <input type="checkbox" checked={adhesion} onChange={e => setAdhesion(e.target.checked)} className="accent-green-500 w-4 h-4"/>
                        <div>
                          <span className="font-body text-sm text-blue-800">Adhésion annuelle</span>
                          {rangEnfantFamille > 1 && <span className="font-body text-[10px] text-orange-500 ml-2">{rangEnfantFamille === 2 ? "2ème" : rangEnfantFamille === 3 ? "3ème" : "4ème+"} enfant</span>}
                        </div>
                      </div>
                      <span className="font-body text-sm font-semibold text-blue-500">{prixAdhesionDegressif}€</span>
                    </label>
                    {/* Licence FFE */}
                    <div>
                      <label className="flex items-center justify-between cursor-pointer">
                        <div className="flex items-center gap-2">
                          <input type="checkbox" checked={licence} onChange={e => setLicence(e.target.checked)} className="accent-green-500 w-4 h-4"/>
                          <span className="font-body text-sm text-blue-800">Licence FFE</span>
                        </div>
                        <span className="font-body text-sm font-semibold text-blue-500">{prixLicence}€</span>
                      </label>
                      {licence && (
                        <div className="flex gap-2 mt-1.5 ml-6">
                          <button onClick={() => setLicenceType("moins18")} className={`px-3 py-1 rounded-lg font-body text-xs cursor-pointer border ${licenceType === "moins18" ? "bg-green-500 text-white border-green-500" : "bg-white text-slate-600 border-gray-200"}`}>-18 ans (25€)</button>
                          <button onClick={() => setLicenceType("plus18")} className={`px-3 py-1 rounded-lg font-body text-xs cursor-pointer border ${licenceType === "plus18" ? "bg-green-500 text-white border-green-500" : "bg-white text-slate-600 border-gray-200"}`}>+18 ans (36€)</button>
                        </div>
                      )}
                    </div>
                    {/* Forfait */}
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-body text-sm text-blue-800">Forfait {creneau.activityTitle}</span>
                        <span className="font-body text-sm font-semibold text-blue-500">{prixForfait}€</span>
                      </div>
                      <div className="font-body text-[10px] text-slate-500 mt-0.5">
                        {sessionsRestantes * frequenceCours} séances restantes / {sessionsTotalSaison * frequenceCours} sur la saison ({frequenceCours}×/sem) — prorata {Math.round(prorata*100)}%
                        {prorata < 1 && <> · {prixForfaitAnnuel}€ × {Math.round(prorata*100)}% = {prixForfait}€</>}
                        {prorata >= 1 && <> · Tarif plein (début de saison)</>}
                      </div>
                    </div>
                    {/* Réduction famille — barème, ajustable à la main.
                        Le barème ne prévoit pas tout : une fratrie nombreuse
                        qui monte beaucoup ne rentre dans aucune de ses lignes,
                        et le tarif était jusqu'ici impossible à négocier sans
                        passer par une remise ajoutée après coup à la commande. */}
                    <div className="flex items-center justify-between">
                      <span className="font-body text-sm text-green-700">
                        👨‍👩‍👧‍👦 Réduction famille {rangEnfantFamille > 1 ? `(${rangEnfantFamille}ème enfant, ` : "("}−{familyDiscountPercent}%)
                        {remiseHorsBareme && (
                          <span className="ml-1 text-[10px] font-semibold text-orange-600">hors barème ({remiseBaremePercent}%)</span>
                        )}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="font-body text-sm font-semibold text-green-600">−{familyDiscountAmount.toFixed(2)}€</span>
                        <button type="button" onClick={() => setEditRemise(v => !v)}
                          title="Ajuster la remise de cette famille"
                          className="font-body text-[11px] font-semibold text-blue-500 bg-blue-50 px-2 py-0.5 rounded-md border-none cursor-pointer hover:bg-blue-100">
                          Ajuster
                        </button>
                      </span>
                    </div>
                    {editRemise && (
                      <div className="bg-white border border-blue-200 rounded-lg p-2.5 flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <input type="number" min="0" max="100" step="1"
                            value={remisePctManuel} onChange={e => setRemisePctManuel(e.target.value)}
                            placeholder={String(remiseBaremePercent)}
                            className="w-20 px-2 py-1.5 rounded-lg border border-gray-200 font-body text-sm" />
                          <span className="font-body text-xs text-slate-600">% sur le forfait ({prixForfaitBrut.toFixed(2)}€)</span>
                          {remiseSaisie && (
                            <button type="button" onClick={() => { setRemisePctManuel(""); setRemiseMotif(""); }}
                              className="ml-auto font-body text-[11px] text-slate-500 bg-transparent border-none cursor-pointer hover:underline">
                              Revenir au barème ({remiseBaremePercent}%)
                            </button>
                          )}
                        </div>
                        {remiseHorsBareme && (
                          <input value={remiseMotif} onChange={e => setRemiseMotif(e.target.value)}
                            placeholder="Motif (fratrie de 5, fidélité, geste commercial…)"
                            className="w-full px-2 py-1.5 rounded-lg border border-gray-200 font-body text-xs" />
                        )}
                        <div className="font-body text-[10px] text-slate-500">
                          Le motif est repris sur la facture, à côté de la remise.
                        </div>
                      </div>
                    )}
                    {/* Total */}
                    <div className="flex items-center justify-between pt-2 border-t border-gray-200">
                      <span className="font-body text-sm font-bold text-blue-800">Total</span>
                      <span className="font-body text-lg font-bold text-green-600">{totalAnnuel.toFixed(2)}€</span>
                    </div>
                    {/* Plan de paiement */}
                    <div>
                      <div className="font-body text-[10px] text-slate-500 mb-1">Plan de paiement</div>
                      <div className="flex gap-2">
                        {(["1x", "3x", "10x"] as const).map(p => (
                          <button key={p} onClick={() => setPayPlan(p)} className={`flex-1 py-2 rounded-lg font-body text-xs font-semibold cursor-pointer border ${payPlan === p ? "bg-green-500 text-white border-green-500" : "bg-white text-slate-600 border-gray-200"}`}>
                            {/* Montant réel de l'échéance, aux centimes : arrondi à
                                l'entier, « 10× 70€ » annonçait 700 € pour un forfait
                                à 699 €, et l'écart se retrouvait au journal. */}
                            {(() => {
                              const n = p === "1x" ? 1 : p === "3x" ? 3 : 10;
                              const parEcheance = Math.round((totalAnnuel / n) * 100) / 100;
                              const libelle = parEcheance % 1 === 0
                                ? parEcheance.toFixed(0)
                                : parEcheance.toFixed(2).replace(".", ",");
                              return `${n}× ${libelle}€`;
                            })()}
                          </button>
                        ))}
                      </div>
                    </div>
                    {/* Mode de paiement */}
                    <div>
                      <div className="font-body text-[10px] text-slate-500 mb-1">Mode de paiement</div>
                      <div className="flex flex-wrap gap-1.5">
                        {payModes.filter(m => m.id !== "carte").map(m => (
                          <button key={m.id} onClick={() => setAnnualPayMode(m.id)}
                            className={`px-3 py-1.5 rounded-lg border font-body text-[11px] font-medium cursor-pointer ${annualPayMode === m.id ? "bg-blue-500 text-white border-blue-500" : "bg-white text-slate-600 border-gray-200"}`}>
                            {m.icon} {m.label}
                          </button>
                        ))}
                      </div>
                      {annualPayMode === "prelevement_sepa" ? (
                        <SepaWarning familyId={selFam} onStatus={setSepaStatus} />
                      ) : (
                        /* Une inscription à l'année n'encaisse JAMAIS : elle
                           crée la commande, qui part en impayés. Rien ne le
                           disait — le bouton vert « Inscrire à l'année (699 €) »
                           et le choix d'un mode laissaient croire au contraire. */
                        <div className="mt-2 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 font-body text-[11px] text-blue-800">
                          Aucun encaissement maintenant : la commande part dans <strong>Impayés</strong>,
                          à encaisser quand le règlement arrive.
                          {payPlan === "1x"
                            ? " Un frère ou une sœur inscrit ensuite en 1× rejoint la même commande — un seul règlement pour la fratrie."
                            : " En 3× ou 10×, seule la 1re échéance (due aujourd'hui) y apparaît ; les suivantes sont dans l'onglet Échéances, et chaque cavalier a son propre échéancier."}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Activités ponctuelles (balade, promenade, animation) — encaissement direct */
              <div className="bg-sand rounded-xl p-4 space-y-3">
                {/* Inscription établissement aussi pour une animation ou une balade
                    (écoles, centres de loisirs : 25/11/2026). Même règle que pour un cours :
                    paiement à 0 € motif « Établissement », l'établissement est facturé à part. */}
                {!enseignantSeul && !useRattrapage && !isCompetition && (
                  freeEnroll && freeReason === "Établissement" ? (
                    <div className="flex items-center justify-between gap-2 bg-purple-50 border border-purple-200 rounded-lg p-3">
                      <span className="font-body text-xs font-semibold text-purple-700">🏫 Inscription établissement — aucune facture à cette séance (établissement facturé à part)</span>
                      <button onClick={() => { setFreeEnroll(false); setFreeReason("Rattrapage"); }}
                        className="font-body text-[10px] text-slate-500 bg-transparent border-none cursor-pointer underline">Annuler</button>
                    </div>
                  ) : (
                    <button onClick={() => { setFreeEnroll(true); setFreeReason("Établissement"); setShowPay(false); }}
                      className="w-full flex items-center justify-center gap-1.5 font-body text-xs font-semibold text-purple-700 bg-white border border-purple-200 rounded-lg px-3 py-2 cursor-pointer hover:bg-purple-50">
                      🏫 Inscrire pour un établissement (école, centre de loisirs…)
                    </button>
                  )
                )}
                {priceTTC > 0 && !(freeEnroll && freeReason === "Établissement") && (
                  <div>
                    {/* Montant affiché = ce qui sera réellement encaissé. Avec
                        plusieurs cavaliers, montrer le prix unitaire ici et le
                        total sur le bouton faisait douter du montant prélevé. */}
                    <div className="font-body text-lg font-bold text-blue-500 mb-2">
                      {(priceTTC * Math.max(1, selectedChildren.length)).toFixed(2)}€
                      {selectedChildren.length > 1 && (
                        <span className="font-body text-xs font-normal text-slate-500 ml-2">
                          {selectedChildren.length} × {priceTTC.toFixed(2)}€
                        </span>
                      )}
                    </div>
                    {!enseignantSeul && <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={showPay} onChange={e => setShowPay(e.target.checked)} className="accent-blue-500 w-4 h-4"/>
                      <span className="font-body text-sm text-blue-800 font-semibold">Encaisser maintenant</span>
                    </label>}
                    <div className="font-body text-[10px] text-slate-500 mt-1 ml-6">
                      {showPay ? "Le paiement sera enregistré immédiatement." : "Ajouté aux impayés de la famille."}
                    </div>
                    {/* Raccourci avoir disponible (visible aussi quand encaissement non coché) */}
                    {!enseignantSeul && !showPay && (avoirSolde[selFam] || 0) > 0 && (
                      <div className="mt-2 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                        <div className="font-body text-xs font-semibold text-blue-700">💰 Avoir disponible : {(avoirSolde[selFam] || 0).toFixed(2)}€</div>
                        <button
                          onClick={() => { setShowPay(true); setPayMode("avoir"); }}
                          className="flex items-center justify-between w-full mt-1.5 px-2 py-1.5 rounded bg-white border border-blue-100 font-body text-[10px] text-blue-700 cursor-pointer hover:bg-blue-50 text-left"
                        >
                          <span>Déduire de l'avoir famille</span>
                          <span className="text-blue-500 font-semibold ml-2">Utiliser →</span>
                        </button>
                      </div>
                    )}
                    {showPay && <div className="flex flex-wrap gap-1.5 mt-2">{payModes.map(m=>{
                          const isAvoir = m.id === "avoir";
                          const solde = isAvoir ? (avoirSolde[selFam] || 0) : 0;
                          const disabled = isAvoir && solde <= 0;
                          return <button key={m.id} onClick={()=>!disabled && setPayMode(m.id)} disabled={disabled} className={`px-3 py-1.5 rounded-lg border font-body text-[11px] font-medium cursor-pointer ${disabled ? "opacity-40 cursor-not-allowed bg-gray-50 text-gray-400 border-gray-200" : payMode===m.id?"bg-blue-500 text-white border-blue-500":"bg-white text-slate-600 border-gray-200"}`}>{m.icon} {m.label}{isAvoir && solde > 0 ? ` (${solde.toFixed(0)}€)` : ""}</button>;
                        })}</div>}
                  </div>
                )}
              </div>
            );
            })()}

            {/* Bouton Stage */}
            {isStage && selectedChildren.length > 0 && (
              <div className="flex flex-col gap-2">
                {/* Option assurance occasionnelle */}
                <label className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-orange-200 bg-orange-50 cursor-pointer">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" checked={assuranceOccasionnelle} onChange={e => setAssuranceOccasionnelle(e.target.checked)} className="accent-orange-500 w-4 h-4"/>
                    <div>
                      <div className="font-body text-sm font-semibold text-orange-800">🛡️ Assurance occasionnelle 1 mois</div>
                      <div className="font-body text-[10px] text-orange-600">Pour cavaliers non licenciés FFE — {inscParams.assuranceOccasionnelle}€/enfant</div>
                    </div>
                  </div>
                  {assuranceOccasionnelle && <span className="font-body text-sm font-bold text-orange-700">+{inscParams.assuranceOccasionnelle * selectedChildren.length}€</span>}
                </label>
                {/* SEPA sans mandat : l'inscription echouerait de toute facon
                    cote traitement. On le dit AVANT le clic, et on propose la
                    seule issue utile — pre-inscrire en attendant le mandat. */}
                {sepaBloque && (
                  <div className="mb-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5">
                    <p className="font-body text-xs font-semibold text-amber-900">
                      Le prélèvement SEPA demande un mandat signé
                    </p>
                    <p className="mt-0.5 font-body text-[11px] text-amber-800 leading-relaxed">
                      Créez-le dans <strong>Prélèvements SEPA</strong>, ou pré-inscrivez
                      ce cavalier en attendant : la place est retenue, sans paiement ni
                      facture, et vous confirmerez l&apos;inscription une fois le mandat signé.
                    </p>
                    <button onClick={() => { setPreinscription(true); setAnnualPayMode("cb_terminal"); }}
                      className="mt-2 rounded-lg bg-indigo-600 px-3 py-1.5 font-body text-[11px] font-semibold text-white border-none cursor-pointer hover:bg-indigo-700">
                      Pré-inscrire à la place
                    </button>
                  </div>
                )}
                {!preinscription && !enseignantSeul && (
                  <CasePrevenirFamille coche={prevenirFamille} onChange={setPrevenirFamille}
                    detail={showAcompte && acompteReglement === "lien"
                      ? "la lettre de stage et le lien de paiement de l'acompte"
                      : "la lettre de stage avec le montant à régler"}
                    sinon={showAcompte && acompteReglement === "lien" ? "Aucun lien de paiement ne partira : envoyez-le plus tard depuis Paiements." : undefined} />
                )}
                <button onClick={handleEnroll} disabled={enrolling || sepaBloque} className={`w-full py-3 rounded-xl font-body text-sm font-semibold border-none ${enrolling || sepaBloque ? "bg-gray-200 text-slate-500 cursor-not-allowed" : "bg-green-600 text-white hover:bg-green-500 cursor-pointer"}`}>
                  {enrolling ? "..." : `Inscrire ${selectedChildren.length} enfant${selectedChildren.length > 1 ? "s" : ""} — ${(stageTotalTTC + (assuranceOccasionnelle ? inscParams.assuranceOccasionnelle * selectedChildren.length : 0)).toFixed(2)}€`}
                </button>
              </div>
            )}

            {/* Email de confirmation : un choix, décoché par défaut. */}
            {!isStage && selChild && inscriptionMode !== "annuel" && !preinscription && !enseignantSeul && (
              <CasePrevenirFamille coche={prevenirFamille} onChange={setPrevenirFamille} detail="la confirmation de la réservation avec le montant" />
            )}
            {/* Bouton Cours / Activité ponctuelle */}
            {!isStage && selChild && (() => {
              const nbSel = Math.max(1, selectedChildren.length);
              const isMulti = nbSel > 1 && inscriptionMode === "ponctuel" && !isCompetition;
              const totalTTC = priceTTC * nbSel;
              const suffixe = isMulti ? ` (${nbSel} cavaliers)` : "";
              return (
              <button onClick={handleEnroll} disabled={!selChild||enrolling||frequenceHorsPlafond||(inscriptionMode==="annuel"&&frequenceCours>=2&&extraSlots.length<frequenceCours-1)} className={`w-full py-3 rounded-xl font-body text-sm font-semibold border-none cursor-pointer ${(!selChild||enrolling||frequenceHorsPlafond||(inscriptionMode==="annuel"&&frequenceCours>=2&&extraSlots.length<frequenceCours-1))?"bg-gray-200 text-slate-500":useRattrapage?"bg-purple-600 text-white hover:bg-purple-500":inscriptionMode==="annuel"?"bg-green-600 text-white hover:bg-green-500":"bg-blue-500 text-white hover:bg-blue-400"}`}>
                {enrolling ? "..."
                  // ── Priorité 0 : inscription établissement (aucune facture) ───
                  : freeEnroll && freeReason === "Établissement" ? `🏫 Inscrire (établissement, sans facture)${suffixe}`
                  // ── Priorité 1 : un rattrapage est sélectionné ───
                  // Aucun paiement ne sera créé (handleEnroll côté page
                  // marque juste le rattrapage 'used'), donc le label doit
                  // refléter qu'aucun montant n'est dû. Sans ce cas, le label
                  // affichait "Inscrire + Encaisser" alors que cliquer ne
                  // crée bien aucun paiement → confusion utilisateur.
                  : useRattrapage ? `🔄 Inscrire en rattrapage (gratuit)${suffixe}`
                  : preinscription ? `✎ Pré-inscrire (aucun paiement)`
                  : inscriptionMode === "annuel" ? `Inscrire à l'année (${totalAnnuel.toFixed(2)}€)`
                  // Concours : jamais de carte de séances (le montoir n'en débite
                  // pas) ; sans « Encaisser maintenant », l'engagement part en impayé.
                  : isCompetition ? (() => {
                      const totalComp = compEpreuves.reduce((t, ep) => t + (parseFloat(ep.montant) || 0), 0) + (parseFloat(compCoaching) || 0);
                      return showPay
                        ? (payMode === "prelevement_sepa" ? `Inscrire + programmer le prélèvement SEPA (${totalComp.toFixed(2)}€)` : `Inscrire + Encaisser (${totalComp.toFixed(2)}€)`)
                        : totalComp > 0 ? `Inscrire — en impayé (${totalComp.toFixed(2)}€)` : `Inscrire${suffixe}`;
                    })()
                  : (allCartes.some((c: any) => c.status === "active" && (c.remainingSessions || 0) > 0 && (c.childId === selChild || (c.familiale && c.familyId === selFam)) && typeCarteCouvre(c.activityType, creneau as any))) ? `Inscrire 🎟️ (débit carte à la clôture)${suffixe}`
                  : showPay ? `Inscrire + Encaisser (${totalTTC.toFixed(2)}€)${suffixe}`
                  : totalTTC > 0 ? `Inscrire — paiement${isMulti ? "s" : ""} en attente (${totalTTC.toFixed(2)}€)${suffixe}`
                  : `Inscrire${suffixe}`}
              </button>
              );
            })()}
          </div></div>)}

          {/* Panel proposant d'autres jours après inscription jour */}
          <PanneauJoursSupplementaires showAddDays={showAddDays} setShowAddDays={setShowAddDays} families={families}
            onEnroll={onEnroll} panelToast={panelToast} setEnrolling={setEnrolling} setJustEnrolled={setJustEnrolled} />
        </div>
        </div>
        {/* ── Avis d'après inscription, hors défilement ── */}
        {/* Confirmation, lien d'acompte, pré-notification SEPA : ils s'affichaient
            au-dessus des inscrits, donc hors de vue quand on venait d'inscrire depuis
            le formulaire du bas. Ici ils restent sous les yeux, à côté des impayés. */}
        {(justEnrolled || confirmationEnAttente || prenotificationEnAttente) && (
          <div className="flex-shrink-0 border-t border-blue-500/10 px-5 pt-3 max-h-[40dvh] overflow-auto bg-white">
            {justEnrolled && <div className="mb-3 p-3 bg-green-50 border border-green-200 rounded-lg font-body text-sm text-green-700"><Check size={16} className="inline mr-1" /> {justEnrolled} inscrit(e) !</div>}
            {confirmationEnAttente && (
              <div className="mb-3 p-3 bg-blue-50 border border-blue-200 rounded-lg font-body text-sm text-blue-800">
                <div className="flex items-start gap-2">
                  <Mail size={16} className="shrink-0 mt-0.5" />
                  <div className="flex-1">
                    {envoiConfirmation === "envoye" ? (
                      <>Confirmation envoyée à {confirmationEnAttente.familyName || "la famille"} —
                      {" "}<strong>1 seul email</strong> pour {confirmationEnAttente.nbStages} stage{confirmationEnAttente.nbStages > 1 ? "s" : ""}
                      {confirmationEnAttente.lienAcompte ? <>, suivi du lien de paiement</> : null}.</>
                    ) : envoiConfirmation === "annule" ? (
                      <>Confirmation annulée — aucun email ne partira pour ces inscriptions{confirmationEnAttente.lienAcompte ? ", ni lettre ni lien de paiement" : ""}.</>
                    ) : (
                      <>
                        <strong>1 seul email</strong> de confirmation partira pour cette famille
                        {confirmationEnAttente.nbStages > 1
                          ? <> — {confirmationEnAttente.nbStages} stages y sont déjà réunis</>
                          : <> — inscrivez d&apos;autres stages, ils s&apos;y ajouteront</>}
                        {confirmationEnAttente.envoiPrevuA && (
                          <> ; envoi vers {new Date(confirmationEnAttente.envoiPrevuA).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.</>
                        )}
                        {confirmationEnAttente.lienAcompte && (
                          <div className="mt-1.5 text-blue-900">
                            💳 Suivi d&apos;<strong>un seul lien de paiement</strong>
                            {confirmationEnAttente.montantLien ? <> de <strong>{confirmationEnAttente.montantLien.toFixed(2)} €</strong></> : null}
                            {confirmationEnAttente.email ? <> à {confirmationEnAttente.email}</> : null}
                            {" "}— montant recalculé sur la commande au moment de l&apos;envoi. Rien ne part avant.
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
                {!envoiConfirmation && (
                  <div className="flex items-center gap-2 mt-2">
                    <button type="button" onClick={envoyerConfirmationMaintenant}
                      className="inline-flex items-center gap-1 font-body text-xs font-semibold text-white bg-blue-500 px-3 py-1.5 rounded-lg border-none cursor-pointer hover:bg-blue-400">
                      <Send size={12} /> Envoyer maintenant
                    </button>
                    <button type="button" onClick={annulerConfirmationEnAttente}
                      className="font-body text-xs text-blue-600 bg-transparent border-none cursor-pointer hover:underline">
                      Ne pas envoyer
                    </button>
                  </div>
                )}
                {envoiConfirmation === "envoi" && (
                  <div className="mt-2 inline-flex items-center gap-1 font-body text-xs text-blue-600">
                    <Loader2 size={12} className="animate-spin" /> Envoi…
                  </div>
                )}
              </div>
            )}
            {prenotificationEnAttente && (
              <BandeauPrenotificationSepa paymentId={prenotificationEnAttente.paymentId} familyName={prenotificationEnAttente.familyName}
                toast={panelToast} onPlusTard={() => setPrenotificationEnAttente(null)} />
            )}
          </div>
        )}
        {/* ── Bandeau impayés sticky ── */}
        {(() => {
          // Collecter les familyIds des inscrits dans ce créneau
          const enrolledFamilyIds = [...new Set((creneau.enrolled || []).map((e: any) => e.familyId))] as string[];
          // Même règle que l'onglet Impayés : une échéance à venir, un SEPA
          // programmé ou un chèque différé sont dus, pas impayés. Le bandeau
          // disait « 3 paiements en attente » à une famille qui venait de
          // choisir trois fois sans frais, et Impayés n'en montrait aucun.
          const attentes = resumerAttentes(payments, enrolledFamilyIds, toParisDateString());
          const tous = [...attentes.impayes, ...attentes.aVenir];
          if (tous.length === 0) return null;
          const familyNames = [...new Set(tous.map((p: any) => p.familyName))].join(", ");
          const queDuAVenir = attentes.impayes.length === 0;
          const cible = queDuAVenir ? attentes.aVenir[0] : attentes.impayes[0];
          const lien = `/admin/paiements?tab=${queDuAVenir ? "echeances" : "impayes"}${cible?.familyId ? `&family=${encodeURIComponent(cible.familyId)}` : `&search=${encodeURIComponent(familyNames.split(",")[0].trim())}`}`;
          const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
          return (
            <div className={`border-t px-5 py-3 rounded-b-2xl flex-shrink-0 bg-gradient-to-r ${queDuAVenir ? "border-blue-200 from-sky-50 to-blue-50" : "border-orange-200 from-amber-50 to-orange-50"}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-lg flex-shrink-0">{queDuAVenir ? "📅" : "💰"}</span>
                  <div className="min-w-0">
                    <div className={`font-body text-sm font-semibold truncate ${queDuAVenir ? "text-blue-800" : "text-orange-800"}`}>
                      {attentes.impayes.length > 0 && `${pluriel(attentes.impayes.length, "impayé")} · ${attentes.totalImpayes.toFixed(0)}€`}
                      {attentes.impayes.length > 0 && attentes.aVenir.length > 0 && " · "}
                      {attentes.aVenir.length > 0 && `${pluriel(attentes.aVenir.length, "échéance")} à venir · ${attentes.totalAVenir.toFixed(0)}€`}
                    </div>
                    <div className={`font-body text-[10px] truncate ${queDuAVenir ? "text-blue-600" : "text-orange-600"}`}>{familyNames}</div>
                  </div>
                </div>
                <a href={lien}
                  className={`flex-shrink-0 font-body text-xs font-semibold text-white px-3 py-2 rounded-lg no-underline transition-colors ${queDuAVenir ? "bg-blue-500 hover:bg-blue-600" : "bg-orange-500 hover:bg-orange-600"}`}>
                  {queDuAVenir ? "Voir les échéances →" : "Encaisser →"}
                </a>
              </div>
            </div>
          );
        })()}
      </div>

      {montantPour && (
        <ModaleMontantInscription
          inscrit={montantPour}
          payments={payments}
          creneau={creneau}
          toast={panelToast}
          onClose={() => setMontantPour(null)}
          onDone={async () => { await onRefresh?.(); }}
          onPrenotification={(paymentId, familyName) => setPrenotificationEnAttente({ paymentId, familyName })}
        />
      )}

      {changerGroupePour && (
        <ModaleChangerGroupe
          creneau={creneau}
          childId={changerGroupePour.childId}
          childName={changerGroupePour.childName}
          creneauxConnus={allCreneaux}
          onClose={() => setChangerGroupePour(null)}
          onDone={async () => { await onRefresh?.(); }}
          toast={panelToast}
        />
      )}
    </div>
  );
}

export default EnrollPanel;

/**
 * « Prévenir la famille par email » : rien ne part à l'inscription sans cette
 * case (demande de Nicolas du 05/11/2026 — la facture ne doit pas partir
 * systématiquement). Déclarée au niveau du module : jamais dans un composant.
 */
function CasePrevenirFamille({ coche, onChange, detail, sinon }: { coche: boolean; onChange: (v: boolean) => void; detail: string; sinon?: string }) {
  return (
    <label className="flex items-start gap-2 font-body text-xs text-slate-700 cursor-pointer mb-2">
      <input type="checkbox" checked={coche} onChange={(e) => onChange(e.target.checked)} className="mt-0.5" />
      <span>
        📧 Prévenir la famille par email ({detail})
        {!coche && <span className="block text-[11px] text-slate-500">Aucun email ne partira.{sinon ? ` ${sinon}` : ""}</span>}
      </span>
    </label>
  );
}
