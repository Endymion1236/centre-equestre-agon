"use client";
/**
 * Coordination du championnat : coordinateurs, clubs (commune → position pour
 * les trajets, responsables), concours du calendrier (club qui accueille).
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSession } from "@/lib/session";
import { ecouterConcours, enregistrerClub, enregistrerConcours, idSur, lireEngagements, positionCommune, supprimerClub, supprimerConcours } from "@/lib/donnees";
import { suiviEngagements } from "@/moteur/suivi";
import { concoursParDefaut, lundiPrecedent, type Club, type Concours } from "@/moteur/preparation";
import { bouton, boutonClair, champ, dateLongue } from "@/components/ui";

const emails = (t: string) => t.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));

function FicheClub({ club, onFini }: { club: Club | null; onFini: () => void }) {
  const [nom, setNom] = useState(club?.nom || "");
  const [commune, setCommune] = useState(club?.commune || "");
  const [resp, setResp] = useState((club?.responsables || []).join("\n"));
  const [message, setMessage] = useState("");
  const enregistrer = async () => {
    if (!nom.trim()) { setMessage("Nom du club manquant."); return; }
    setMessage("Recherche de la commune…");
    let pos = club && club.commune === commune ? { lat: club.lat ?? null, lon: club.lon ?? null } : { lat: null as number | null, lon: null as number | null };
    if (commune.trim() && (pos.lat == null || club?.commune !== commune)) {
      const p = await positionCommune(commune).catch(() => null);
      if (p) pos = { lat: p.lat, lon: p.lon };
      else { setMessage("Commune introuvable : vérifiez l'orthographe (les trajets ne seront pas calculés)."); }
    }
    await enregistrerClub({ id: club?.id || idSur(nom), nom: nom.trim(), commune: commune.trim(), lat: pos.lat, lon: pos.lon, responsables: emails(resp) });
    onFini();
  };
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-marine-clair/30 bg-white p-4">
      <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Nom du club" className={champ} />
      <input value={commune} onChange={(e) => setCommune(e.target.value)} placeholder="Commune (ex. Agon-Coutainville)" className={champ} />
      <textarea value={resp} onChange={(e) => setResp(e.target.value)} rows={3} placeholder="Adresses des responsables (une par ligne)" className={champ} />
      <p className="text-xs text-slate-500">Chaque responsable se connecte avec son adresse et gère les engagements du club.</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => void enregistrer()} className={bouton}>Enregistrer</button>
        <button type="button" onClick={onFini} className={boutonClair}>Annuler</button>
      </div>
      {message && <p className="text-sm text-amber-800">{message}</p>}
    </div>
  );
}

/** Où en sont les engagements d'un concours (clubs engagés, montant). */
function ResumeEngagements({ concoursId, clubs }: { concoursId: string; clubs: Club[] }) {
  const [texte, setTexte] = useState("");
  useEffect(() => {
    lireEngagements(concoursId).then((e) => {
      const s = suiviEngagements(clubs, e, null);
      setTexte(`${s.lignes.length}/${clubs.length} clubs engagés · ${s.totaux.equipes} équipes, ${s.totaux.paires} paires · ${s.totaux.du} €${s.sansEngagement.length ? ` · manquent : ${s.sansEngagement.join(", ")}` : ""}`);
    }).catch(() => setTexte(""));
  }, [concoursId, clubs]);
  return texte ? <div className="mt-1 text-xs text-slate-600">{texte}</div> : null;
}

export default function Coordination() {
  const { admin, clubs, championnat, email } = useSession();
  const [concours, setConcours] = useState<Concours[]>([]);
  const [edition, setEdition] = useState<Club | "nouveau" | null>(null);
  const [nc, setNc] = useState({ nom: "", date: "", clubHoteId: "" });
  const [admins, setAdmins] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => ecouterConcours(setConcours), []);
  useEffect(() => { setAdmins((championnat?.admins || []).join("\n")); }, [championnat]);
  if (!admin) return <p className="text-slate-600">Réservé aux coordinateurs du championnat. <Link href="/">Retour</Link></p>;

  const creerConcours = async () => {
    if (!nc.nom.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(nc.date) || !nc.clubHoteId) { setMessage("Nom, date et club qui accueille sont nécessaires."); return; }
    const c = concoursParDefaut({ id: `${nc.date}-${idSur(nc.nom)}`, nom: nc.nom.trim(), date: nc.date, clubHoteId: nc.clubHoteId });
    await enregistrerConcours({ ...c, dateLimite: lundiPrecedent(nc.date) });
    setNc({ nom: "", date: "", clubHoteId: "" }); setMessage("Concours créé : le club qui accueille règle ses pistes, lignes et épreuves.");
  };
  const enregistrerAdmins = async () => {
    const liste = emails(admins);
    if (!email || !liste.includes(email)) { setMessage("Gardez votre propre adresse dans la liste des coordinateurs."); return; }
    await updateDoc(doc(db, "championnat", "config"), { admins: liste }); setMessage("Coordinateurs enregistrés.");
  };

  return (
    <div className="flex flex-col gap-8">
      <section>
        <h1 className="text-3xl font-bold text-marine">Clubs du championnat</h1>
        <div className="mt-3 grid gap-2">
          {clubs.map((c) => edition !== "nouveau" && edition?.id === c.id
            ? <FicheClub key={c.id} club={c} onFini={() => setEdition(null)} />
            : (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 carte p-3">
                <div>
                  <div className="font-semibold">{c.nom}</div>
                  <div className="text-xs text-slate-500">
                    {c.commune || "commune ?"}{c.lat == null ? " · position inconnue (trajets à saisir)" : ""} · {c.responsables.length} responsable(s)
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setEdition(c)} className={boutonClair}>Modifier</button>
                  <button type="button" onClick={() => { if (confirm(`Retirer ${c.nom} du championnat ?`)) void supprimerClub(c.id); }} className={boutonClair}>Retirer</button>
                </div>
              </div>
            ))}
          {edition === "nouveau" ? <FicheClub club={null} onFini={() => setEdition(null)} />
            : <button type="button" onClick={() => setEdition("nouveau")} className={`${boutonClair} self-start`}>+ Ajouter un club</button>}
        </div>
      </section>

      <section>
        <h2 className="text-3xl font-bold text-marine">Calendrier</h2>
        <div className="mt-3 grid gap-2">
          {concours.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 carte p-3">
              <Link href={`/concours/${c.id}`} className="no-underline">
                <div className="font-semibold text-marine">{c.nom}</div>
                <div className="text-xs text-slate-500">{dateLongue(c.date)} · chez {clubs.find((x) => x.id === c.clubHoteId)?.nom || "?"}</div>
                <ResumeEngagements concoursId={c.id} clubs={clubs} />
              </Link>
              <button type="button" onClick={() => { if (confirm(`Supprimer « ${c.nom} » ? Les engagements saisis seront perdus.`)) void supprimerConcours(c.id); }} className={boutonClair}>Supprimer</button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-col gap-2 rounded-xl border border-dashed border-slate-300 p-4 sm:flex-row sm:flex-wrap sm:items-end">
          <input value={nc.nom} onChange={(e) => setNc({ ...nc, nom: e.target.value })} placeholder="Nom (ex. Circuit départemental — Agon)" className={`${champ} sm:flex-1`} />
          <input type="date" value={nc.date} onChange={(e) => setNc({ ...nc, date: e.target.value })} className={champ} />
          <select value={nc.clubHoteId} onChange={(e) => setNc({ ...nc, clubHoteId: e.target.value })} className={champ}>
            <option value="">Club qui accueille…</option>
            {clubs.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
          </select>
          <button type="button" onClick={() => void creerConcours()} className={bouton}>Ajouter le concours</button>
        </div>
      </section>

      <section>
        <h2 className="text-3xl font-bold text-marine">Coordinateurs</h2>
        <p className="mt-1 text-sm text-slate-600">Ils gèrent les clubs, le calendrier, et peuvent intervenir sur tous les concours.</p>
        <textarea value={admins} onChange={(e) => setAdmins(e.target.value)} rows={3} className={`${champ} mt-2 w-full`} />
        <button type="button" onClick={() => void enregistrerAdmins()} className={`${boutonClair} mt-2`}>Enregistrer les coordinateurs</button>
      </section>
      {message && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}
    </div>
  );
}
