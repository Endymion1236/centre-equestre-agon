"use client";
/**
 * Animations (bibliothèque Motion, comme le site vitrine du club). Rien ne bouge
 * si l'appareil demande moins d'animations (MotionConfig reducedMotion="user"
 * dans Cadre). À l'impression, tout est à sa place finale.
 */
import { AnimatePresence, motion, type Variants } from "motion/react";
import type { ReactNode } from "react";

const DOUX = [0.22, 1, 0.36, 1] as const;

/** Bloc qui glisse et apparaît au premier affichage. */
export function Apparition({ children, delai = 0, className }: { children: ReactNode; delai?: number; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, delay: delai, ease: DOUX }}>
      {children}
    </motion.div>
  );
}

const cascade: Variants = { cache: {}, visible: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } } };
const element: Variants = { cache: { opacity: 0, y: 16, scale: 0.98 }, visible: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.4, ease: DOUX } } };

/** Liste dont les éléments arrivent l'un après l'autre. */
export function Cascade({ children, className }: { children: ReactNode; className?: string }) {
  return <motion.div className={className} variants={cascade} initial="cache" animate="visible">{children}</motion.div>;
}
export function CascadeElement({ children, className, souleve }: { children: ReactNode; className?: string; souleve?: boolean }) {
  return (
    <motion.div className={className} variants={element} whileHover={souleve ? { y: -3 } : undefined} whileTap={souleve ? { scale: 0.99 } : undefined}>
      {children}
    </motion.div>
  );
}

/** Barre d'onglets : la pastille marine glisse d'un onglet à l'autre. */
export function Onglets<T extends string>({ onglets, actif, onChange }: { onglets: { id: T; libelle: string }[]; actif: T; onChange: (id: T) => void }) {
  return (
    <div className="inline-flex gap-1 rounded-2xl border border-sable-fonce bg-white p-1 shadow-sm">
      {onglets.map((o) => (
        <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={actif === o.id}
          className={`relative shrink-0 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${actif === o.id ? "text-white" : "text-slate-500 hover:text-marine"}`}>
          {actif === o.id && <motion.span layoutId="onglet-actif" className="absolute inset-0 rounded-xl bg-marine shadow" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
          <span className="relative">{o.libelle}</span>
        </button>
      ))}
    </div>
  );
}

/** Contenu qui change (onglet) : l'ancien s'efface, le nouveau glisse en place. */
export function Changement({ cle, children, className }: { cle: string; children: ReactNode; className?: string }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={cle} className={className} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25, ease: DOUX }}>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** Rosette du bandeau : tourne très lentement. */
export function Rosette({ className }: { className?: string }) {
  return (
    <motion.svg aria-hidden="true" viewBox="0 0 200 200" className={className}
      initial={{ rotate: -20, opacity: 0, scale: 0.9 }} animate={{ rotate: 340, opacity: 1, scale: 1 }}
      transition={{ rotate: { duration: 90, ease: "linear", repeat: Infinity }, opacity: { duration: 0.8 }, scale: { duration: 0.8, ease: DOUX } }}>
      {[90, 74, 58, 42].map((r, i) => <circle key={r} cx="100" cy="100" r={r} fill="none" stroke="currentColor" strokeWidth={i % 2 ? 1.5 : 6} strokeDasharray={i % 2 ? "3 5" : undefined} />)}
    </motion.svg>
  );
}

/** Messages qui apparaissent ou disparaissent en douceur (alertes). */
export function ListeAnimee({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={className}><AnimatePresence initial={false}>{children}</AnimatePresence></ul>;
}
export function LigneAnimee({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.li layout className={className} initial={{ opacity: 0, height: 0, scale: 0.98 }} animate={{ opacity: 1, height: "auto", scale: 1 }}
      exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25, ease: DOUX }}>
      {children}
    </motion.li>
  );
}
