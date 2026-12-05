/** Les commandes du pilote ne sont PAS placées dans le circuit CAWL. */
export const MESSAGE_STAGE_ASSISTANT_PAIEMENT =
  "Le paiement en ligne n’est pas encore ouvert pour cette réservation. Contacte le club avant de régler.";

export function estCommandeStageAssistant(id: unknown, commande?: unknown): boolean {
  return (typeof id === "string" && /^asst_[a-f0-9]{64}$/.test(id)) ||
    Boolean(commande && typeof commande === "object" && "source" in commande && commande.source === "assistant-stage");
}
