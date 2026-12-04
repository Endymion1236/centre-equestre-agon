export type IdentiteAssistant = {
  uid?: string;
  email?: string;
  email_verified?: boolean;
  assistantDedie?: boolean;
  admin?: boolean;
  moniteur?: boolean;
  service?: boolean;
};

const normaliserEmail = (email: string) => email.trim().toLowerCase();

export function emailVerifie(identite: IdentiteAssistant): string | null {
  return identite.email_verified === true && typeof identite.email === "string" && identite.email.trim()
    ? normaliserEmail(identite.email)
    : null;
}

export function cibleAssistantValide(uidAdmin: string, cible: IdentiteAssistant): boolean {
  return Boolean(cible.uid && cible.uid !== uidAdmin && cible.assistantDedie === true && !cible.admin && !cible.moniteur && !cible.service && emailVerifie(cible));
}

export function peutLirePlanningAssistant(
  identite: IdentiteAssistant,
  droit: { actif?: unknown; email?: unknown; planningLecture?: unknown } | undefined,
): boolean {
  const email = emailVerifie(identite);
  return Boolean(identite.uid && email && identite.assistantDedie === true && !identite.admin && !identite.moniteur && !identite.service
    && droit?.actif === true && droit.email === email && droit.planningLecture === true);
}

export function peutLireInscritsAssistant(
  identite: IdentiteAssistant,
  droit: { actif?: unknown; email?: unknown; planningLecture?: unknown; inscritsLecture?: unknown } | undefined,
): boolean {
  return peutLirePlanningAssistant(identite, droit) && droit?.inscritsLecture === true;
}

// Ne renvoyer que le nom nécessaire au pointage visuel ; pas la fiche du cavalier.
export function inscritsLectureAssistant(valeur: unknown): { nom: string }[] {
  if (!Array.isArray(valeur)) return [];
  return valeur.flatMap((inscrit: unknown) => {
    if (!inscrit || typeof inscrit !== "object" || !("childName" in inscrit)) return [];
    const nom = typeof inscrit.childName === "string" ? inscrit.childName.trim() : "";
    return nom ? [{ nom }] : [];
  });
}

function jourIso(valeur: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return null;
  const ms = Date.parse(valeur + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === valeur ? ms : null;
}

export function periodePlanningValide(debut: string, fin: string): boolean {
  const a = jourIso(debut);
  const b = jourIso(fin);
  return a !== null && b !== null && b >= a && b - a <= 13 * 86_400_000;
}

// Projection explicite : aucune identité de cavalier, donnée de contact ou liste d'inscrits.
export function creneauLectureAssistant(id: string, data: Record<string, unknown>) {
  const chaine = (cle: string) => typeof data[cle] === "string" ? data[cle] : null;
  return { id, date: chaine("date"), debut: chaine("startTime"), fin: chaine("endTime"),
    titre: chaine("activityTitle"), type: chaine("type") };
}
