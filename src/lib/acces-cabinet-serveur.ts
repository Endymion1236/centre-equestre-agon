/**
 * src/lib/acces-cabinet-serveur.ts — jeton de l'espace du cabinet
 * (règles dans lib/acces-cabinet). Seule l'empreinte SHA-256 du jeton est
 * gardée, dans `acces-cabinet/actuel` (aucune règle Firestore : lu et écrit
 * par le serveur seulement).
 */
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { ajouterAcces, jetonBienForme, type AccesNote } from "@/lib/acces-cabinet";

const ref = () => adminDb.collection("acces-cabinet").doc("actuel");
const empreinte = (jeton: string) => createHash("sha256").update(jeton).digest("hex");

export interface EtatAccesCabinet {
  actif: boolean;
  creeLe: string | null;
  coupeLe: string | null;
  acces: AccesNote[];
}

export async function etatAccesCabinet(): Promise<EtatAccesCabinet> {
  const s = await ref().get();
  const d = s.exists ? (s.data() as any) : {};
  return { actif: d.actif === true && !!d.empreinte, creeLe: d.creeLe || null, coupeLe: d.coupeLe || null, acces: Array.isArray(d.acces) ? d.acces : [] };
}

/** Nouveau jeton : l'ancien cesse de marcher. Rendu une seule fois. */
export async function creerAccesCabinet(uid: string): Promise<string> {
  const jeton = randomBytes(32).toString("base64url");
  await ref().set({ empreinte: empreinte(jeton), actif: true, creeLe: new Date().toISOString(), creePar: uid, coupeLe: null, acces: [], majLe: FieldValue.serverTimestamp() });
  return jeton;
}

export async function couperAccesCabinet(uid: string): Promise<void> {
  await ref().set({ actif: false, empreinte: null, coupeLe: new Date().toISOString(), coupePar: uid, majLe: FieldValue.serverTimestamp() }, { merge: true });
}

/** Le jeton ouvre-t-il l'espace ? Comparaison à temps constant. */
export async function jetonCabinetValide(jeton: unknown): Promise<boolean> {
  if (!jetonBienForme(jeton)) return false;
  const s = await ref().get();
  const d = s.exists ? (s.data() as any) : null;
  if (!d || d.actif !== true || typeof d.empreinte !== "string" || d.empreinte.length !== 64) return false;
  return timingSafeEqual(Buffer.from(empreinte(jeton), "hex"), Buffer.from(d.empreinte, "hex"));
}

/** Trace d'un accès (les 50 derniers), sans bloquer la réponse en cas d'échec. */
export async function noterAccesCabinet(a: Omit<AccesNote, "at">): Promise<void> {
  try {
    await adminDb.runTransaction(async (t) => {
      const s = await t.get(ref());
      const liste = s.exists ? ((s.data() as any).acces as AccesNote[]) : [];
      t.set(ref(), { acces: ajouterAcces(liste, { at: new Date().toISOString(), ...a }) }, { merge: true });
    });
  } catch (e) { console.error("[acces-cabinet] trace", (e as Error)?.message); }
}
