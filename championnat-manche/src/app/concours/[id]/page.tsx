"use client";
/** Un concours : mes équipes (chaque club), organisation (club qui accueille), horaires publiés, ma journée, feuille de table. */
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "@/lib/session";
import { ecouterHoraires, ecouterResultats, ecouterUnConcours, type HorairesRanges } from "@/lib/donnees";
import Resultats from "@/components/Resultats";
import type { ResultatsConcours } from "@/moteur/classement";
import JourJ from "@/components/JourJ";
import { ListeJeux } from "@/components/ListeJeux";
import type { Concours } from "@/moteur/preparation";
import { Bandeau, dateLongue, STATUTS } from "@/components/ui";
import MesEquipes from "@/components/MesEquipes";
import Organisation from "@/components/Organisation";
import { TableauHoraires } from "@/components/TableauHoraires";
import MaJournee from "@/components/MaJournee";
import { Changement, Onglets } from "@/components/Animations";
import FeuilleTable from "@/components/FeuilleTable";

type Onglet = "equipes" | "organisation" | "horaires" | "journee" | "table" | "resultats";

export default function PageConcours({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { clubs, mesClubs, admin } = useSession();
  const [concours, setConcours] = useState<Concours | null | undefined>(undefined);
  const [onglet, setOnglet] = useState<Onglet | null>(null);
  const [clubId, setClubId] = useState("");
  const [h, setH] = useState<HorairesRanges | null>(null);
  const [r, setR] = useState<ResultatsConcours | null>(null);
  useEffect(() => ecouterUnConcours(id, setConcours), [id]);
  useEffect(() => ecouterResultats(id, setR), [id]);
  useEffect(() => { if (!clubId && mesClubs[0]) setClubId(mesClubs[0].id); }, [mesClubs, clubId]);
  // Horaires en direct (retards du jour J) dès qu'ils sont publiés.
  useEffect(() => (concours?.statut === "publie" ? ecouterHoraires(id, setH) : undefined), [id, concours?.statut]);

  if (concours === undefined) return <p className="text-slate-500">Chargement…</p>;
  if (concours === null) return <p>Concours introuvable. <Link href="/">Retour</Link></p>;

  const hote = admin || mesClubs.some((c) => c.id === concours.clubHoteId);
  const onglets: { id: Onglet; libelle: string }[] = [
    ...(mesClubs.length ? [{ id: "equipes" as const, libelle: "Mes équipes" }] : []),
    ...(hote ? [{ id: "organisation" as const, libelle: "Organisation" }] : []),
    { id: "horaires", libelle: "Horaires" },
    ...(h?.publie && mesClubs.length ? [{ id: "journee" as const, libelle: "Ma journée" }] : []),
    ...(h?.publie && hote ? [{ id: "table" as const, libelle: "Feuille de table" }] : []),
    ...((h?.publie && hote) || r?.publie ? [{ id: "resultats" as const, libelle: "Résultats" }] : []),
  ];
  const actif = onglet ?? (concours.statut === "publie" ? "horaires" : onglets[0].id);
  const club = mesClubs.find((c) => c.id === clubId) || mesClubs[0];

  return (
    <div className="flex flex-col gap-5">
      <div className="pas-imprime">
        <Link href="/" className="text-sm font-medium no-underline">← Tous les concours</Link>
        <div className="mt-2">
          <Bandeau titre={concours.nom} sousTitre={`${dateLongue(concours.date)} · chez ${clubs.find((c) => c.id === concours.clubHoteId)?.nom || "?"}`}
            droite={<span className={`rounded-full px-3 py-1 text-sm font-semibold ${STATUTS[concours.statut].classe}`}>{STATUTS[concours.statut].libelle}</span>} />
        </div>
      </div>
      <h1 className="imprime-seul text-xl font-semibold">{concours.nom} — {dateLongue(concours.date)}</h1>

      <nav className="pas-imprime defile -mx-4 overflow-x-auto px-4">
        <Onglets onglets={onglets} actif={actif} onChange={setOnglet} />
      </nav>

      <Changement cle={actif} className="flex flex-col gap-5">
      {(actif === "equipes" || actif === "journee") && club && mesClubs.length > 1 && (
        <select value={club.id} onChange={(e) => setClubId(e.target.value)} className="pas-imprime self-start rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
          {mesClubs.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
        </select>
      )}
      {actif === "equipes" && <ListeJeux concours={concours} replie />}
      {actif === "equipes" && club && <MesEquipes concours={concours} club={club} />}
      {actif === "journee" && club && h?.publie && <MaJournee concours={concours} club={club} h={h} />}
      {actif === "table" && hote && h?.publie && <FeuilleTable concoursId={concours.id} h={h} clubs={clubs} pistes={concours.pistes} />}
      {actif === "organisation" && hote && <Organisation concours={concours} clubs={clubs} />}
      {actif === "resultats" && <Resultats concours={concours} clubs={clubs} h={h} r={r} hote={hote} />}
      {actif === "horaires" && (
        h?.publie ? (
          <>
            {hote && <JourJ concoursId={concours.id} h={h} />}
            <button type="button" onClick={() => window.print()} className="pas-imprime self-start rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium shadow-sm transition hover:border-marine/30">🖨️ Imprimer</button>
            <TableauHoraires h={h} clubs={clubs} monClubId={club?.id} />
            <ListeJeux concours={concours} />
          </>
        ) : <><p className="text-slate-500">Les horaires ne sont pas encore publiés par le club qui accueille.</p><ListeJeux concours={concours} /></>
      )}
      </Changement>
    </div>
  );
}
