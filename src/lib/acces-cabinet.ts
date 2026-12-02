/**
 * src/lib/acces-cabinet.ts — l'espace du cabinet comptable (demande de
 * Nicolas du 02/12/2026 : « crée un accès pour la comptable et explique-lui
 * comment récupérer toutes les pièces dont elle a besoin »).
 *
 * Pas de compte à créer : un lien personnel, `…/cabinet#<jeton>`. Le jeton
 * (32 octets aléatoires) n'est jamais conservé, seule son empreinte SHA-256
 * l'est (`acces-cabinet/actuel`, illisible depuis un navigateur) ; il voyage
 * après le « # », que le navigateur n'envoie pas au serveur ni n'écrit dans
 * les journaux, puis dans un en-tête. L'espace ne fait que télécharger le
 * colis d'un mois — le même que l'envoi mensuel (`preparerColisComptable`) :
 * il ne lit ni n'écrit rien d'autre. Nicolas peut couper l'accès ou refaire
 * un lien (l'ancien cesse de marcher).
 *
 * Sans import : lisible côté navigateur. Testé (tests/unit/acces-cabinet.test.ts).
 */

/** Premier mois tenu dans l'application (achats et banque : juillet 2026). */
export const PREMIER_MOIS_CABINET = "2026-07";

/** En-tête qui porte le jeton vers l'API de l'espace. */
export const ENTETE_JETON_CABINET = "x-acces-cabinet";

/** Un jeton bien formé : 32 octets en base64url, sans remplissage. */
export const jetonBienForme = (j: unknown): j is string => typeof j === "string" && /^[A-Za-z0-9_-]{43}$/.test(j);

/** Le lien à donner à la comptable. */
export const lienCabinet = (origine: string, jeton: string) => `${origine.replace(/\/+$/, "")}/cabinet#${jeton}`;

/** Le jeton d'un lien collé (ou le jeton seul). */
export function jetonDuLien(lien: unknown): string | null {
  const s = String(lien ?? "").trim();
  const j = s.includes("#") ? s.slice(s.lastIndexOf("#") + 1) : s;
  return jetonBienForme(j) ? j : null;
}

/** Mois du plus récent au plus ancien, de PREMIER_MOIS_CABINET au mois courant (AAAA-MM). */
export function moisDuCabinet(moisCourant: string, premier = PREMIER_MOIS_CABINET): string[] {
  if (!/^\d{4}-\d{2}$/.test(moisCourant) || moisCourant < premier) return [];
  const res: string[] = [];
  let [a, m] = moisCourant.split("-").map(Number);
  while (`${a}-${String(m).padStart(2, "0")}` >= premier) {
    res.push(`${a}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) { m = 12; a -= 1; }
  }
  return res;
}

/** Mois accepté par l'espace : bien formé, dans la liste. */
export const moisOuvertAuCabinet = (mois: unknown, moisCourant: string) =>
  typeof mois === "string" && moisDuCabinet(moisCourant).includes(mois);

/** Ce qui s'affiche à côté d'un mois. */
export function etatMoisCabinet(mois: string, moisCourant: string, transmisLe: string | null): string {
  if (mois === moisCourant) return "Mois en cours : incomplet, à reprendre après sa clôture.";
  if (transmisLe) return `Colis envoyé par email le ${transmisLe.slice(8, 10)}/${transmisLe.slice(5, 7)}/${transmisLe.slice(0, 4)} ; le télécharger ici donne l'état d'aujourd'hui.`;
  return "Pas encore envoyé par email : téléchargeable dès maintenant.";
}

/** Le mode d'emploi, écrit une fois pour la page et pour l'email d'invitation. */
export const GUIDE_CABINET: { titre: string; texte: string }[] = [
  { titre: "Ouvrir l'espace", texte: "Cliquez sur votre lien personnel (gardez-le dans vos favoris). Aucun mot de passe : le lien suffit, ne le transmettez qu'à votre équipe." },
  { titre: "Choisir le mois", texte: "Chaque mois depuis juillet 2026 a son bouton « Télécharger le colis ». Le colis est refait au moment du clic : il tient compte des corrections faites depuis le dernier envoi." },
  { titre: "Ouvrir le ZIP", texte: "Vous y trouvez le FEC du mois, le contrôle de banque, les cas particuliers, les tableaux (justificatifs, TVA, ventilation, factures, ventes, encaissements, dépenses), la synthèse PDF et, dans un second ZIP, les factures et tickets des achats." },
  { titre: "Importer le FEC", texte: "Le fichier « … FEC AAAAMMJJ » s'importe tel quel : journaux VE, RG, OD, HA et BQ, montants à virgule. Le contrôle de banque explique l'écart éventuel entre le relevé et le compte 512." },
  { titre: "Si un mois est refusé", texte: "Un FEC incomplet ou mal formé ne sort jamais : l'espace affiche alors pourquoi (relevé pas encore importé, tableau des opérations incomplet…). Prévenez le club, il complète puis le colis se télécharge." },
];

/** Accès noté (date ISO, action, mois) : les 50 derniers sont gardés. */
export interface AccesNote { at: string; action: "liste" | "colis"; mois?: string }
export const ajouterAcces = (liste: AccesNote[] | undefined, a: AccesNote, max = 50): AccesNote[] => [a, ...(liste || [])].slice(0, max);
