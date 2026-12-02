/**
 * src/lib/colis-comptable-contenu.ts — ce que contient le colis mensuel
 * envoyé au cabinet, fichier par fichier, dit une seule fois pour l'email et
 * pour l'écran Clôture du mois (demande de Nicolas du 02/12/2026 : « bien
 * expliquer ce que comprend le colis mensuel »). Sans import : lisible côté
 * navigateur. Testé (tests/unit/colis-comptable-contenu.test.ts).
 */

export interface PieceDuColis {
  /** Début du nom de fichier (le mois suit). */
  prefixe: string;
  titre: string;
  description: string;
  /** Joint seulement dans certains cas. */
  condition?: string;
}

export const CONTENU_COLIS: PieceDuColis[] = [
  { prefixe: "FEC", titre: "FEC du mois", description: "Fichier des écritures comptables au format officiel : ventes (VE), règlements clients (RG), opérations diverses (OD : corrections, avoirs, TVA rendue exigible), achats (HA) et banque (BQ). À importer dans votre logiciel." },
  { prefixe: "controle-banque_", titre: "Contrôle de banque", description: "Chaque mouvement du relevé bancaire face au compte 512 du FEC : écart du mois, mouvements au relevé absents du FEC et inversement, remises incomplètes, décalages de date. Sert à valider le solde de banque." },
  { prefixe: "cas-particuliers_", titre: "Cas particuliers des achats", description: "Les achats qui demandent une décision : paiement en plusieurs fois, escompte, devise, écart entre facture et paiement, facture partagée. Pour chacun : ce qui s'est passé, la TVA proposée, le point à trancher." },
  { prefixe: "justificatifs_", titre: "Justificatifs", description: "Chaque débit du relevé avec sa pièce lue (n° de facture, date, HT, TVA, TTC), le compte proposé et les points à vérifier ; les débits sans pièce y sont signalés." },
  { prefixe: "tva_", titre: "TVA déductible", description: "La TVA des achats documentée par une facture, ligne par ligne." },
  { prefixe: "ventilation_achats_", titre: "Ventilation des achats", description: "Le compte de charge proposé pour chaque débit, à valider ou corriger." },
  { prefixe: "factures_", titre: "Factures émises", description: "Les factures du mois : numéro, client, date, montants HT, TVA et TTC, état du règlement." },
  { prefixe: "ventes_", titre: "Ventes détaillées", description: "Les ventes ventilées par compte de produit et taux de TVA." },
  { prefixe: "encaissements_", titre: "Journal des encaissements", description: "Chaque somme reçue (espèces, chèque, carte, virement, prélèvement), avec sa facture : le journal inaltérable et chaîné de la caisse." },
  { prefixe: "depenses_", titre: "Dépenses", description: "Les dépenses saisies du mois, par poste." },
  { prefixe: "ecritures-celeris_", titre: "Écritures Céleris", description: "Les ventes des mois tenus dans l'ancien logiciel, reprises telles quelles.", condition: "mois tenus dans Céleris" },
  { prefixe: "synthese-compta-", titre: "Synthèse (PDF)", description: "Récapitulatif imprimable des factures et encaissements du mois." },
  { prefixe: "pieces_", titre: "Archive des pièces (ZIP)", description: "Les factures et tickets eux-mêmes, nommés « date - fournisseur - montant »." },
];

/** Description d'une pièce jointe d'après son nom (null si inconnue). */
export function pieceDuColis(nomFichier: string): PieceDuColis | null {
  const n = String(nomFichier || "");
  // Le FEC porte le nom réglementaire « SIREN FEC AAAAMMJJ » : reconnu à « FEC ».
  return CONTENU_COLIS.find((p) => p.prefixe === "FEC" ? /FEC/.test(n) && !/\.(csv|pdf|zip)$/i.test(n) : n.startsWith(p.prefixe)) || null;
}
