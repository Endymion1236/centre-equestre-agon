import { createHash } from "node:crypto";

export const PLAFOND = 5000;
type Version = { id: string; seconds: number; nanoseconds: number };
export type Repere = Readonly<{ schema: 1; nombre: number; empreinte: string }>;
type Refus = "incomplet" | "version_invalide";

export function mesurer(versions: readonly Version[], complet: boolean):
  { ok: true; repere: Repere } | { ok: false; raison: Refus } {
  if (!complet || versions.length > PLAFOND) return { ok: false, raison: "incomplet" };
  const ids = new Set<string>();
  for (const { id, seconds, nanoseconds } of versions) {
    if (typeof id !== "string" || !id || id.includes("/") || ids.has(id) ||
        !Number.isSafeInteger(seconds) || !Number.isInteger(nanoseconds) || nanoseconds < 0 || nanoseconds > 999_999_999)
      return { ok: false, raison: "version_invalide" };
    ids.add(id);
  }
  const ordre = versions.slice().sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const h = createHash("sha256").update("assistant-repere-de-lecture-v1\n");
  for (const v of ordre) h.update(JSON.stringify([v.id, v.seconds, v.nanoseconds]) + "\n");
  return { ok: true, repere: { schema: 1, nombre: ordre.length, empreinte: h.digest("hex") } };
}
