"use client";
/**
 * La bulle d'aide du site vitrine (lib/assistant-site, route
 * /api/public/assistant). Un bouton rond en bas à droite ; au bout de
 * quelques secondes, une petite bulle se propose une fois par visite.
 * Lecture seule : l'assistant renseigne et donne des liens vers le site.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle, Send, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { bulleSurLaPage, DELAI_BULLE_MS, LONGUEUR_MAX_QUESTION, MESSAGE_ACCUEIL, SUGGESTIONS, type MessageAssistant } from "@/lib/assistant-site";

type Ligne = MessageAssistant & { liens?: { label: string; href: string }[] };

const CLE_FIL = "assistant-site-fil";
const CLE_VU = "assistant-site-bulle-vue";
const lire = (cle: string) => { try { return sessionStorage.getItem(cle); } catch { return null; } };
const ecrire = (cle: string, v: string) => { try { sessionStorage.setItem(cle, v); } catch { /* navigation privée */ } };

export default function AssistantSite() {
  const chemin = usePathname();
  const surLaPage = bulleSurLaPage(chemin);
  const [actif, setActif] = useState(false);
  const [ouvert, setOuvert] = useState(false);
  const [bulle, setBulle] = useState(false);
  const [fil, setFil] = useState<Ligne[]>([]);
  const [saisie, setSaisie] = useState("");
  const [attente, setAttente] = useState(false);
  const basRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!surLaPage) return;
    let annule = false;
    fetch("/api/public/assistant").then((r) => r.json()).then((d) => { if (!annule) setActif(d?.actif === true); }).catch(() => {});
    try { const f = JSON.parse(lire(CLE_FIL) || "[]"); if (Array.isArray(f)) setFil(f); } catch { /* fil illisible */ }
    return () => { annule = true; };
  }, [surLaPage]);

  useEffect(() => {
    if (!actif || ouvert || lire(CLE_VU)) return;
    const t = setTimeout(() => { setBulle(true); ecrire(CLE_VU, "1"); }, DELAI_BULLE_MS);
    return () => clearTimeout(t);
  }, [actif, ouvert]);

  useEffect(() => { basRef.current?.scrollIntoView({ block: "end" }); }, [fil, attente, ouvert]);

  if (!surLaPage || !actif) return null;

  const envoyer = async (texte: string) => {
    const q = texte.trim().slice(0, LONGUEUR_MAX_QUESTION);
    if (!q || attente) return;
    const suite: Ligne[] = [...fil, { role: "user", content: q }];
    setFil(suite); setSaisie(""); setAttente(true);
    try {
      const r = await fetch("/api/public/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: suite.map(({ role, content }) => ({ role, content })) }),
      });
      const d = await r.json().catch(() => null);
      const fin: Ligne[] = [...suite, { role: "assistant", content: d?.text || "Je n'arrive pas à répondre pour le moment. Vous pouvez appeler le club.", liens: d?.liens || [] }];
      setFil(fin); ecrire(CLE_FIL, JSON.stringify(fin.slice(-16)));
    } catch {
      setFil([...suite, { role: "assistant", content: "La connexion a échoué. Réessayez dans un instant." }]);
    }
    setAttente(false);
  };

  const ouvrir = () => { setOuvert(true); setBulle(false); ecrire(CLE_VU, "1"); };

  return (
    <div className="fixed bottom-4 right-4 z-[9000] flex flex-col items-end gap-2 font-body" style={{ maxWidth: "calc(100vw - 32px)" }}>
      <AnimatePresence>
      {ouvert && (
        <motion.div key="fenetre" initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }} style={{ transformOrigin: "bottom right" }}
          role="dialog" aria-label="Assistant du club" className="w-[360px] max-w-full h-[min(560px,75vh)] bg-white rounded-2xl shadow-2xl border border-blue-100 flex flex-col overflow-hidden">
          <div className="bg-blue-800 text-white px-4 py-3 flex items-center justify-between">
            <div>
              <div className="font-display font-bold">Câlin, l&apos;assistant du club</div>
              <div className="text-[11px] text-blue-100">Renseignements seulement : la réservation se fait en ligne.</div>
            </div>
            <button type="button" onClick={() => setOuvert(false)} aria-label="Fermer" className="bg-transparent border-none text-white cursor-pointer p-1"><X size={18} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2 bg-sand">
            <div className="self-start bg-white border border-blue-100 rounded-2xl rounded-tl-sm px-3 py-2 text-sm text-slate-700 max-w-[85%]">{MESSAGE_ACCUEIL}</div>
            {fil.length === 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => envoyer(s)} className="text-xs bg-white border border-gold-300 text-blue-800 rounded-full px-3 py-1.5 cursor-pointer hover:bg-gold-50">{s}</button>
                ))}
              </div>
            )}
            {fil.map((m, i) => (
              <div key={i} className={`max-w-[85%] text-sm px-3 py-2 rounded-2xl whitespace-pre-wrap ${m.role === "user" ? "self-end bg-blue-500 text-white rounded-tr-sm" : "self-start bg-white border border-blue-100 text-slate-700 rounded-tl-sm"}`}>
                {m.content}
                {m.liens && m.liens.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {m.liens.map((l) => (
                      <Link key={l.href + l.label} href={l.href} onClick={() => setOuvert(false)} className="text-xs font-semibold bg-gold-400 text-blue-900 rounded-full px-3 py-1 no-underline">{l.label}</Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {attente && <div className="self-start text-xs text-slate-500 px-2">Câlin regarde…</div>}
            <div ref={basRef} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void envoyer(saisie); }} className="border-t border-blue-100 p-2 flex gap-2 bg-white">
            <input value={saisie} onChange={(e) => setSaisie(e.target.value)} maxLength={LONGUEUR_MAX_QUESTION} placeholder="Votre question…" aria-label="Votre question"
              className="flex-1 min-w-0 border border-gray-200 rounded-full px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-blue-400" />
            <button type="submit" disabled={attente || !saisie.trim()} aria-label="Envoyer" className="bg-blue-500 text-white rounded-full w-10 h-10 flex items-center justify-center border-none cursor-pointer disabled:opacity-40"><Send size={16} /></button>
          </form>
        </motion.div>
      )}
      {!ouvert && bulle && (
        <motion.div key="bulle" initial={{ opacity: 0, y: 12, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
          transition={{ type: "spring", stiffness: 380, damping: 22 }} style={{ transformOrigin: "bottom right" }}
          className="relative bg-white border border-blue-100 shadow-lg rounded-2xl rounded-br-sm px-4 py-3 text-sm text-slate-700 max-w-[260px]">
          <button type="button" onClick={() => setBulle(false)} aria-label="Fermer la bulle" className="absolute top-1 right-1 bg-transparent border-none text-slate-400 cursor-pointer p-1"><X size={14} /></button>
          <button type="button" onClick={ouvrir} className="bg-transparent border-none p-0 text-left cursor-pointer text-slate-700 pr-4">
            Une question sur les stages, les balades ou les tarifs ? <b className="text-blue-700">Je peux vous aider.</b>
          </button>
        </motion.div>
      )}
      </AnimatePresence>
      {!ouvert && (
        <motion.button type="button" onClick={ouvrir} aria-label="Ouvrir l'assistant du club"
          initial={{ scale: 0 }} animate={{ scale: 1 }} whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.94 }}
          transition={{ type: "spring", stiffness: 400, damping: 18 }}
          className="w-14 h-14 rounded-full bg-blue-800 text-white shadow-xl border-2 border-gold-400 flex items-center justify-center cursor-pointer">
          <MessageCircle size={24} />
        </motion.button>
      )}
    </div>
  );
}
