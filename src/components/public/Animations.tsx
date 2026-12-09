"use client";
/**
 * Animations du site vitrine (bibliothèque Motion, ex-Framer Motion ;
 * demande de Nicolas du 09/12/2026 : « rendre le site plus moderne »).
 *
 * Briques réutilisables, posées autour du contenu des pages serveur :
 *   - <Apparition>         : le bloc glisse et apparaît quand il entre à l'écran ;
 *   - <Cascade>/<CascadeElement> : les cartes d'une grille arrivent l'une après l'autre,
 *                            et se soulèvent au survol (souleve) ;
 *   - <Compteur>           : un chiffre qui défile jusqu'à sa valeur ;
 *   - <DefilementHero>     : le texte de la photo d'accueil s'efface doucement au défilement ;
 *   - <VaguesAnimees>      : les vagues du bas de la photo ondulent.
 * Tout est joué une seule fois par visite d'une page, et rien ne bouge pour
 * qui a demandé « réduire les animations » sur son téléphone (MotionConfig
 * dans components/Providers).
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { animate, motion, useInView, useReducedMotion, useScroll, useTransform, type Variants } from "motion/react";

/** Courbe douce, rapide au départ (« ease out expo »). */
const DOUX = [0.22, 1, 0.36, 1] as const;

/** useLayoutEffect côté navigateur seulement (pas d'avertissement au rendu serveur). */
const useEffetAvantAffichage = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Visible ou à montrer : entré à l'écran, ou déjà dépassé quand il apparaît
 * (contenu chargé après coup alors que le visiteur a défilé plus bas — Tarifs,
 * 09/12/2026 : ces blocs restaient cachés au-dessus de lui).
 */
function useAMontrer(ref: RefObject<HTMLDivElement | null>, marge: string) {
  const vu = useInView(ref, { once: true, margin: marge as any });
  const [depasse, setDepasse] = useState(false);
  useEffetAvantAffichage(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r && r.bottom < 0) setDepasse(true);
  }, []);
  return vu || depasse;
}

export function Apparition({ children, delai = 0, decalage = 28, className }: { children: ReactNode; delai?: number; decalage?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const montrer = useAMontrer(ref, "0px 0px -80px 0px");
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={{ opacity: 0, y: decalage }}
      animate={montrer ? { opacity: 1, y: 0 } : { opacity: 0, y: decalage }}
      transition={{ duration: 0.8, ease: DOUX, delay: delai }}
    >
      {children}
    </motion.div>
  );
}

const conteneur = (intervalle: number): Variants => ({
  cache: {},
  visible: { transition: { staggerChildren: intervalle } },
});
const element: Variants = {
  cache: { opacity: 0, y: 32, scale: 0.97 },
  visible: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.7, ease: DOUX } },
};

export function Cascade({ children, className, intervalle = 0.09 }: { children: ReactNode; className?: string; intervalle?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const montrer = useAMontrer(ref, "0px 0px -60px 0px");
  return (
    <motion.div ref={ref} className={className} variants={conteneur(intervalle)} initial="cache" animate={montrer ? "visible" : "cache"}>
      {children}
    </motion.div>
  );
}

export function CascadeElement({ children, className, souleve = false }: { children: ReactNode; className?: string; souleve?: boolean }) {
  return (
    <motion.div
      className={className}
      variants={element}
      whileHover={souleve ? { y: -6, transition: { type: "spring", stiffness: 300, damping: 20 } } : undefined}
    >
      {children}
    </motion.div>
  );
}

/** Un nombre qui défile jusqu'à `valeur` quand il devient visible. */
export function Compteur({ valeur, depuis = 0, prefixe = "", suffixe = "", duree = 1.6 }: { valeur: number; depuis?: number; prefixe?: string; suffixe?: string; duree?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const visible = useInView(ref, { once: true, margin: "0px 0px -40px 0px" });
  const reduit = useReducedMotion();
  // Rendu serveur et sans animation : la vraie valeur, jamais un chiffre faux.
  const [affiche, setAffiche] = useState(valeur);
  useEffect(() => {
    if (!visible || reduit) return;
    const anim = animate(depuis, valeur, { duration: duree, ease: DOUX, onUpdate: (v) => setAffiche(Math.round(v)) });
    return () => anim.stop();
  }, [visible, reduit, depuis, valeur, duree]);
  return <span ref={ref}>{prefixe}{affiche}{suffixe}</span>;
}

/** Le contenu de la photo d'accueil monte et s'efface un peu quand on défile. */
export function DefilementHero({ children, className }: { children: ReactNode; className?: string }) {
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, [0, 600], [0, 90]);
  const opacity = useTransform(scrollY, [0, 450], [1, 0.25]);
  return <motion.div className={className} style={{ y, opacity }}>{children}</motion.div>;
}

/** Les deux vagues sable/écume du bas de la photo, qui ondulent lentement. */
export function VaguesAnimees({ className }: { className?: string }) {
  const reduit = useReducedMotion();
  const vague1 = ["M0,40 C360,75 720,10 1440,50 L1440,80 L0,80Z", "M0,50 C360,20 720,70 1440,38 L1440,80 L0,80Z"];
  const vague2 = ["M0,55 C480,25 960,70 1440,40 L1440,80 L0,80Z", "M0,45 C480,70 960,30 1440,55 L1440,80 L0,80Z"];
  return (
    <svg className={className} viewBox="0 0 1440 80" preserveAspectRatio="none" aria-hidden="true">
      <motion.path className="fill-cream/45" d={vague1[0]} animate={reduit ? undefined : { d: vague1 }}
        transition={{ duration: 7, repeat: Infinity, repeatType: "mirror", ease: "easeInOut" }} />
      <motion.path className="fill-cream" d={vague2[0]} animate={reduit ? undefined : { d: vague2 }}
        transition={{ duration: 9, repeat: Infinity, repeatType: "mirror", ease: "easeInOut" }} />
    </svg>
  );
}
