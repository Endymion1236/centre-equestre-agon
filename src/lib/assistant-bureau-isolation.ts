/** Marquage du premier lot bureau. Une écriture marquée n'est pas à traiter
 * par les relances ; la désactivation du point d'entrée ne change pas cela. */
type BureauTag = { dossierBureauSansEncaissement?: unknown };
export function dossierBureauSansEncaissement(valeur: BureauTag | null | undefined): boolean {
  return typeof valeur?.dossierBureauSansEncaissement === "string" &&
    valeur.dossierBureauSansEncaissement.trim().length > 0;
}

/** Les commandes de ce parcours sans encaissement restent séparées du checkout
 * et de l'annulation standards, même après désactivation du point d'entrée. */
export function referenceCommandeBureauSansEncaissement(id: unknown): boolean {
  return typeof id === "string" && /^assistant-bureau-[a-f0-9]{64}$/.test(id);
}

/** Les écrans ordinaires ne doivent ni proposer ni prélever un avoir
 * sur une commande du bureau. Le marqueur reste valable admission fermée. */
export function commandeReserveeAuBureau(commande: BureauTag & { id?: unknown }): boolean {
  return referenceCommandeBureauSansEncaissement(commande.id) || dossierBureauSansEncaissement(commande);
}

export function impayesOrdinairesDeLaFamille<T extends BureauTag & {
  id?: unknown; familyId?: string; status?: string; totalTTC?: number; paidAmount?: number;
}>(commandes: T[], famille: string | null): T[] {
  return commandes.filter(p =>
    p.familyId === famille && !commandeReserveeAuBureau(p) &&
    (p.status === "pending" || (p.status === "partial" && (p.paidAmount || 0) < (p.totalTTC || 0)))
  );
}

/** Ne jamais appeler depuis le client. Sans configuration serveur complète,
 * aucun cas ni aucune action d'inscription n'est autorisé. L'identité doit
 * provenir d'un jeton vérifié, jamais du corps envoyé par le navigateur. */
export function accesPiloteBureauAutorise(
  configuration: { caseId?: string; operateurUid?: string; expireA?: string },
  entree: { caseId: string; uid: string; admin: boolean; emailVerified: boolean },
  maintenant = new Date(),
): boolean {
  const {caseId, operateurUid, expireA}=configuration;
  const idValide=(valeur: unknown): valeur is string =>
    typeof valeur==="string" && /^[-_a-zA-Z0-9]{1,128}$/.test(valeur);
  if (!idValide(caseId) || !idValide(operateurUid) || !expireA ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(expireA) ||
      entree.caseId!==caseId || entree.uid!==operateurUid ||
      entree.admin!==true || entree.emailVerified!==true) return false;
  const expiration=Date.parse(expireA);
  const restant=expiration-maintenant.getTime();
  return Number.isFinite(restant) && restant>0 && restant<=24*60*60*1000;
}
