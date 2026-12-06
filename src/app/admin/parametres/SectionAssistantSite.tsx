"use client";
/**
 * Interrupteur de la bulle d'aide du site vitrine (lib/assistant-site) :
 * `settings/assistant-site.actif`, vrai tant que rien n'est enregistré.
 */
import { useEffect, useState } from "react";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { DOC_REGLAGE_ASSISTANT_SITE } from "@/lib/assistant-site";

export default function SectionAssistantSite() {
  const [actif, setActif] = useState<boolean | null>(null);
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    getDoc(doc(db, "settings", DOC_REGLAGE_ASSISTANT_SITE))
      .then((s) => setActif(!s.exists() || (s.data() as any)?.actif !== false))
      .catch((e) => setErreur(e?.message || "Lecture impossible"));
  }, []);

  const basculer = async (v: boolean) => {
    setErreur("");
    try { await setDoc(doc(db, "settings", DOC_REGLAGE_ASSISTANT_SITE), { actif: v, majLe: serverTimestamp() }, { merge: true }); setActif(v); }
    catch (e: any) { setErreur(e?.message || "Enregistrement impossible"); }
  };

  return (
    <div className="mt-6 pt-5 border-t border-blue-500/10">
      <h3 className="font-display text-base font-bold text-blue-800 mb-1">Câlin sur le site internet</h3>
      <p className="font-body text-xs text-slate-500 mb-3">
        Une bulle en bas à droite du site vitrine propose de l&apos;aide aux visiteurs. Même savoir que la borne (activités, tarifs,
        règles de sécurité des promenades, places restantes au planning), en lecture seule : il ne réserve rien et renvoie vers les bonnes pages.
        Chaque question est facturée par le service d&apos;IA : 20 questions par visiteur en 10 minutes et 600 par jour pour tout le site au plus.
      </p>
      {actif === null && !erreur ? <p className="font-body text-sm text-slate-400">Chargement…</p> : (
        <label className="flex items-center gap-2 font-body text-sm text-slate-700 cursor-pointer">
          <input type="checkbox" checked={actif === true} onChange={(e) => void basculer(e.target.checked)} />
          {actif ? "Bulle d'aide affichée sur le site" : "Bulle d'aide masquée"}
        </label>
      )}
      {erreur && <p className="font-body text-sm text-red-600 mt-2">{erreur}</p>}
    </div>
  );
}
