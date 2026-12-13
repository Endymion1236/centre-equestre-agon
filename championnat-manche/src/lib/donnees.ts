"use client";
/** Lectures et écritures Firestore du championnat (les règles de sécurité sont dans firestore.rules). */
import { collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import { db } from "./firebase";
import type { Club, Concours, Engagement } from "@/moteur/preparation";
import type { Horaires } from "@/moteur/horaires";
import type { Retard } from "@/moteur/direct";
import { journeeVide, type Journee } from "@/moteur/journee";
import { effectifVide, type Effectif } from "@/moteur/effectif";
import type { Paiements } from "@/moteur/suivi";
import type { ResultatsConcours } from "@/moteur/classement";

/** Horaires rangés : le résultat, les équipes (noms seulement) et l'état de publication. */
export interface HorairesRanges {
  resultat: Horaires;
  equipes: { id: string; nom: string; clubId: string; epreuveId: string }[];
  trajets: Record<string, number>;
  publie: boolean;
  calculeLe?: string;
  publieLe?: string | null;
  /** Retards annoncés le jour J (déjà appliqués aux heures des manches). */
  retards?: Retard[];
  /** Noms des clubs et du concours, pour la page publique des familles (sans connexion). */
  nomsClubs?: Record<string, string>;
  concours?: { nom: string; date: string; lieu: string; pistes: number };
}

export const idSur = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || `x${Date.now()}`;

export function ecouterConcours(rappel: (c: Concours[]) => void) {
  return onSnapshot(query(collection(db, "concours"), orderBy("date")), (s) => rappel(s.docs.map((d) => ({ ...(d.data() as Concours), id: d.id }))), () => rappel([]));
}
export function ecouterUnConcours(id: string, rappel: (c: Concours | null) => void) {
  return onSnapshot(doc(db, "concours", id), (d) => rappel(d.exists() ? { ...(d.data() as Concours), id: d.id } : null), () => rappel(null));
}
export const enregistrerConcours = (c: Concours) => setDoc(doc(db, "concours", c.id), { ...c, majLe: serverTimestamp() });
export const majConcours = (id: string, champs: Partial<Concours>) => updateDoc(doc(db, "concours", id), { ...champs, majLe: serverTimestamp() } as any);
export const supprimerConcours = (id: string) => deleteDoc(doc(db, "concours", id));

export const enregistrerClub = (c: Club) => setDoc(doc(db, "clubs", c.id), { nom: c.nom, commune: c.commune || "", lat: c.lat ?? null, lon: c.lon ?? null, responsables: c.responsables.map((x) => x.trim().toLowerCase()).filter(Boolean) });
export const supprimerClub = (id: string) => deleteDoc(doc(db, "clubs", id));

export async function lireEngagement(concoursId: string, clubId: string): Promise<Engagement> {
  const d = await getDoc(doc(db, "concours", concoursId, "engagements", clubId));
  return d.exists() ? { clubId, equipes: (d.data() as any).equipes || [] } : { clubId, equipes: [] };
}
/** Tous les engagements d'un concours (club qui accueille, coordinateurs). */
export async function lireEngagements(concoursId: string): Promise<Engagement[]> {
  const s = await getDocs(collection(db, "concours", concoursId, "engagements"));
  return s.docs.map((d) => ({ clubId: d.id, equipes: (d.data() as any).equipes || [] }));
}
export const enregistrerEngagement = (concoursId: string, e: Engagement, email: string | null) =>
  setDoc(doc(db, "concours", concoursId, "engagements", e.clubId), { clubId: e.clubId, equipes: e.equipes, majLe: serverTimestamp(), majPar: email || "" });

export async function lireHoraires(concoursId: string): Promise<HorairesRanges | null> {
  try {
    const d = await getDoc(doc(db, "concours", concoursId, "horaires", "actuel"));
    return d.exists() ? (d.data() as HorairesRanges) : null;
  } catch { return null; } // pas encore publiés : lecture refusée aux autres clubs
}
/** Horaires en direct : chaque retard annoncé arrive aussitôt sur les téléphones. */
export function ecouterHoraires(concoursId: string, rappel: (h: HorairesRanges | null) => void) {
  return onSnapshot(doc(db, "concours", concoursId, "horaires", "actuel"), (d) => rappel(d.exists() ? (d.data() as HorairesRanges) : null), () => rappel(null));
}
export const enregistrerHoraires = (concoursId: string, h: HorairesRanges) =>
  setDoc(doc(db, "concours", concoursId, "horaires", "actuel"), { ...h, majLe: serverTimestamp() });

/** Position d'une commune (Base Adresse Nationale, service public gratuit). */
export async function positionCommune(commune: string): Promise<{ lat: number; lon: number; libelle: string } | null> {
  const r = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(commune)}&type=municipality&limit=1`);
  if (!r.ok) return null;
  const f = (await r.json())?.features?.[0];
  return f ? { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], libelle: `${f.properties.city} (${f.properties.postcode})` } : null;
}

/** « Ma journée » d'un club : rôles par passage et par session (lue aussi par le club qui accueille). */
export async function lireJournee(concoursId: string, clubId: string): Promise<Journee> {
  const d = await getDoc(doc(db, "concours", concoursId, "journees", clubId));
  return d.exists() ? { ...journeeVide(clubId), ...(d.data() as Partial<Journee>), clubId } : journeeVide(clubId);
}
export async function lireJournees(concoursId: string): Promise<Journee[]> {
  const s = await getDocs(collection(db, "concours", concoursId, "journees"));
  return s.docs.map((d) => ({ ...journeeVide(d.id), ...(d.data() as Partial<Journee>), clubId: d.id }));
}
export const enregistrerJournee = (concoursId: string, j: Journee, email: string | null) =>
  setDoc(doc(db, "concours", concoursId, "journees", j.clubId), { ...j, majLe: serverTimestamp(), majPar: email || "" });

/** Mémoire du club (cavaliers, années de naissance, poneys, équipes) d'un concours à l'autre. */
export async function lireEffectif(clubId: string): Promise<Effectif> {
  const d = await getDoc(doc(db, "effectifs", clubId));
  return d.exists() ? { ...effectifVide(clubId), ...(d.data() as Partial<Effectif>), clubId } : effectifVide(clubId);
}
export const enregistrerEffectif = (e: Effectif) => setDoc(doc(db, "effectifs", e.clubId), { ...e, majLe: serverTimestamp() });

/** Règlements des engagements, cochés par le club qui accueille (ou la coordination). */
export async function lirePaiements(concoursId: string): Promise<Paiements> {
  const d = await getDoc(doc(db, "concours", concoursId, "suivi", "paiements"));
  return d.exists() ? { clubs: (d.data() as Paiements).clubs || {} } : { clubs: {} };
}
export const enregistrerPaiements = (concoursId: string, p: Paiements) =>
  setDoc(doc(db, "concours", concoursId, "suivi", "paiements"), { ...p, majLe: serverTimestamp() });

/** Résultats d'un concours (places saisies par le club qui accueille), en direct. */
export function ecouterResultats(concoursId: string, rappel: (r: ResultatsConcours | null) => void) {
  return onSnapshot(doc(db, "resultats", concoursId), (d) => rappel(d.exists() ? (d.data() as ResultatsConcours) : null), () => rappel(null));
}
export const enregistrerResultats = (r: ResultatsConcours) => setDoc(doc(db, "resultats", r.concoursId), { ...r, majLe: serverTimestamp() });
/** Tous les résultats publiés (classement de la saison, lisible sans connexion). */
export async function lireResultatsPublies(): Promise<ResultatsConcours[]> {
  const s = await getDocs(query(collection(db, "resultats"), where("publie", "==", true)));
  return s.docs.map((d) => d.data() as ResultatsConcours).sort((a, b) => a.date.localeCompare(b.date));
}
