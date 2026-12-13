"use client";
/**
 * Le jour J, pour le club qui accueille : annoncer un retard ou une avance (les
 * manches à venir se décalent pour tout le monde, en direct), et partager le
 * lien des familles avec son QR code.
 */
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { enregistrerHoraires, type HorairesRanges } from "@/lib/donnees";
import { decalerManches, heureCourante, retardTotal } from "@/moteur/direct";
import { bouton, boutonClair, champ } from "@/components/ui";

const PAS = [-15, -10, -5, 5, 10, 15];

export function lienFamilles(concoursId: string) {
  return typeof window === "undefined" ? `/public/${concoursId}` : `${window.location.origin}/public/${concoursId}`;
}

export default function JourJ({ concoursId, h }: { concoursId: string; h: HorairesRanges }) {
  const [aPartirDe, setAPartirDe] = useState(heureCourante());
  const [message, setMessage] = useState("");
  const [qr, setQr] = useState("");
  const [copie, setCopie] = useState(false);
  const lien = lienFamilles(concoursId);
  useEffect(() => { QRCode.toDataURL(lien, { margin: 1, width: 360, color: { dark: "#10243f", light: "#ffffff" } }).then(setQr).catch(() => setQr("")); }, [lien]);

  const decaler = async (minutes: number) => {
    const manches = decalerManches(h.resultat.manches, aPartirDe, minutes);
    if (manches === h.resultat.manches) { setMessage(`Aucune manche à partir de ${aPartirDe}.`); return; }
    const fin = manches.reduce((f, m) => (m.fin > f ? m.fin : f), "00:00");
    const retards = [...(h.retards || []), { aPartirDe, minutes, le: new Date().toISOString() }];
    try {
      await enregistrerHoraires(concoursId, { ...h, retards, resultat: { ...h.resultat, manches, fin } });
      setMessage(`${minutes > 0 ? `Retard de ${minutes}` : `Avance de ${-minutes}`} min annoncé(e) à partir de ${aPartirDe} : tous les clubs et les familles voient les nouvelles heures.`);
    } catch (e: any) { setMessage(`Refusé : ${e?.message || e}`); }
  };
  const total = retardTotal(h.retards);

  return (
    <section className="pas-imprime carte flex flex-col gap-4 border-ocre/40 p-4">
      <div>
        <h3 className="text-xl font-bold text-marine">Jour J : retard ou avance</h3>
        <p className="text-sm text-slate-600">
          Les manches qui commencent à partir de l&apos;heure choisie se décalent toutes d&apos;autant, pour tous les clubs et les familles, sans recharger la page.
          En avance, aucune manche ne part avant cette heure.
          {total ? <> Cumul annoncé : <b>{total > 0 ? `+${total}` : total} min</b>.</> : null}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm text-slate-600">À partir de
          <input type="time" step={300} value={aPartirDe} onChange={(e) => setAPartirDe(e.target.value)} className={champ} />
        </label>
        <button type="button" onClick={() => setAPartirDe(heureCourante())} className={boutonClair}>Maintenant</button>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {PAS.map((p) => (
          <button key={p} type="button" onClick={() => void decaler(p)}
            className={`${p > 0 ? bouton : boutonClair} py-3 text-base`}>{p > 0 ? `+${p}` : `−${-p}`} min</button>
        ))}
      </div>
      {message && <p className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}

      <div className="flex flex-col gap-3 border-t border-sable-fonce pt-4 sm:flex-row sm:items-center">
        {qr && <img src={qr} alt="QR code du lien des familles" className="h-36 w-36 rounded-xl border border-sable-fonce" />}
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="text-xl font-bold text-marine">Lien des familles</h3>
          <p className="text-sm text-slate-600">Horaires en direct, sans connexion, avec les seuls noms d&apos;équipes. À envoyer aux parents ou à afficher au paddock.</p>
          <code className="block overflow-x-auto rounded-lg bg-sable px-2 py-1 text-xs">{lien}</code>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { navigator.clipboard?.writeText(lien).then(() => { setCopie(true); setTimeout(() => setCopie(false), 2000); }).catch(() => {}); }} className={boutonClair}>{copie ? "✓ Copié" : "Copier le lien"}</button>
            <a href={`/public/${concoursId}?affiche=1`} target="_blank" rel="noreferrer" className={`${boutonClair} no-underline`}>🖨️ Affiche avec QR code</a>
          </div>
        </div>
      </div>
    </section>
  );
}
