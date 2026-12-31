/**
 * Lecture d'un rapport de violation CSP (formats « csp-report » et
 * « reports+json »), réduit à ce qui sert à corriger la liste autorisée :
 * directive, domaine bloqué (sans chemin), libellé de route connu (aucun segment dynamique).
 * Pur, sans import (tests/unit/csp-rapport.test.ts).
 */
export function resumeViolationCsp(brut: string): { directive: string; bloque: string; page: string } | null {
  let d: any;
  try { d = JSON.parse(brut); } catch { return null; }
  const r = Array.isArray(d) ? d[0]?.body : d?.["csp-report"] ?? d?.body ?? d;
  if (!r || typeof r !== "object") return null;
  const directive = String(r["effective-directive"] || r.effectiveDirective || r["violated-directive"] || "").split(" ")[0].slice(0, 40);
  if (!directive) return null;
  const brutBloque = String(r["blocked-uri"] ?? r.blockedURL ?? "");
  let bloque = brutBloque.slice(0, 60);
  try { if (/^[a-z]+:\/\//i.test(brutBloque)) bloque = new URL(brutBloque).origin; } catch { /* garder tel quel */ }
  let page = "";
  try {
    const chemin = new URL(String(r["document-uri"] ?? r.documentURL ?? "")).pathname;
    // Ne jamais stocker de segment dynamique, même sans paramètres.
    if (chemin === "/payer" || chemin.startsWith("/payer/")) page = "/payer";
    else if (["/", "/contact", "/borne", "/planning"].includes(chemin)) page = chemin;
  } catch { page = ""; }
  return { directive, bloque: bloque || "(inline)", page };
}
