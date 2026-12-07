// Catégories de contrôle, pas des comptes FEC ni une preuve de règlement bancaire.
const groupesModes = {
  argent: ["especes", "cheque", "cb_terminal", "cb_online", "cb", "cb_cawl", "virement", "sepa", "prelevement_sepa"],
  cheque_differe: ["cheque_differe"],
  ancv_a_encaisser: ["cheque_vacances", "cheque_vacances_connect", "ancv"],
  pass_sport_a_recevoir: ["pass_sport"],
  remboursement: ["remboursement_virement", "remboursement_cheque", "remboursement_especes", "remboursement_cb"],
  avoir_ou_bon: ["avoir"],
} as const;
const naturesParMode = new Map<string, keyof typeof groupesModes>();
for (const [nature, modes] of Object.entries(groupesModes)) {
  for (const mode of modes) naturesParMode.set(mode, nature as keyof typeof groupesModes);
}
export function natureDiagnosticReprise(r: { mode?: unknown; isAvoir?: unknown; isApportCaisse?: unknown; isVersementBanque?: unknown }) {
  const { mode, isAvoir, isApportCaisse: apport, isVersementBanque: versement } = r;
  if ([isAvoir, apport, versement].some(v => v !== undefined && typeof v !== "boolean")) return "a_classer";
  if ((apport && versement) || ((apport || versement) && (mode !== "especes" || isAvoir))) return "a_classer";
  if (apport) return "apport_caisse";
  if (versement) return "versement_banque";
  if (mode === "avoir" || isAvoir) return "avoir_ou_bon";
  return typeof mode === "string" ? naturesParMode.get(mode) ?? "a_classer" : "a_classer";
}
