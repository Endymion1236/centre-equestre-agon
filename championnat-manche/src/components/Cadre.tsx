"use client";
/** En-tête, session et garde de connexion de toutes les pages. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { SessionProvider, useSession } from "@/lib/session";
import { firebaseConfigure } from "@/lib/firebase";
import { Connexion } from "./Connexion";

/** Insigne du championnat : une rosette de concours. */
function Insigne() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className="h-9 w-9 shrink-0">
      <path d="M13 24 9 38l6-3 4 5 3-14Z M27 24l4 14-6-3-4 5-3-14Z" fill="#f3c879" />
      <circle cx="20" cy="16" r="13" fill="#d18a1c" />
      <circle cx="20" cy="16" r="9.5" fill="none" stroke="#10243f" strokeOpacity=".35" strokeDasharray="2 2" />
      <text x="20" y="20.5" textAnchor="middle" fontSize="11" fontWeight="700" fill="#10243f" fontFamily="var(--font-affiche), sans-serif">PG</text>
    </svg>
  );
}

function LienNav({ href, children }: { href: string; children: ReactNode }) {
  const chemin = usePathname();
  const actif = href === "/" ? chemin === "/" || chemin.startsWith("/concours") : chemin.startsWith(href);
  return (
    <Link href={href} className={`rounded-full px-3 py-1.5 font-medium no-underline transition ${actif ? "bg-white text-marine" : "text-white/80 hover:bg-white/10 hover:text-white"}`}>
      {children}
    </Link>
  );
}

function Entete() {
  const { email, admin, deconnecter, championnat } = useSession();
  return (
    <header className="pas-imprime sticky top-0 z-20 border-b border-white/10 bg-marine text-white shadow-lg shadow-marine/10">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
        <Link href="/" className="flex min-w-0 items-center gap-2.5 text-white no-underline">
          <Insigne />
          <span className="min-w-0 leading-tight">
            <span className="titre block truncate text-xl font-bold">{championnat?.nom || "Championnat de la Manche"}</span>
            <span className="block text-xs text-white/60">Pony Games · espace des clubs</span>
          </span>
        </Link>
        {email && (
          <nav className="flex items-center gap-1 text-sm">
            <LienNav href="/">Concours</LienNav>
            {admin && <LienNav href="/admin">Coordination</LienNav>}
            <span className="hidden sm:inline"><LienNav href="/classement">Classement</LienNav></span>
            <LienNav href="/compte">Compte</LienNav>
            <span className="ml-2 hidden text-white/50 md:inline">{email}</span>
            <button type="button" onClick={() => void deconnecter()} title="Se déconnecter"
              className="ml-1 rounded-full border border-white/20 px-3 py-1.5 text-white/90 transition hover:bg-white/10">Sortir</button>
          </nav>
        )}
      </div>
    </header>
  );
}

function Garde({ children }: { children: ReactNode }) {
  const { pret, utilisateur } = useSession();
  const chemin = usePathname();
  if (!firebaseConfigure && process.env.NEXT_PUBLIC_EMULATEURS !== "1")
    return <p className="mx-auto max-w-xl p-6 text-red-800">Projet Firebase non configuré : renseigner les variables NEXT_PUBLIC_FIREBASE_* (voir README).</p>;
  // Pages des familles : sans connexion.
  if (chemin.startsWith("/public/") || chemin === "/classement") return <>{children}</>;
  if (!pret) return <p className="p-6 text-center text-slate-500">Chargement…</p>;
  if (!utilisateur || chemin === "/connexion") return <Connexion />;
  return <>{children}</>;
}

export function Cadre({ children }: { children: ReactNode }) {
  // Application installable sur l'écran d'accueil du téléphone.
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    // Proposition d'installation d'Android/Chrome, gardée pour le bouton de « Compte ».
    const garder = (e: Event) => { e.preventDefault(); (window as any).__installation = e; window.dispatchEvent(new Event("installation-possible")); };
    window.addEventListener("beforeinstallprompt", garder);
    return () => window.removeEventListener("beforeinstallprompt", garder);
  }, []);
  return (
    <SessionProvider>
      <MotionConfig reducedMotion="user">
      <Entete />
      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
        <Garde>{children}</Garde>
      </main>
      </MotionConfig>
    </SessionProvider>
  );
}
