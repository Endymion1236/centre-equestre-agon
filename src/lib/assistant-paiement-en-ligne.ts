/** Les commandes du pilote ne sont PAS placées dans le circuit CAWL. */
export const MESSAGE_STAGE_ASSISTANT_PAIEMENT =
  "Le paiement en ligne n’est pas encore ouvert pour cette réservation. Contacte le club avant de régler.";

export function estCommandeStageAssistant(id: unknown, commande?: unknown): boolean {
  return (typeof id === "string" && /^asst_[a-f0-9]{64}$/.test(id)) ||
    Boolean(commande && typeof commande === "object" && "source" in commande && commande.source === "assistant-stage");
}

export const MESSAGE_STAGE_ASSISTANT_BUREAU = "Cette réservation de stage par chèque doit être traitée par le bureau.";

export function statutChequeAssistant(commande: {
  status?: string; assistantRetenueJusquAu?: string;
  assistantReceptionCheque?: { decision?: string };
  assistantPlacesConfirmeesLe?: unknown; needsReview?: boolean;
}, maintenant = Date.now()) {
  const date = Date.parse(commande.assistantRetenueJusquAu ?? "");
  if (commande.needsReview === true || commande.assistantReceptionCheque?.decision === "a_verifier") return "bureau";
  if (commande.assistantReceptionCheque?.decision === "confirme" && commande.assistantPlacesConfirmeesLe && commande.status === "paid")
    return "confirme";
  if (commande.assistantReceptionCheque || commande.status === "paid" || commande.status === "partial") return "bureau";
  if (commande.status === "cancelled") return "annule";
  if (commande.status === "expired" || (Number.isFinite(date) && date <= maintenant)) return "expire";
  return commande.status === "pending" && Number.isFinite(date) ? "attendu" : "bureau";
}
