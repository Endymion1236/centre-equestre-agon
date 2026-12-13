"use client";
/**
 * Saisie des équipes d'un club pour un concours : épreuve, nom, cavaliers
 * (année de naissance pour l'âge), poneys. Règlement vérifié à chaque frappe.
 */
import { useEffect, useMemo, useState } from "react";
import { useSession } from "@/lib/session";
import { notifier } from "@/lib/notifier";
import { importerEquipesClub } from "@/moteur/pont";
import { enregistrerEffectif, enregistrerEngagement, lireEffectif, lireEngagement } from "@/lib/donnees";
import { equipesAReprendre, fusionnerEffectif, naissanceConnue, reprendreEquipe, type Effectif } from "@/moteur/effectif";
import { montantsClub, nomsDuClub, verifierClub, type Club, type Concours, type Engagement, type EquipeSaisie } from "@/moteur/preparation";
import { EPREUVES_2026_2027 } from "@/moteur/reglement";
import { Alertes, bouton, boutonClair, champ } from "@/components/ui";

const nouvelId = () => Math.random().toString(36).slice(2, 10);

function equipeVide(epreuveId: string): EquipeSaisie {
  const e = EPREUVES_2026_2027.find((x) => x.id === epreuveId);
  const n = e ? e.cavaliers.titulaires + e.cavaliers.remplacants : 5;
  return { id: nouvelId(), epreuveId, nom: "", cavaliers: Array.from({ length: n }, () => ({ nom: "", naissance: null })), poneys: Array.from({ length: n }, () => "") };
}

/** Change l'épreuve d'une équipe : autant de lignes que de cavaliers prévus, sans perdre un nom déjà saisi. */
function changerEpreuve(q: EquipeSaisie, epreuveId: string): EquipeSaisie {
  const v = equipeVide(epreuveId);
  const remplies = Math.max(q.cavaliers.findLastIndex((c) => c.nom.trim()), q.poneys.findLastIndex((p) => p.trim())) + 1;
  const n = Math.max(v.cavaliers.length, remplies);
  return {
    ...q, epreuveId,
    cavaliers: Array.from({ length: n }, (_, i) => q.cavaliers[i] ?? { nom: "", naissance: null }),
    poneys: Array.from({ length: n }, (_, i) => q.poneys[i] ?? ""),
  };
}

function CarteEquipe({ q, ouvertes, modifiable, onChange, onRetirer, listeId, effectif }: {
  q: EquipeSaisie; ouvertes: string[]; modifiable: boolean; listeId: string; effectif: Effectif | null;
  onChange: (q: EquipeSaisie) => void; onRetirer: () => void;
}) {
  const e = EPREUVES_2026_2027.find((x) => x.id === q.epreuveId);
  const titulaires = e?.cavaliers.titulaires ?? 4;
  return (
    <div className="carte p-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <select disabled={!modifiable} value={q.epreuveId} onChange={(ev) => onChange(changerEpreuve(q, ev.target.value))} className={champ}>
          {EPREUVES_2026_2027.filter((x) => ouvertes.includes(x.id) || x.id === q.epreuveId).map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
        </select>
        <input disabled={!modifiable} value={q.nom} onChange={(ev) => onChange({ ...q, nom: ev.target.value })} placeholder="Nom de l'équipe" className={`${champ} sm:flex-1`} />
      </div>
      <div className="mt-3 grid gap-1.5">
        <div className="grid grid-cols-[1fr_5.5rem_1fr] gap-1.5 text-xs font-semibold text-slate-500">
          <span>Cavalier (prénom nom)</span><span>Né(e) en</span><span>Poney</span>
        </div>
        {q.cavaliers.map((c, i) => (
          <div key={i} className="grid grid-cols-[1fr_5.5rem_1fr] gap-1.5">
            <input disabled={!modifiable} list={`${listeId}-cav`} value={c.nom} placeholder={i < titulaires ? "Prénom Nom" : "Remplaçant : Prénom Nom"}
              onChange={(ev) => { const cav = [...q.cavaliers]; const nom = ev.target.value; cav[i] = { ...c, nom, naissance: c.naissance ?? naissanceConnue(effectif, nom) }; onChange({ ...q, cavaliers: cav }); }} className={`${champ} min-w-0`} />
            <input disabled={!modifiable} inputMode="numeric" value={c.naissance ?? ""} placeholder="2014"
              onChange={(ev) => { const v = parseInt(ev.target.value, 10); const cav = [...q.cavaliers]; cav[i] = { ...c, naissance: Number.isFinite(v) ? v : null }; onChange({ ...q, cavaliers: cav }); }} className={`${champ} min-w-0`} />
            <input disabled={!modifiable} list={`${listeId}-pon`} value={q.poneys[i] ?? ""} placeholder={i < titulaires ? `Poney ${i + 1}` : "Poney remplaçant"}
              onChange={(ev) => { const p = [...q.poneys]; while (p.length <= i) p.push(""); p[i] = ev.target.value; onChange({ ...q, poneys: p }); }} className={`${champ} min-w-0`} />
          </div>
        ))}
      </div>
      {modifiable && <button type="button" onClick={onRetirer} className={`${boutonClair} mt-3`}>Retirer cette équipe</button>}
    </div>
  );
}

export default function MesEquipes({ concours, club }: { concours: Concours; club: Club }) {
  const { email } = useSession();
  const [eng, setEng] = useState<Engagement | null>(null);
  const [modifie, setModifie] = useState(false);
  const [message, setMessage] = useState("");
  const [effectif, setEffectif] = useState<Effectif | null>(null);
  const [collage, setCollage] = useState<string | null>(null);
  useEffect(() => { setEng(null); lireEngagement(concours.id, club.id).then(setEng).catch((e) => setMessage(String(e?.message || e))); }, [concours.id, club.id]);
  useEffect(() => { setEffectif(null); lireEffectif(club.id).then(setEffectif).catch(() => setEffectif(null)); }, [club.id]);
  const ouvertes = concours.epreuves.map((e) => e.id);
  const modifiable = concours.statut === "inscriptions";
  const alertes = useMemo(() => (eng ? verifierClub(concours, eng) : []), [concours, eng]);
  const montants = eng ? montantsClub(eng) : null;
  const nomsConcours = nomsDuClub(eng || undefined);
  // Suggestions : ce concours, puis la mémoire du club (concours précédents).
  const noms = {
    cavaliers: [...new Map([...(effectif?.cavaliers || []), ...nomsConcours.cavaliers].map((c) => [c.nom.toLowerCase(), c])).values()],
    poneys: [...new Set([...nomsConcours.poneys, ...(effectif?.poneys || [])])],
  };
  const aReprendre = eng ? equipesAReprendre(effectif, concours.epreuves.map((e) => e.id), eng.equipes) : [];
  if (!eng) return <p className="text-slate-500">Chargement…</p>;

  const changer = (equipes: EquipeSaisie[]) => { setEng({ ...eng, equipes }); setModifie(true); setMessage(""); };
  const enregistrer = async () => {
    // Noms d'équipe manquants : numérotés par épreuve.
    const equipes = eng.equipes.map((q, i) => ({ ...q, nom: q.nom.trim() || `${club.nom} ${i + 1}`, cavaliers: q.cavaliers.map((c) => ({ nom: c.nom.trim(), naissance: c.naissance ?? null })), poneys: q.poneys.map((p) => p.trim()) }));
    try { await enregistrerEngagement(concours.id, { ...eng, equipes }, email); setEng({ ...eng, equipes }); setModifie(false); setMessage("Engagements enregistrés."); }
    catch (e: any) { setMessage(`Enregistrement refusé : ${e?.message || e}`); return; }
    // Mémoire du club pour les concours suivants (un échec ici ne touche pas aux engagements).
    try { const m = fusionnerEffectif(effectif || { clubId: club.id, cavaliers: [], poneys: [], equipes: [] }, { ...eng, equipes }, concours.date); await enregistrerEffectif(m); setEffectif(m); }
    catch { /* règles pas encore à jour : la mémoire attendra */ }
    // Le club qui accueille est prévenu par email (sans bloquer la saisie).
    void notifier("engagement", concours.id, club.id);
  };

  return (
    <div className="flex flex-col gap-4">
      <datalist id={`${club.id}-cav`}>{noms.cavaliers.map((c) => <option key={c.nom} value={c.nom} />)}</datalist>
      <datalist id={`${club.id}-pon`}>{noms.poneys.map((p) => <option key={p} value={p} />)}</datalist>
      {!modifiable && <p className="rounded-lg bg-slate-100 p-3 text-sm text-slate-700">Les engagements sont clos : demandez au club qui accueille pour toute modification.</p>}
      {concours.dateLimite && modifiable && <p className="text-sm text-slate-600">Date limite d&apos;engagement : <b>{new Date(`${concours.dateLimite}T12:00:00`).toLocaleDateString("fr-FR")}</b>.</p>}
      {eng.equipes.map((q, i) => (
        <CarteEquipe key={q.id} q={q} ouvertes={ouvertes} modifiable={modifiable} listeId={club.id} effectif={effectif}
          onChange={(n) => changer(eng.equipes.map((x, j) => (j === i ? n : x)))}
          onRetirer={() => { if (confirm("Retirer cette équipe ?")) changer(eng.equipes.filter((_, j) => j !== i)); }} />
      ))}
      {modifiable && ouvertes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => changer([...eng.equipes, equipeVide(eng.equipes.at(-1)?.epreuveId || ouvertes[0])])} className={boutonClair}>+ Nouvelle équipe ou paire</button>
          {aReprendre.length > 0 && effectif && (
            <select value="" onChange={(ev) => { const q = aReprendre[Number(ev.target.value)]; if (q) changer([...eng.equipes, reprendreEquipe(q, nouvelId(), effectif)]); }}
              className={`${champ} max-w-full text-sm`} aria-label="Reprendre une équipe d'un concours précédent">
              <option value="">↺ Reprendre une équipe d&apos;un concours précédent…</option>
              {aReprendre.map((q, i) => <option key={`${q.epreuveId}|${q.nom}`} value={i}>{q.nom} — {EPREUVES_2026_2027.find((x) => x.id === q.epreuveId)?.nom}</option>)}
            </select>
          )}
          {aReprendre.length > 1 && effectif && (
            <button type="button" onClick={() => changer([...eng.equipes, ...aReprendre.map((q) => reprendreEquipe(q, nouvelId(), effectif))])} className={boutonClair}>Tout reprendre ({aReprendre.length})</button>
          )}
        </div>
      )}
      {modifiable && ouvertes.length > 0 && (collage === null
        ? <button type="button" onClick={() => setCollage("")} className="self-start text-sm text-marine-clair underline underline-offset-4">📋 Coller des équipes depuis le logiciel du club</button>
        : (
          <div className="carte flex flex-col gap-2 p-4">
            <p className="text-sm text-slate-600">Dans le logiciel du club, touchez « Copier pour le championnat », puis collez ici.</p>
            <textarea rows={3} value={collage} onChange={(e) => setCollage(e.target.value)} className={champ} placeholder="Coller ici" />
            <div className="flex gap-2">
              <button type="button" className={boutonClair} onClick={() => {
                const r = importerEquipesClub(collage, ouvertes, nouvelId);
                if (r.erreur) { setMessage(r.erreur); return; }
                const avecAnnees = effectif ? r.equipes.map((q) => ({ ...q, cavaliers: q.cavaliers.map((c) => ({ ...c, naissance: naissanceConnue(effectif, c.nom) })) })) : r.equipes;
                changer([...eng.equipes, ...avecAnnees]); setCollage(null);
                setMessage(`${r.equipes.length} équipe(s) reprise(s) : vérifiez les années de naissance et les poneys, puis enregistrez.${r.ignorees.length ? ` Non reprises : ${r.ignorees.join(" ; ")}.` : ""}`);
              }}>Reprendre ces équipes</button>
              <button type="button" className={boutonClair} onClick={() => setCollage(null)}>Annuler</button>
            </div>
          </div>
        ))}
      {modifiable && (effectif?.cavaliers.length || 0) > 0 && (
        <p className="text-xs text-slate-500">Mémoire du club : {effectif!.cavaliers.length} cavaliers et {effectif!.poneys.length} poneys proposés pendant la saisie ; l&apos;année de naissance se remplit seule.</p>
      )}
      <div>
        <h3 className="mb-2 text-xl font-bold text-marine">Règlement</h3>
        <Alertes alertes={alertes} />
      </div>
      {montants && (montants.equipes + montants.paires > 0) && (
        <p className="text-sm text-slate-700">
          {montants.equipes} équipe(s), {montants.paires} paire(s) : <b>{montants.total} €</b> d&apos;engagement
          (dont {montants.reversementFinale} € reversés pour la finale).
        </p>
      )}
      {modifiable && (
        <div className={`flex items-center gap-3 ${modifie ? "sticky bottom-3" : ""}`}>
          <button type="button" disabled={!modifie} onClick={() => void enregistrer()} className={`${bouton} shadow-lg`}>Enregistrer les engagements</button>
          {modifie && <span className="text-sm text-amber-800">Modifications non enregistrées</span>}
        </div>
      )}
      {message && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}
    </div>
  );
}
