/**
 * Un encaissement ne dépasse pas le reste dû de sa facture (19/12/2026 :
 * 470 € encaissés sur une facture de 349 €, sans un mot). L'argent en trop
 * se met sur l'autre facture qu'il paie, ou se rend en avoir.
 *
 * Exception : un virement lu sur le relevé (`bankLineKey`) est de l'argent
 * réellement arrivé, il s'encaisse tel quel.
 *
 * Pur, sans import (tests/unit/encaissement-plafond.test.ts).
 */
const c = (n: number) => Math.round((Number(n) || 0) * 100);

export function refusDepassement(totalTTC: number, dejaEncaisse: number, montant: number): string | null {
  if (!(montant > 0) || !(c(totalTTC) > 0)) return null;
  const reste = Math.max(0, c(totalTTC) - c(dejaEncaisse));
  if (c(montant) <= reste) return null;
  const e = (cents: number) => `${(cents / 100).toFixed(2).replace(".", ",")} €`;
  return reste === 0
    ? `Cette facture (${e(c(totalTTC))}) est déjà entièrement réglée : rien n'a été encaissé. Si la famille a payé autre chose, encaissez-le sur la bonne facture.`
    : `Le montant (${e(c(montant))}) dépasse le reste dû de la facture (${e(reste)}) : rien n'a été encaissé. Encaissez ${e(reste)} ici, et le reste (${e(c(montant) - reste)}) sur l'autre facture qu'il règle, ou en avoir.`;
}
