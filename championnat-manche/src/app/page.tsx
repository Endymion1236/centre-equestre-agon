"use client";
/** Accueil : les concours du championnat, et la mise en route au tout premier passage. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { ecouterConcours } from "@/lib/donnees";
import { useSession } from "@/lib/session";
import type { Concours } from "@/moteur/preparation";
import { dateLongue, STATUTS } from "@/components/ui";

function MiseEnRoute() {
  const { email } = useSession();
  const [nom, setNom] = useState("Championnat de la Manche 2026-2027");
  const [erreur, setErreur] = useState("");
  const creer = async () => {
    try { await setDoc(doc(db, "championnat", "config"), { nom: nom.trim() || "Championnat de la Manche", admins: [email] }); window.location.reload(); }
    catch (e: any) { setErreur(e?.message || String(e)); }
  };
  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <h1 className="text-xl font-semibold text-marine">Mise en route</h1>
      <p className="mt-2 text-sm text-slate-600">
        Le championnat n&apos;existe pas encore dans cette base. En le créant, vous (<b>{email}</b>) en devenez coordinateur :
        vous ajouterez les clubs, leurs responsables et les concours.
      </p>
      <input value={nom} onChange={(e) => setNom(e.target.value)} className="mt-4 w-full rounded-lg border border-slate-300 px-3 py-2" />
      <button type="button" onClick={() => void creer()} className="mt-3 rounded-lg bg-marine px-4 py-2 font-semibold text-white">Créer le championnat</button>
      {erreur && <p className="mt-3 text-sm text-red-700">{erreur}</p>}
    </div>
  );
}

export default function Accueil() {
  const { championnat, mesClubs, admin, clubs } = useSession();
  const [concours, setConcours] = useState<Concours[] | null>(null);
  useEffect(() => ecouterConcours(setConcours), []);
  if (championnat === null && concours !== null && concours.length === 0 && clubs.length === 0) return <MiseEnRoute />;

  const aujourdhui = new Date().toISOString().slice(0, 10);
  const avenir = (concours || []).filter((c) => c.date >= aujourdhui);
  const passes = (concours || []).filter((c) => c.date < aujourdhui).reverse();
  const nomClub = (id: string) => clubs.find((c) => c.id === id)?.nom || id;
  const mesIds = new Set(mesClubs.map((c) => c.id));

  const Carte = ({ c }: { c: Concours }) => (
    <Link href={`/concours/${c.id}`} className="block rounded-xl border border-slate-200 bg-white p-4 no-underline shadow-sm transition hover:border-marine-clair">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-semibold text-marine">{c.nom}</div>
          <div className="text-sm text-slate-600">{dateLongue(c.date)} · chez {nomClub(c.clubHoteId)}</div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {mesIds.has(c.clubHoteId) && <span className="rounded-full bg-ocre/15 px-2.5 py-1 text-xs font-semibold text-ocre">Vous accueillez</span>}
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUTS[c.statut].classe}`}>{STATUTS[c.statut].libelle}</span>
        </div>
      </div>
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      {!admin && mesClubs.length === 0 && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          Votre adresse n&apos;est rattachée à aucun club. Demandez au coordinateur du championnat de l&apos;ajouter aux responsables de votre club.
        </p>
      )}
      {mesClubs.length > 0 && <p className="text-sm text-slate-600">Vous gérez : <b>{mesClubs.map((c) => c.nom).join(", ")}</b></p>}
      <section>
        <h1 className="mb-3 text-xl font-semibold text-marine">Concours à venir</h1>
        {concours === null ? <p className="text-slate-500">Chargement…</p>
          : avenir.length ? <div className="grid gap-3">{avenir.map((c) => <Carte key={c.id} c={c} />)}</div>
          : <p className="text-slate-500">Aucun concours à venir.{admin ? " Ajoutez-les dans Coordination." : ""}</p>}
      </section>
      {passes.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold text-marine">Concours passés</h2>
          <div className="grid gap-3">{passes.map((c) => <Carte key={c.id} c={c} />)}</div>
        </section>
      )}
    </div>
  );
}
