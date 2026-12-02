/** Import des débits : lecture stricte et rapprochement sans mutation.
 * Les centimes sont entiers ; aucun mouvement illisible n'est omis silencieusement. */
import { estCreditReleve } from "./import-releve-pages";
import { fournisseurNormalise } from "./doublons-depenses";
import { compteBanque } from "./plan-comptable-achats";
import { posteCommissionCarte, POSTE_HORS_DEPENSES, POSTES_DEPENSES, estVersementCompteFfe } from "./postes-depenses";
import { CATEGORIE_PERSONNELLE, CATEGORIE_IMMOBILISATION, CATEGORIE_COMPTE_FFE } from "./tableau-depenses";
import { CATEGORIE_REMBOURSEMENT_FAMILLE } from "./remboursement-famille";

export class ErreurImportBancaire extends Error {}
export const CATEGORIES_IMPORT = [...POSTES_DEPENSES.map(p => p.nom), CATEGORIE_IMMOBILISATION, CATEGORIE_COMPTE_FFE, "Salaires", "Cotisations sociales", "Virements internes", CATEGORIE_REMBOURSEMENT_FAMILLE, "Emprunts", CATEGORIE_PERSONNELLE, POSTE_HORS_DEPENSES];
/** `posteChoisi` : catégorie corrigée à la main sur la lecture du relevé — elle passe avant la mémoire des choix. */
export type OperationImport = { ref: string; date: string; libelle: string; centimes: number; poste: string; posteChoisi?: boolean };
export type SourceImport = { format: "csv" | "pdf"; empreinte: string; compte: string; nom: string; debut: string; fin: string; operations: OperationImport[]; credits: number; creditsCentimes: number };
export type ExistanteImport = { id: string; collection: "depenses" | "mouvements-rapprochement"; dateOperation: string; mois: string; fournisseur: string; montant: number; compte?: string; compteBanqueConfirme?: string; sourceOperation?: string; source?: string; origineBancaire?: string; poste: string; rapprochementExclu?: boolean; archive?: boolean; dateEstimee?: boolean };
export type DecisionImport = { mode?: "lier" | "nouveau" | "ignorer"; cible?: string; motif?: string; poste?: string };
export type DecisionsImport = Record<string, DecisionImport>;
export type LienImport = { cible: string; date: string; centimes: number; libelle: string; ignore?: boolean };
export type LignePlanImport = { operation: OperationImport; etat: "nouveau" | "rapproche" | "deja" | "ambigu" | "ignore" | "archive"; cible: string | null; motif: string; candidats: ExistanteImport[]; manuel: boolean; corrigerDate?: boolean;
  /** Une trace de l'import précédent couvre déjà cette ligne : rien à réécrire. */
  lienConnu?: boolean;
  /** La place de la ligne (`ref`) porte la trace d'une AUTRE ligne : la sienne s'enregistre sous `cleLienSecondaire`. */
  refOccupee?: boolean;
  /** Catégorie reprise des choix précédents pour ce fournisseur (à la place de la proposition de la lecture). */
  posteMemoire?: boolean };
/**
 * Un PDF est relu à chaque import, et la lecture varie : « Virement Perrine
 * Duchatel » puis « Perrine Duchatel », ou une ligne de plus qui décale les
 * suivantes. La trace d'un import (`imports-bancaires-liens`) est rangée sous
 * la place de la ligne (page:rang) ; quand la place ne correspond plus, la
 * ligne est retrouvée par son contenu. Clé de secours, déterministe, quand
 * la place est prise par une autre ligne.
 */
export const cleLienSecondaire = (o: Pick<OperationImport, "ref" | "date" | "centimes">) => `${o.ref}|${o.date}|${o.centimes}`;
export const dateImportValide = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
function dateCsv(s: string) {
  const fr = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const d = fr ? `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}` : s;
  if (!dateImportValide(d)) throw new ErreurImportBancaire(`Date bancaire invalide : ${s}.`);
  return d;
}
function argent(s: string, vide = true) {
  const t = s.replace(/[ \u00a0\u202f€]/g, "").replace(/EUR$/i, "");
  if (!t && vide) return 0;
  if (!/^[+-]?\d+(?:[,.]\d{1,2})?$/.test(t)) throw new ErreurImportBancaire(`Montant bancaire illisible : ${s}.`);
  const n = Math.round(Number(t.replace(",", ".")) * 100);
  if (!Number.isSafeInteger(n) || Math.abs(n) > 1_000_000_000) throw new ErreurImportBancaire("Montant bancaire hors limite.");
  return n;
}
/** Point-virgule, tabulation ou virgule, guillemets doublés et libellés multilignes. */
function cellulesCsv(texte: string, separateur: string): string[][] {
  const rows: string[][] = []; let cells: string[] = [], cell = "", quoted = false, closed = false;
  const push = () => { cells.push(cell.trim()); cell = ""; closed = false; };
  for (let i = 0; i <= texte.length; i++) {
    const ch = i === texte.length ? "\n" : texte[i];
    if (quoted) { if (ch === '"' && texte[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') { quoted = false; closed = true; } else cell += ch; }
    else if (ch === separateur) push();
    else if (ch === "\n") { push(); if (cells.some(Boolean)) rows.push(cells); cells = []; }
    else if (ch === '"' && !cell.trim() && !closed) { cell = ""; quoted = true; }
    else if (ch === '"' || closed && ch.trim()) throw new ErreurImportBancaire("Guillemets CSV invalides.");
    else if (!closed) cell += ch;
  }
  if (quoted) throw new ErreurImportBancaire("Guillemets CSV non fermés.");
  return rows;
}
export function proposerPosteBancaire(libelle: string) {
  const commission = posteCommissionCarte(libelle); if (commission) return commission;
  if (estVersementCompteFfe(libelle)) return CATEGORIE_COMPTE_FFE;
  const n = fournisseurNormalise(libelle);
  // L'ordre compte : « Station U » est un plein de carburant, « U Express »
  // une course. Le plus spécifique passe donc avant le plus général.
  const regles: [RegExp, string][] = [
    [/\b(salaire|paie)\b/, "Salaires"], [/\b(msa|urssaf)\b/, "Cotisations sociales"],
    // Assurance d'un prêt (« ASSU. CAAE PRET PROFESSION ») : une assurance, pas
    // une échéance d'emprunt à ventiler capital / intérêts (novembre 2026).
    [/\b(assu|assur|assurance)\b.*\b(pret|emprunt)\b/, "Assurances"],
    [/\b(pret|emprunt)\b/, "Emprunts"],
    // Argent rendu à une famille (septembre 2026 : « remboursement promenade non effectuee »).
    [/\bremboursement (promenade|balade|stage|cours|seance|inscription|forfait|anniversaire)\b/, CATEGORIE_REMBOURSEMENT_FAMILLE],
    [/\b(agrial|nutrea|lamaison|lacolley|picotin|foin|paille|granules|copeaux|litiere|point vert)\b/, "Aliments, litières, paille"],
    [/\b(marechal|ferrure|parage|tabac)\b/, "Maréchalerie & travail des chevaux"],
    [/\b(veterinaire|veterinaires|vetodiag|pommiers|pharmacie)\b/, "Vétérinaire & santé des chevaux"],
    [/\b(edf|engie|saur|veolia|enercoop|energie d ici|electricite)\b/, "Eau & électricité"],
    // Carburant : enseignes de station et produits pétroliers, avant les enseignes de magasin.
    [/\b(station u|station service|total|totalenergies|esso|avia|dyneff|carburant|gazole|sp95|sp98|e10|maridys)\b/, "Carburants"],
    [/\b(arval|loyer|equilocation|rex rotary|manuloc|leasing|location)\b/, "Locations & loyers"],
    [/\b(allianz|groupama|helmet|generali|axa|maif|mma|matmut|hiscox)\b/, "Assurances"],
    // La TVA n'est pas une charge ; CFE, foncier et Trésor public en sont une.
    [/\btva\b/, POSTE_HORS_DEPENSES],
    [/\b(cfe|cotisation fonciere|taxe fonciere|taxes foncieres|impot|impots|tresor public)\b/, "Impôts & taxes"],
    [/\b(ghn|pignolet|omga|api expertises|comptable|notaire|avocat|huissier|greffe)\b/, "Honoraires & gestion (compta, juridique, GHN)"],
    // Prestataires : moniteur indépendant, artisan, travaux facturés.
    [/\b(moniteur|monitrice|enseignant|coach|debourrage|dressage|prestation|sous traitance|honoraires moniteur)\b/, "Prestataires & sous-traitance (moniteurs, travaux)"],
    [/\b(macon|maconnerie|plombier|plomberie|electricien|charpente|couverture|menuiserie|terrassement|paysagiste|elagage|travaux)\b/, "Prestataires & sous-traitance (moniteurs, travaux)"],
    // Informatique : logiciels, abonnements, hébergement, télécom.
    [/\b(openai|anthropic|resend|adobe|canva|midjourney|elevenlabs|figma|notion|github|vercel|o2switch|hosteur|ovh|standardfacile|logiciel|abonnement|saas|licence logiciel|sage|microsoft|apple com|google)\b/, "Informatique, logiciels & abonnements"],
    [/\b(orange|free|bouygues|sfr|internet|fibre|telecom)\b/, "Informatique, logiciels & abonnements"],
    [/\b(point p|bricomarche|leroy merlin|castorama|weldom|mr bricolage|brico)\b/, "Fournitures & petit équipement (dont sellerie)"],
    [/\b(sellerie|padd|horze|equiclic|equi clic|decathlon|devoucoux|forestier)\b/, "Fournitures & petit équipement (dont sellerie)"],
    [/\b(garage|pneu|controle technique|carrosserie|vidange|motin|jb mega)\b/, "Entretien (bâtiments, matériel, véhicules)"],
    [/\b(printoclock|print o clock|copinew|imprimerie|flyer|regie ouest|publicite)\b/, "Publicité & communication"],
    // Dépenses manifestement privées : sorties des charges, à confirmer à l'écran.
    [/\b(hellofresh|vinted|netflix|spotify|disney|deliveroo|uber eats|amazon prime video)\b/, CATEGORIE_PERSONNELLE],
    // Restaurants, traiteurs, boulangeries : repas et réceptions.
    [/\b(restaurant|resto|brasserie|pizzeria|creperie|equinoxe|kin saya|la cale|mcdo|mcdonald|burger|kfc|traiteur|boulangerie|patisserie)\b/, "Repas, restauration & réceptions"],
    [/\b(super u|u express|uexpress|carrefour|leclerc|intermarche|lidl|aldi|amazon|temu|cdiscount)\b/, "Autres dépenses"],
  ];
  return regles.find(([re]) => re.test(n))?.[1] || POSTE_HORS_DEPENSES;
}
/**
 * Ce que le gérant a déjà décidé pour ce fournisseur.
 *
 * Les règles ci-dessus ne connaissent que les libellés prévus d'avance. Or la
 * même enseigne revient tous les mois : une fois « Cheval Énergie » classé en
 * aliments, l'import n'a aucune raison de reproposer « à classer » le mois
 * suivant. On relit donc les dépenses déjà catégorisées et on retient, par
 * fournisseur normalisé, la catégorie la plus souvent choisie — en cas
 * d'égalité, la plus récente. Rien n'est stocké : la mémoire, c'est le
 * travail déjà fait.
 *
 * Les catégories d'attente ne sont jamais mémorisées : « à classer » n'est
 * pas une décision.
 */
/**
 * Clé de mémoire d'un libellé bancaire : le fournisseur sans les préfixes de
 * la banque ni les chiffres. « PRLV CHEVAL ENERGIE 12/08 » et « CB CHEVAL
 * ENERGIE 04/09 » sont le même fournisseur ; la date collée au libellé ne
 * doit pas empêcher de le reconnaître le mois suivant.
 */
export const cleFournisseurMemoire = (libelle: string) =>
  fournisseurNormalise(libelle || "").replace(/\d+/g, " ").replace(/\s+/g, " ").trim()
    // « VIR INST vers demontcuit », « Virement émis vers … », « Prlv SEPA de … » :
    // les mots du virement ne disent pas qui est payé (02/12/2026).
    .replace(/^(?:(?:vir|virement|inst|instantane|emis|vers|recu|permanent|sepa|prlv|prelevement|cb|carte|de|du|des|a|au|pour)\s+)+/, "")
    .trim();

export function memoirePostes(existantes: ExistanteImport[]): Map<string, string> {
  const compte = new Map<string, Map<string, { n: number; date: string }>>();
  for (const e of existantes) {
    if (e.archive || e.rapprochementExclu) continue;
    const poste = e.poste;
    if (!poste || poste === POSTE_HORS_DEPENSES || !CATEGORIES_IMPORT.includes(poste)) continue;
    const cle = cleFournisseurMemoire(e.fournisseur || "");
    if (cle.length < 4) continue;
    const parPoste = compte.get(cle) || new Map<string, { n: number; date: string }>();
    const vu = parPoste.get(poste) || { n: 0, date: "" };
    parPoste.set(poste, { n: vu.n + 1, date: e.dateOperation > vu.date ? e.dateOperation : vu.date });
    compte.set(cle, parPoste);
  }
  const memoire = new Map<string, string>();
  for (const [cle, parPoste] of compte) {
    const meilleur = [...parPoste.entries()].sort((a, b) => b[1].n - a[1].n || b[1].date.localeCompare(a[1].date) || a[0].localeCompare(b[0]))[0];
    if (meilleur) memoire.set(cle, meilleur[0]);
  }
  return memoire;
}

export function lireCsvDepenses(brut: string) {
  if (brut.length > 2_000_000) throw new ErreurImportBancaire("CSV de 2 Mo maximum.");
  const texte = brut.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  // Chercher l'en-tête après les mentions du compte et de la période.
  const lines = texte.split("\n");
  const header = lines.findIndex(l => /date/i.test(l) && /libell[eé]|label|description/i.test(l) && /montant|d[eé]bit|cr[eé]dit|amount/i.test(l));
  if (header < 0) throw new ErreurImportBancaire("En-tête non reconnu. Colonnes attendues : Date, Libellé, Débit/Crédit ou Montant signé.");
  const first = lines[header], sep = first.includes(";") ? ";" : first.includes("\t") ? "\t" : ",";
  const rows = cellulesCsv(lines.slice(header).join("\n"), sep), entete = rows.shift()!.map(normal);
  const find = (rx: RegExp) => entete.findIndex(c => rx.test(c));
  let date = find(/^(datedoperation|dateoperation|datecomptable)$/); if (date < 0) date = find(/^date$/);
  const libelle = find(/^(libelle.*|label|description.*)$/), debit = find(/^debit/), credit = find(/^credit/), montant = find(/^(montant|amount|montanteur|montanteuros)$/), devise = find(/^(devise|currency)$/);
  if (date < 0 || libelle < 0 || (debit < 0 || credit < 0) && montant < 0) throw new ErreurImportBancaire("Colonnes incomplètes : une date d’opération et un montant signé ou les deux colonnes débit/crédit sont nécessaires.");
  const operations: Omit<OperationImport, "ref">[] = []; let credits = 0, creditsCentimes = 0, zeros = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (/^(solde|total)/i.test(r[0]) && !r[date]?.match(/^\d{1,4}[/-]/)) continue;
    try {
      if (r.length !== entete.length) throw new ErreurImportBancaire("Nombre de colonnes différent de l’en-tête.");
      if (devise >= 0 && r[devise] && !/^(EUR|€)$/i.test(r[devise])) throw new ErreurImportBancaire("Seules les opérations en euros sont acceptées.");
      const d = dateCsv(r[date]), label = r[libelle].replace(/\s+/g, " ").trim();
      if (!label || label.length > 500) throw new ErreurImportBancaire("Libellé absent ou trop long.");
      let net: number;
      if (debit >= 0 && credit >= 0) {
        const deb = argent(r[debit]), cred = argent(r[credit]);
        if (deb < 0 || cred < 0 || deb && cred) throw new ErreurImportBancaire("Débit et crédit doivent être positifs, sur un seul côté de la ligne.");
        net = cred - deb;
      } else net = argent(r[montant], false);
      if (net > 0) { credits++; creditsCentimes += net; }
      else if (!net) zeros++;
      else operations.push({ date: d, libelle: label, centimes: -net, poste: proposerPosteBancaire(label) });
    } catch (e) { throw new ErreurImportBancaire(`Ligne ${header + i + 2} : ${(e as Error).message}`); }
  }
  if (!operations.length) throw new ErreurImportBancaire("Ce CSV ne contient aucun débit à importer dans les dépenses.");
  if (operations.length > 2000) throw new ErreurImportBancaire("Maximum 2 000 débits par import. Choisissez une période plus courte.");
  const dates = operations.map(o => o.date).sort();
  return { operations, credits, creditsCentimes, zeros, debut: dates[0], fin: dates.at(-1)! };
}
/**
 * Référence d'une ligne de CSV bancaire, la même d'un fichier à l'autre.
 *
 * Nicolas importe chaque jour l'export CSV de la banque, qui reprend les
 * jours précédents. La référence était « empreinte du fichier : rang » :
 * chaque nouveau fichier changeait toutes les références, la trace de la
 * veille (`imports-bancaires-liens`) ne se retrouvait plus et ses choix
 * (« Lier à … ») étaient à refaire tous les jours (24/11/2026). Ici : la
 * date, le montant et le libellé de la ligne, plus son rang parmi les lignes
 * identiques du fichier (deux cafés de 2,50 € le même jour).
 */
export function refsStablesCsv(operations: Pick<OperationImport, "date" | "centimes" | "libelle">[]): string[] {
  const vus = new Map<string, number>();
  return operations.map(o => {
    const libelle = String(o.libelle ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 120);
    const base = `csv:${o.date}:${o.centimes}:${libelle}`;
    const k = vus.get(base) ?? 0;
    vus.set(base, k + 1);
    return `${base}:${k}`;
  });
}
export function verifierDecisionsImport(value: unknown, refs: Set<string>): DecisionsImport {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length > 2000) throw new ErreurImportBancaire("Choix d’import invalides.");
  for (const [ref, d] of Object.entries(value)) {
    if (!refs.has(ref) || !d || typeof d !== "object" || Array.isArray(d)) throw new ErreurImportBancaire("Choix concernant une opération absente.");
    for (const [k, v] of Object.entries(d)) {
      if (k === "mode" ? !["lier", "nouveau", "ignorer"].includes(String(v)) : k === "poste" ? !CATEGORIES_IMPORT.includes(String(v)) : k === "cible" ? typeof v !== "string" || !/^[\w-]{1,150}$/.test(v) : k === "motif" ? typeof v !== "string" || v.length > 300 : true) throw new ErreurImportBancaire("Décision d’import invalide.");
    }
  }
  return value as DecisionsImport;
}
const banque = (e: ExistanteImport) => e.compteBanqueConfirme || compteBanque(e.compte).compte;
const cle = (date: string, centimes: number, libelle: string) => `${date}|${centimes}|${fournisseurNormalise(libelle)}`;
/** Mots porteurs d'un libellé bancaire : noms et numéros, sans les mots génériques de la banque. */
const MOTS_GENERIQUES = new Set(["paiement", "par", "carte", "virement", "vir", "emis", "inst", "sepa", "prelevement", "prlv", "vers", "facture", "remboursement", "echeance", "ech", "avis", "debit", "operation", "web", "les", "des", "pour", "sur", "avec"]);
export function motsPorteurs(libelle: string): Set<string> {
  const t = String(libelle ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  return new Set(t.split(" ").filter(m => (/^\d+$/.test(m) ? m.length >= 4 : m.length >= 3) && !MOTS_GENERIQUES.has(m)));
}
/** Deux libellés de la même opération, l'un abrégé : au moins un mot porteur commun (ou l'un préfixe de l'autre, « interets » / « inter »). */
export function libellesCompatibles(a: string, b: string): boolean {
  const ma = motsPorteurs(a), mb = motsPorteurs(b);
  for (const x of ma) for (const y of mb) {
    if (x === y) return true;
    if (!/^\d/.test(x) && !/^\d/.test(y) && Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x))) return true;
  }
  return false;
}

export function rapprocherImportBancaire(source: SourceImport, existantes: ExistanteImport[], liens: Record<string, LienImport>, decisions: DecisionsImport = {}, memoireExterne?: Map<string, string>) {
  const refs = new Set(source.operations.map(o => o.ref));
  if (refs.size !== source.operations.length) throw new ErreurImportBancaire("Opération chargée deux fois dans le même import.");
  verifierDecisionsImport(decisions, refs);
  const index = new Map(existantes.map(e => [e.id, { compte: banque(e), centimes: Math.round(e.montant * 100), libelle: fournisseurNormalise(e.fournisseur), date: dateImportValide(e.dateOperation) ? Date.parse(e.dateOperation) : null }]));
  // Mémoire des catégories : les douze derniers mois quand le serveur les
  // fournit (un loyer payé le 1er n'a pas toujours un précédent dans la
  // période du relevé), sinon les opérations de la période.
  const memoire = new Map([...(memoireExterne || []), ...memoirePostes(existantes)]);
  const counts = new Map<string, number>();
  for (const o of source.operations) { const k = cle(o.date, o.centimes, o.libelle); counts.set(k, (counts.get(k) || 0) + 1); }
  // Traces des imports précédents attribuées par contenu : d'abord à sa
  // place, puis n'importe laquelle des traces de ce fichier encore libre.
  const memeLecture = (l: LienImport, o: OperationImport) => l.centimes === o.centimes && l.date === o.date
    && (l.libelle === o.libelle || fournisseurNormalise(l.libelle) === fournisseurNormalise(o.libelle) || libellesCompatibles(l.libelle, o.libelle));
  const attribues = new Map<string, LienImport>(), prises = new Set<string>();
  for (const o of source.operations) for (const k of [o.ref, cleLienSecondaire(o)]) {
    if (liens[k] && !prises.has(k) && memeLecture(liens[k], o)) { attribues.set(o.ref, liens[k]); prises.add(k); break; }
  }
  for (const o of source.operations) {
    if (attribues.has(o.ref)) continue;
    const k = Object.keys(liens).find(k => !prises.has(k) && memeLecture(liens[k], o));
    if (k) { attribues.set(o.ref, liens[k]); prises.add(k); }
  }
  const lignes: LignePlanImport[] = source.operations.map(operation => {
    const o = operation, d = decisions[o.ref] || {};
    // La trace rangée à la place de cette ligne mais qui ne lui correspond pas.
    const tracePlace = liens[o.ref] && !prises.has(o.ref) ? liens[o.ref] : undefined;
    const refOccupee = !!liens[o.ref] && !attribues.has(o.ref);
    let lien = attribues.get(o.ref);
    const libelleNormalise = fournisseurNormalise(o.libelle), dateMs = Date.parse(o.date);
    // Priorité : le choix explicite de cet import (ou la catégorie corrigée à
    // la main sur la lecture), puis ce que le gérant a déjà décidé pour ce
    // fournisseur, puis la proposition de la lecture ou du libellé. Avant le
    // 02/12/2026, la mémoire ne servait que si la lecture ne proposait rien :
    // le loyer classé « Locations & loyers » revenait en « Autres dépenses ».
    const posteMemorise = d.poste || o.posteChoisi ? undefined : memoire.get(cleFournisseurMemoire(o.libelle));
    const posteMemoire = !!posteMemorise && posteMemorise !== o.poste;
    // Lecture du PDF « à classer » (elle y range emprunts, salaires, MSA) : la
    // règle du libellé reconnaît « Capital prêt … » ou « Intérêts prêt … » (Emprunts).
    const posteRegle = !d.poste && !o.posteChoisi && !posteMemorise && o.poste === POSTE_HORS_DEPENSES ? proposerPosteBancaire(o.libelle) : POSTE_HORS_DEPENSES;
    const r: LignePlanImport = { operation: { ...o, poste: d.poste || posteMemorise || (posteRegle !== POSTE_HORS_DEPENSES ? posteRegle : o.poste) }, etat: "nouveau", cible: null,
      motif: posteMemoire ? "Nouveau mouvement · catégorie reprise de vos choix précédents pour ce fournisseur." : "Nouveau mouvement.", candidats: [], manuel: false, ...(posteMemoire ? { posteMemoire } : {}) };
    const sameAmount = (e: ExistanteImport) => index.get(e.id)!.centimes === o.centimes;
    const sameLabel = (e: ExistanteImport) => !!index.get(e.id)!.libelle && index.get(e.id)!.libelle === libelleNormalise;
    const inAccount = (e: ExistanteImport) => !index.get(e.id)!.compte || index.get(e.id)!.compte === source.compte;
    const proche = existantes.filter(e => inAccount(e) && (
      ((index.get(e.id)!.date !== null ? Math.abs(index.get(e.id)!.date! - dateMs) <= 3 * 86400000 : e.mois === o.date.slice(0, 7)) && (sameAmount(e) || sameLabel(e)))
      // La lecture du PDF peut se tromper de semaine : même fournisseur dans
      // la période => écart à contrôler, jamais recréation silencieuse.
      || (source.format === "pdf" && sameLabel(e) && e.dateOperation >= source.debut && e.dateOperation <= source.fin)));
    r.candidats = proche;
    if (lien) r.lienConnu = true;
    else if (refOccupee) r.refOccupee = true;
    // Trace à sa place, lecture différente : si la dépense qu'elle désigne a
    // le montant, le compte, la date (3 jours) et un mot du libellé de cette
    // ligne, c'est la même opération relue. Sinon le gérant tranche, et son
    // choix compte (avant, la ligne restait « à vérifier » quoi qu'il choisisse).
    if (tracePlace && !lien) {
      const cible = existantes.find(e => e.id === tracePlace.cible);
      // Même jour : le libellé peut avoir été lu autrement ; à 3 jours, il doit concorder.
      const relue = cible && !d.mode && sameAmount(cible) && inAccount(cible) && index.get(cible.id)!.date !== null
        && (cible.dateOperation === o.date
          || (Math.abs(index.get(cible.id)!.date! - dateMs) <= 3 * 86400000 && (sameLabel(cible) || libellesCompatibles(cible.fournisseur, o.libelle))));
      if (relue) { r.lienConnu = true; r.refOccupee = false; lien = { ...tracePlace, date: o.date, centimes: o.centimes, libelle: o.libelle }; }
      else if (!d.mode) return { ...r, etat: "ambigu", motif: "Cette source a déjà été traitée avec d’autres informations. Vérifiez la lecture, puis choisissez l’action." };
    }
    if (lien?.ignore) return { ...r, etat: "deja", motif: "Ignoré lors d’un précédent import de cette source." };
    const directe = lien ? existantes.find(e => e.id === lien.cible) : existantes.find(e => e.sourceOperation === o.ref && banque(e) === source.compte);
    if (lien || directe) {
      if (!directe) return { ...r, etat: "ambigu", motif: "Mouvement lié introuvable ou déplacé. Aucune recréation automatique." };
      if (directe.archive || directe.rapprochementExclu) return { ...r, etat: "archive", cible: directe.id, motif: "Opération archivée ou exclue : elle reste exclue." };
      // Même place du même relevé, même montant, même jour : la même opération,
      // même si la relecture abrège le libellé (« Com Carte » / « Commission
      // carte », août 2026). Le libellé n'est plus exigé ici.
      if (!sameAmount(directe) || !inAccount(directe) || (lien ? !memeLecture(lien, o) : directe.dateOperation !== o.date)) return { ...r, etat: "ambigu", cible: directe.id, motif: "Les informations diffèrent de la source déjà importée. Contrôler l’écart." };
      return { ...r, candidats: [directe], etat: "deja", cible: directe.id, motif: "Déjà importé ; catégorie et justificatifs conservés." };
    }
    // Un crédit (remise de cartes ou de chèques, prélèvements émis, virement
    // reçu) lu à tort comme un débit sur le PDF : jamais une dépense.
    if (source.format === "pdf" && !d.mode && estCreditReleve(o.libelle)) return { ...r, operation: { ...r.operation, poste: POSTE_HORS_DEPENSES }, etat: "ignore", motif: "Crédit (remise, prélèvements émis, virement reçu) lu comme un débit : écarté, ce n'est pas une dépense." };
    if (d.mode === "ignorer") return d.motif?.trim() ? { ...r, etat: "ignore", motif: d.motif.trim(), manuel: true } : { ...r, etat: "ambigu", motif: "Motif requis pour ignorer une opération." };
    if (d.mode === "lier") {
      const cible = proche.find(e => e.id === d.cible && !e.archive && !e.rapprochementExclu && sameAmount(e));
      if (!cible) return { ...r, etat: "ambigu", motif: "Choisir un mouvement proposé de même montant, actif et du même compte." };
      return { ...r, etat: "rapproche", cible: cible.id, motif: "Correspondance confirmée ; données de la dépense conservées.", manuel: true };
    }
    const exactes = proche.filter(e => banque(e) === source.compte && e.dateOperation === o.date && sameAmount(e) && sameLabel(e));
    if (d.mode === "nouveau") {
      if (!d.motif?.trim()) return { ...r, etat: "ambigu", motif: "Expliquer pourquoi ce mouvement est distinct de ceux proposés." };
      if (exactes.some(e => e.archive || e.rapprochementExclu)) return { ...r, etat: "ambigu", motif: "Une opération identique est archivée ou exclue. La contrôler avant toute recréation." };
      return { ...r, motif: `Nouveau mouvement confirmé : ${d.motif.trim()}`, manuel: true };
    }
    // Dépense déjà saisie sans sa vraie date (aucune, ou « fin de mois »
    // posée par convention, dateEstimee) : le CSV la donne. Octobre 2026 :
    // les débits d'août étaient tous au 31/08, journal Banque du FEC
    // compris. Même compte, même mois, même montant, libellé compatible et
    // une seule candidate : c'est elle, et sa date est corrigée.
    // CSV seulement : ses dates sont celles de la banque (un PDF lu peut se tromper).
    if (source.format === "csv" && !d.mode && (counts.get(cle(o.date, o.centimes, o.libelle)) || 0) === 1) {
      const sansDate = existantes.filter(e => inAccount(e) && (!banque(e) || banque(e) === source.compte) && sameAmount(e) && !e.archive && !e.rapprochementExclu
        && e.mois === o.date.slice(0, 7) && (!dateImportValide(e.dateOperation) || e.dateEstimee) && (sameLabel(e) || libellesCompatibles(e.fournisseur, o.libelle)));
      if (sansDate.length === 1 && !exactes.length) return { ...r, candidats: [sansDate[0]], etat: "rapproche", cible: sansDate[0].id, corrigerDate: true, motif: "Même compte, mois et montant ; la date du relevé remplace la date estimée. Informations existantes conservées." };
    }
    if (exactes.length === 1 && counts.get(cle(o.date, o.centimes, o.libelle)) === 1) {
      const e = exactes[0]; return { ...r, candidats: [e], etat: e.archive || e.rapprochementExclu ? "archive" : "rapproche", cible: e.id, motif: e.archive || e.rapprochementExclu ? "Déjà archivé ou exclu : aucune réactivation." : "Même compte, date, montant et fournisseur ; informations existantes conservées." };
    }
    // Relevé PDF après les CSV quotidiens : la banque abrège ses libellés
    // (« Com Carte 8067954 » pour « Commission CARTE 8067954 001 155179 01/09 »).
    // Même compte, même montant, MÊME JOUR et un mot ou numéro commun : c'est
    // la même opération. Une seule candidate, sinon le choix reste au gérant ;
    // une date décalée reste toujours à vérifier.
    // Même règle pour un CSV face à une ligne venue du relevé PDF (ou d'un
    // CSV au libellé autrement découpé) : Groupama, échéances de prêt, 11/2026.
    if ((counts.get(cle(o.date, o.centimes, o.libelle)) || 0) === 1) {
      const memeJour = proche.filter(e => banque(e) === source.compte && sameAmount(e) && !e.archive && !e.rapprochementExclu
        && e.dateOperation === o.date && libellesCompatibles(e.fournisseur, o.libelle));
      if (memeJour.length === 1) return { ...r, candidats: [memeJour[0]], etat: "rapproche", cible: memeJour[0].id, motif: "Même compte, jour et montant ; libellé abrégé par la banque. Informations existantes conservées." };
    }
    if (proche.length || (counts.get(cle(o.date, o.centimes, o.libelle)) || 0) > 1) return { ...r, etat: "ambigu", motif: "Plusieurs correspondances possibles ou un écart de date, montant ou libellé : choisir l’action." };
    return r;
  });
  if (lignes.reduce((n, l) => n + l.candidats.length, 0) > 6000) throw new ErreurImportBancaire("Trop de correspondances à vérifier. Importez une période plus courte ; aucune opération n’a été écartée.");
  // Une dépense existante ne peut absorber deux lignes du même fichier.
  const cibles = new Map<string, LignePlanImport[]>();
  for (const r of lignes) if (r.cible && ["rapproche", "deja"].includes(r.etat)) cibles.set(r.cible, [...(cibles.get(r.cible) || []), r]);
  for (const groupe of cibles.values()) if (groupe.length > 1) for (const r of groupe) { r.etat = "ambigu"; r.motif = "Deux lignes du fichier désignent la même dépense : confirmer les opérations distinctes."; }
  const retrouves = new Set(lignes.filter(r => ["rapproche", "deja", "archive"].includes(r.etat)).map(r => r.cible));
  const nonRetrouves = source.format === "pdf" ? existantes.filter(e => e.origineBancaire === "csv" && banque(e) === source.compte && !e.archive && !e.rapprochementExclu && e.dateOperation >= source.debut && e.dateOperation <= source.fin && !retrouves.has(e.id)) : [];
  return { lignes, nonRetrouves, nouveaux: lignes.filter(r => r.etat === "nouveau").length, rapproches: lignes.filter(r => r.etat === "rapproche").length,
    deja: lignes.filter(r => r.etat === "deja").length, ambigus: lignes.filter(r => r.etat === "ambigu").length,
    aEnregistrer: lignes.filter(r => ["nouveau", "rapproche", "ignore", "archive", "deja"].includes(r.etat) && !r.lienConnu && !(r.refOccupee && liens[cleLienSecondaire(r.operation)])).map(r => r.operation.ref) };
}
export type PlanImportBancaire = ReturnType<typeof rapprocherImportBancaire>;
