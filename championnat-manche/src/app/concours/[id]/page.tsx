"use client";
/** Un concours : mes équipes (chaque club), organisation (club qui accueille), horaires publiés, ma journée, feuille de table. */
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "@/lib/session";
import { ecouterUnConcours, lireHoraires, type HorairesRanges } from "@/lib/donnees";
import type { Concours } from "@/moteur/preparation";
import { dateLongue, STATUTS } from "@/components/ui";
import MesEquipes from "@/components/MesEquipes";
import Organisation from "@/components/Organisation";
import { TableauHoraires } from "@/components/TableauHoraires";
import MaJournee from "@/components/MaJournee";
import FeuilleTable from "@/components/FeuilleTable";

type Onglet = "equipes" | "organisation" | "horaires" | "journee" | "table";

export default function PageConcours({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { clubs, mesClubs, admin } = useSession();
  const [concours, setConcours] = useState<Concours | null | undefined>(undefined);
  const [onglet, setOnglet] = useState<Onglet | null>(null);
  const [clubId, setClubId] = useState("");
  const [h, setH] = useState<HorairesRanges | null>(null);
  useEffect(() => ecouterUnConcours(id, setConcours), [id]);
  useEffect(() => { if (!clubId && mesClubs[0]) setClubId(mesClubs[0].id); }, [mesClubs, clubId]);
  useEffect(() => { if (concours?.statut === "publie") lireHoraires(id).then(setH); }, [id, concours?.statut]);

  if (concours === undefined) return <p className="text-slate-500">Chargement…</p>;
  if (concours === null) return <p>Concours introuvable. <Link href="/">Retour</Link></p>;

  const hote = admin || mesClubs.some((c) => c.id === concours.clubHoteId);
  const onglets: { id: Onglet; libelle: string }[] = [
    ...(mesClubs.length ? [{ id: "equipes" as const, libelle: "Mes équipes" }] : []),
    ...(hote ? [{ id: "organisation" as const, libelle: "Organisation" }] : []),
    { id: "horaires", libelle: "Horaires" },
    ...(h?.publie && mesClubs.length ? [{ id: "journee" as const, libelle: "Ma journée" }] : []),
    ...(h?.publie && hote ? [{ id: "table" as const, libelle: "Feuille de table" }] : []),
  ];
  const actif = onglet ?? (concours.statut === "publie" ? "horaires" : onglets[0].id);
  const club = mesClubs.find((c) => c.id === clubId) || mesClubs[0];

  return (
    <div className="flex flex-col gap-5">
      <div className="pas-imprime">
        <Link href="/" className="text-sm">← Tous les concours</Link>
        <h1 className="mt-1 text-2xl font-semibold text-marine">{concours.nom}</h1>
        <p className="text-sm text-slate-600">
          {dateLongue(concours.date)} · chez {clubs.find((c) => c.id === concours.clubHoteId)?.nom || "?"} ·{" "}
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUTS[concours.statut].classe}`}>{STATUTS[concours.statut].libelle}</span>
        </p>
      </div>
      <h1 className="imprime-seul text-xl font-semibold">{concours.nom} — {dateLongue(concours.date)}</h1>

      <nav className="pas-imprime -mx-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4">
        {onglets.map((o) => (
          <button key={o.id} type="button" onClick={() => setOnglet(o.id)}
            className={`-mb-px shrink-0 whitespace-nowrap rounded-t-lg border-b-2 px-3 py-2 text-sm font-semibold ${actif === o.id ? "border-marine text-marine" : "border-transparent text-slate-500"}`}>
            {o.libelle}
          </button>
        ))}
      </nav>

      {(actif === "equipes" || actif === "journee") && club && mesClubs.length > 1 && (
        <select value={club.id} onChange={(e) => setClubId(e.target.value)} className="pas-imprime self-start rounded-lg border border-slate-300 bg-white px-3 py-2">
          {mesClubs.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
        </select>
      )}
      {actif === "equipes" && club && <MesEquipes concours={concours} club={club} />}
      {actif === "journee" && club && h?.publie && <MaJournee concours={concours} club={club} h={h} />}
      {actif === "table" && hote && h?.publie && <FeuilleTable concoursId={concours.id} h={h} clubs={clubs} pistes={concours.pistes} />}
      {actif === "organisation" && hote && <Organisation concours={concours} clubs={clubs} />}
      {actif === "horaires" && (
        h?.publie ? (
          <>
            <button type="button" onClick={() => window.print()} className="pas-imprime self-start rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">🖨️ Imprimer</button>
            <TableauHoraires h={h} clubs={clubs} monClubId={club?.id} />
          </>
        ) : <p className="text-slate-500">Les horaires ne sont pas encore publiés par le club qui accueille.</p>
      )}
    </div>
  );
}
