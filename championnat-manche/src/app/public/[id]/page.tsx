"use client";
/**
 * Page des familles : horaires publiés en direct, sans connexion, avec les seuls
 * noms d'équipes et de clubs. `?affiche=1` : affiche A4 avec le QR code, à
 * imprimer pour le paddock.
 */
import { use, useEffect, useState } from "react";
import QRCode from "qrcode";
import { ecouterHoraires, ecouterUnConcours, type HorairesRanges } from "@/lib/donnees";
import { ListeJeux } from "@/components/ListeJeux";
import { TableauHoraires } from "@/components/TableauHoraires";
import { Bandeau, dateLongue } from "@/components/ui";
import type { Club, Concours } from "@/moteur/preparation";

export default function PagePublique({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [h, setH] = useState<HorairesRanges | null | undefined>(undefined);
  const [affiche, setAffiche] = useState(false);
  const [qr, setQr] = useState("");
  const [concours, setConcours] = useState<Concours | null>(null);
  useEffect(() => ecouterHoraires(id, setH), [id]);
  useEffect(() => ecouterUnConcours(id, setConcours), [id]);
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).has("affiche");
    setAffiche(a);
    if (a) QRCode.toDataURL(`${window.location.origin}/public/${id}`, { margin: 1, width: 900, color: { dark: "#10243f", light: "#ffffff" } }).then(setQr).catch(() => {});
  }, [id]);

  if (h === undefined) return <p className="text-slate-500">Chargement…</p>;
  if (!h || !h.publie) return (
    <div className="flex flex-col gap-6">
      {concours && <Bandeau titre={concours.nom} sousTitre={dateLongue(concours.date)} />}
      <p className="carte p-6 text-slate-600">Les horaires de ce concours ne sont pas encore publiés. Revenez un peu plus tard : cette page se mettra à jour toute seule.</p>
      {concours && <ListeJeux concours={concours} />}
    </div>
  );
  const clubs: Club[] = Object.entries(h.nomsClubs || {}).map(([cid, nom]) => ({ id: cid, nom, responsables: [] }));
  const titre = h.concours?.nom || "Horaires du concours";
  const sous = h.concours ? `${dateLongue(h.concours.date)} · ${h.concours.lieu}` : "";

  if (affiche) return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 text-center">
      <h1 className="text-5xl font-bold text-marine">{titre}</h1>
      <p className="text-xl text-slate-700">{sous}</p>
      {qr && <img src={qr} alt="QR code des horaires" className="w-full max-w-md" />}
      <p className="text-2xl font-semibold text-marine">Horaires en direct sur votre téléphone</p>
      <p className="text-slate-600">Scannez le code : les heures de passage se mettent à jour en cas de retard.</p>
      <button type="button" onClick={() => window.print()} className="pas-imprime rounded-xl bg-marine px-5 py-3 font-semibold text-white">🖨️ Imprimer l&apos;affiche</button>
    </div>
  );
  return (
    <div className="flex flex-col gap-6">
      <Bandeau titre={titre} sousTitre={sous}>
        <p className="mt-4 inline-block rounded-full bg-white/10 px-3 py-1 text-sm">🔴 En direct : les heures se mettent à jour toutes seules</p>
      </Bandeau>
      <TableauHoraires h={h} clubs={clubs} />
      {concours && <ListeJeux concours={concours} />}
      <a href="/classement" className="self-start rounded-full bg-ocre px-4 py-2 font-semibold text-marine no-underline">🏆 Classement du championnat</a>
    </div>
  );
}
