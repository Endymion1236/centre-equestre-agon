"use client";
/** Accueil : les concours du championnat, et la mise en route au tout premier passage. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { ecouterConcours } from "@/lib/donnees";
import { aUnMotDePasse, useSession } from "@/lib/session";
import type { Concours } from "@/moteur/preparation";
import { Bandeau, dateLongue, STATUTS } from "@/components/ui";
import { Cascade, CascadeElement } from "@/components/Animations";

function MiseEnRoute() {
  const { email } = useSession();
  const [nom, setNom] = useState("Championnat de la Manche 2026-2027");
  const [erreur, setErreur] = useState("");
  const creer = async () => {
    try { await setDoc(doc(db, "championnat", "config"), { nom: nom.trim() || "Championnat de la Manche", admins: [email] }); window.location.reload(); }
    catch (e: any) { setErreur(e?.message || String(e)); }
  };
  return (
    <div className="carte p-6">
      <h1 className="text-3xl font-bold text-marine">Mise en route</h1>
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

const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** Un concours, en carte de calendrier : le jour en grand à gauche. */
function Carte({ c, hote, accueille }: { c: Concours; hote: string; accueille: boolean }) {
  const d = new Date(`${c.date}T12:00:00`);
  const jour = d.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "");
  return (
    <Link href={`/concours/${c.id}`} className="carte group flex items-stretch overflow-hidden text-inherit no-underline">
      <div className="flex w-20 shrink-0 flex-col items-center justify-center bg-marine py-3 text-white sm:w-24">
        <span className="text-xs uppercase tracking-wide text-white/60">{jour}</span>
        <span className="titre text-4xl font-bold leading-none">{d.getDate()}</span>
        <span className="text-sm text-ocre-clair">{MOIS[d.getMonth()]}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <div className="titre text-2xl font-bold text-marine">{c.nom}</div>
          <div className="text-sm text-slate-600">chez {hote} · {dateLongue(c.date).split(" ").slice(-1)[0]}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {accueille && <span className="rounded-full bg-ocre/15 px-2.5 py-1 text-xs font-semibold text-ocre">Vous accueillez</span>}
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUTS[c.statut].classe}`}>{STATUTS[c.statut].libelle}</span>
          </div>
        </div>
        <span aria-hidden="true" className="hidden text-2xl text-slate-300 sm:inline transition group-hover:translate-x-1 group-hover:text-ocre">→</span>
      </div>
    </Link>
  );
}

/** Après une connexion par lien : proposer un mot de passe, pour ne plus attendre de lien. */
function ProposerMotDePasse() {
  const { email } = useSession();
  const [masque, setMasque] = useState(true);
  useEffect(() => {
    let plusTard = false;
    try { plusTard = sessionStorage.getItem("championnat-mdp-plus-tard") === "1"; } catch { /* */ }
    setMasque(plusTard || aUnMotDePasse(email));
  }, [email]);
  if (masque) return null;
  return (
    <div className="carte flex flex-wrap items-center justify-between gap-3 border-ocre/40 p-4">
      <p className="text-sm text-slate-700">🔑 <b>Créez un mot de passe</b> : vous vous reconnecterez sans attendre de lien par email.</p>
      <div className="flex gap-2">
        <Link href="/compte" className="rounded-xl bg-marine px-4 py-2 text-sm font-semibold text-white no-underline">Créer</Link>
        <button type="button" onClick={() => { try { sessionStorage.setItem("championnat-mdp-plus-tard", "1"); } catch { /* */ } setMasque(true); }} className="rounded-xl px-3 py-2 text-sm text-slate-500">Plus tard</button>
      </div>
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

  return (
    <div className="flex flex-col gap-7">
      <Bandeau titre="Les concours de la saison" sousTitre="Engagez vos équipes, suivez les horaires et organisez votre journée.">
        <Link href="/classement" className="mr-2 mt-4 inline-block rounded-full bg-ocre px-3 py-1 text-sm font-semibold text-marine no-underline">🏆 Classement du championnat</Link>
        {mesClubs.length > 0 && <p className="mt-4 inline-block rounded-full bg-white/10 px-3 py-1 text-sm">Vous gérez : <b>{mesClubs.map((c) => c.nom).join(", ")}</b></p>}
      </Bandeau>
      <ProposerMotDePasse />
      {!admin && mesClubs.length === 0 && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          Votre adresse n&apos;est rattachée à aucun club. Demandez au coordinateur du championnat de l&apos;ajouter aux responsables de votre club.
        </p>
      )}
      <section>
        <h2 className="mb-3 text-2xl font-bold text-marine">À venir</h2>
        {concours === null ? <p className="text-slate-500">Chargement…</p>
          : avenir.length ? <Cascade className="grid gap-3">{avenir.map((c) => <CascadeElement key={c.id} souleve className="grid"><Carte c={c} hote={nomClub(c.clubHoteId)} accueille={mesIds.has(c.clubHoteId)} /></CascadeElement>)}</Cascade>
          : <p className="text-slate-500">Aucun concours à venir.{admin ? " Ajoutez-les dans Coordination." : ""}</p>}
      </section>
      {passes.length > 0 && (
        <section>
          <h2 className="mb-3 text-2xl font-bold text-slate-500">Passés</h2>
          <Cascade className="grid gap-3">{passes.map((c) => <CascadeElement key={c.id} souleve className="grid"><Carte c={c} hote={nomClub(c.clubHoteId)} accueille={mesIds.has(c.clubHoteId)} /></CascadeElement>)}</Cascade>
        </section>
      )}
    </div>
  );
}
