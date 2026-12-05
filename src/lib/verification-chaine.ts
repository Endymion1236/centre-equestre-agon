/**
 * Vérification de la chaîne d'empreintes des encaissements.
 *
 * Chaque encaissement porte une empreinte SHA-256 de ses champs comptables,
 * qui inclut l'empreinte du précédent. Modifier un montant après coup casse
 * l'empreinte de sa ligne ET tous les maillons suivants : c'est ce qui rend
 * l'altération détectable, comme l'exige l'art. 286-I-3° bis du CGI.
 *
 * Encore faut-il vérifier. verifyEncaissementHash() existait depuis la mise en
 * place du dispositif sans être appelée nulle part — une chaîne qu'on ne
 * contrôle jamais ne démontre rien, et c'est précisément ce qu'un vérificateur
 * demande à voir.
 *
 * Module volontairement pur : il reçoit les encaissements déjà lus, ne touche
 * ni à Firestore ni au réseau, et se teste donc sans base.
 */

import { hashEncaissement, verifyEncaissementHash } from "@/lib/compta-hash";

export interface EncaissementVerifiable {
  id: string;
  paymentId?: string;
  familyId?: string;
  familyName?: string;
  montant: number;
  mode: string;
  modeLabel?: string;
  ref?: string;
  activityTitle?: string;
  raison?: string;
  correctionDe?: string;
  dateIso?: string;
  hash?: string;
  previousHash?: string;
  positionJournalAtelier?: number;
}

export interface AnomalieChaine {
  id: string;
  dateIso?: string;
  montant: number;
  familyName?: string;
  detail: string;
}

export interface RapportChaine {
  total: number;
  /** Encaissements portant une empreinte, donc vérifiables. */
  signes: number;
  /** Écritures antérieures au dispositif, ou créées hors du helper. */
  sansEmpreinte: AnomalieChaine[];
  /** Empreinte présente mais ne correspondant plus au contenu : altération. */
  empreintesInvalides: AnomalieChaine[];
  /** Le maillon ne désigne pas l'empreinte de l'écriture précédente. */
  chainonsRompus: AnomalieChaine[];
  /** Vrai si aucune altération ni rupture n'a été trouvée. */
  conforme: boolean;
  /** Point de reprise proposé, en lecture seule ; jamais une autorisation de migration. */
  repereHistorique: { id: string; hash: string } | null;
  /** Phrase prête à afficher. */
  resume: string;
}

function resume(enc: EncaissementVerifiable): AnomalieChaine {
  return {
    id: enc.id,
    dateIso: enc.dateIso,
    montant: enc.montant,
    familyName: enc.familyName,
    detail: "",
  };
}

/** Champs entrant dans le calcul de l'empreinte, dans l'ordre attendu. */
function champsHash(enc: EncaissementVerifiable) {
  return {
    paymentId: enc.paymentId,
    familyId: enc.familyId,
    familyName: enc.familyName,
    montant: enc.montant,
    mode: enc.mode,
    modeLabel: enc.modeLabel,
    ref: enc.ref,
    activityTitle: enc.activityTitle,
    raison: enc.raison,
    correctionDe: enc.correctionDe,
    dateIso: enc.dateIso || "",
    previousHash: enc.previousHash || undefined,
  };
}

/**
 * Parcourt la chaîne dans l'ordre chronologique et rend un rapport.
 *
 * Les écritures sans empreinte sont signalées mais ne rompent pas la chaîne :
 * elles sont antérieures au dispositif. Le chaînage se lit d'un maillon signé
 * au précédent maillon signé.
 */
export async function verifierChaine(
  encaissements: EncaissementVerifiable[],
  depuis = "",
): Promise<RapportChaine> {
  const historique = encaissements.filter(e => e.positionJournalAtelier === undefined)
    .sort((a, b) => (a.dateIso || "").localeCompare(b.dateIso || ""));
  const positions = encaissements.filter(e => e.positionJournalAtelier !== undefined)
    .sort((a, b) => (Number(a.positionJournalAtelier) || 0) - (Number(b.positionJournalAtelier) || 0));
  const tries = [...historique, ...positions];
  const dansPeriode = (e: { dateIso?: string }) => !depuis || (e.dateIso || "") >= depuis;
  const premierHistorique = historique.find(e => e.hash);
  let dernierHistorique: EncaissementVerifiable | null = null;
  let historiqueVerifie = !premierHistorique?.previousHash;
  let positionAttendue = 1;

  const sansEmpreinte: AnomalieChaine[] = [];
  const empreintesInvalides: AnomalieChaine[] = [];
  const chainonsRompus: AnomalieChaine[] = [];
  let signes = 0;
  let hashPrecedent: string | null = null;

  for (const enc of tries) {
    const estNouveau = enc.positionJournalAtelier !== undefined;
    if (estNouveau) {
      // Même si les montants sont datés rétroactivement, c'est l’ordre
      // d’ajout qui rattache le premier nouveau reçu au dernier historique.
      if (enc.positionJournalAtelier !== positionAttendue) chainonsRompus.push({
        ...resume(enc), detail: "Position de journal absente, invalide ou dupliquée.",
      });
      positionAttendue++;
    }
    if (!enc.hash) {
      if (estNouveau) chainonsRompus.push({
        ...resume(enc), detail: "Écriture du nouveau journal sans empreinte.",
      });
      sansEmpreinte.push({
        ...resume(enc),
        detail: "Écriture sans empreinte : non vérifiable.",
      });
      continue;
    }

    if (dansPeriode(enc)) signes++;

    // 1. L'empreinte correspond-elle toujours au contenu de l'écriture ?
    const intacte = await verifyEncaissementHash(champsHash(enc), enc.hash);
    if (!intacte) {
      empreintesInvalides.push({
        ...resume(enc),
        detail:
          "L'empreinte ne correspond plus au contenu : l'écriture a été modifiée après son enregistrement.",
      });
    }

    // 2. Le maillon désigne-t-il bien l'écriture signée précédente ?
    //    Le tout premier maillon n'a pas de précédent, c'est normal.
    const lienRompu = (estNouveau || hashPrecedent !== null) && (enc.previousHash || null) !== hashPrecedent;
    if (lienRompu) {
      chainonsRompus.push({
        ...resume(enc),
        detail: enc.previousHash
          ? "Le maillon renvoie à une autre écriture que la précédente : une écriture a été supprimée, ou deux ont été enregistrées en même temps."
          : "Maillon absent : l'écriture n'est rattachée à aucune précédente.",
      });
    }

    if (!estNouveau) {
      dernierHistorique = enc;
      historiqueVerifie &&= intacte && !lienRompu;
    }
    hashPrecedent = enc.hash;
  }

  const sansEmpreinteAffiche = sansEmpreinte.filter(dansPeriode);
  const invalidesAffiche = empreintesInvalides.filter(dansPeriode);
  const rupturesAffiche = chainonsRompus.filter(dansPeriode);
  const conforme = invalidesAffiche.length === 0 && rupturesAffiche.length === 0;
  const resumeTexte = conforme
    ? sansEmpreinteAffiche.length === 0
      ? `Chaîne intacte : ${signes} écriture(s) vérifiée(s), aucune altération.`
      : `Chaîne intacte sur les ${signes} écriture(s) signée(s). ${sansEmpreinteAffiche.length} écriture(s) plus ancienne(s) ne portent pas d'empreinte et n'ont pas pu être vérifiées.`
    : `${invalidesAffiche.length} écriture(s) modifiée(s) après enregistrement et ${rupturesAffiche.length} maillon(s) rompu(s) sur ${signes} écriture(s) signée(s).`;

  return {
    total: encaissements.filter(dansPeriode).length,
    signes,
    sansEmpreinte: sansEmpreinteAffiche,
    empreintesInvalides: invalidesAffiche,
    chainonsRompus: rupturesAffiche,
    conforme,
    repereHistorique: historiqueVerifie && dernierHistorique?.hash ? { id: dernierHistorique.id, hash: dernierHistorique.hash } : null,
    resume: resumeTexte,
  };
}

/** Recalcule l'empreinte d'une écriture — utile pour un diagnostic ciblé. */
export async function empreinteAttendue(enc: EncaissementVerifiable): Promise<string> {
  return hashEncaissement(champsHash(enc));
}
