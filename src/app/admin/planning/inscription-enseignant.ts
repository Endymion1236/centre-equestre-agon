/**
 * src/app/admin/planning/inscription-enseignant.ts
 *
 * Ce qu'un enseignant peut faire quand il inscrit un cavalier depuis le
 * planning (demande de Nicolas du 23/12/2026 : « autorise les enseignants à
 * inscrire et à créer des fiches clients »).
 *
 * Règle retenue avec lui :
 *   - l'enseignant inscrit à un créneau du planning (cours, stage, balade) et
 *     crée la fiche de la famille s'il le faut ;
 *   - il n'encaisse rien : la commande reste « à régler », le bureau encaisse ;
 *   - pas d'inscription offerte, pas de pré-inscription, pas d'acompte ni de
 *     lien de paiement, pas d'email à la famille : tout cela reste au bureau ;
 *   - l'inscription à l'année (forfait, échéancier, prélèvement SEPA) reste
 *     au bureau.
 *
 * Un enseignant est un compte « moniteur » qui n'est pas administrateur.
 * Module sans import : lisible par l'écran comme par les tests.
 */

export function estEnseignantSeul(role: { isAdmin?: boolean; isMoniteur?: boolean }): boolean {
  return role.isMoniteur === true && role.isAdmin !== true;
}

/** Ce que le formulaire d'inscription a retenu, côté règlement. */
export interface ChoixReglementInscription {
  showPay: boolean;
  freeEnroll: boolean;
  preinscription: boolean;
  prevenirFamille: boolean;
  showAcompte: boolean;
  acompteReglement: "lien" | "sur_place";
  stageAcompte: number;
  stageSolde: number;
  stageTotalTTC: number;
}

/**
 * Les mêmes choix, ramenés à ce qu'un enseignant a le droit de faire : rien
 * d'encaissé, rien d'offert, rien d'envoyé. Un stage part pour son prix
 * entier, sans acompte (le bureau le demandera s'il le veut).
 */
export function choixPourEnseignant<T extends ChoixReglementInscription>(choix: T): T {
  return {
    ...choix,
    showPay: false,
    freeEnroll: false,
    preinscription: false,
    prevenirFamille: false,
    showAcompte: false,
    acompteReglement: "lien",
    stageAcompte: choix.stageTotalTTC,
    stageSolde: 0,
  };
}

/** Message de refus, ou "" si l'enseignant peut faire cette inscription. */
export function refusInscriptionEnseignant(choix: { inscriptionMode?: string }): string {
  if (choix.inscriptionMode === "annuel") {
    return "L'inscription à l'année (forfait, échéancier, prélèvement) se fait au bureau. Ici, vous pouvez inscrire à la séance.";
  }
  return "";
}

/** La phrase affichée à l'enseignant au-dessus du formulaire d'inscription. */
export const CONSIGNE_ENSEIGNANT =
  "Vous inscrivez sans encaisser : la séance est ajoutée « à régler » sur le compte de la famille, et le bureau s'occupe du règlement.";

/**
 * La base a-t-elle refusé l'écriture faute de droit ? Un enseignant ne peut
 * qu'ajouter une ligne à une commande en attente sans facture : si la fusion
 * est refusée, l'inscription ouvre une commande à part.
 */
export function fusionRefuseeParLaBase(erreur: unknown): boolean {
  const code = String((erreur as { code?: unknown } | null)?.code ?? "");
  return code === "permission-denied" || code === "firestore/permission-denied";
}
