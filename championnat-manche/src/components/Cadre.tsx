"use client";
/** En-tête, session et garde de connexion de toutes les pages. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { SessionProvider, useSession } from "@/lib/session";
import { firebaseConfigure } from "@/lib/firebase";
import { Connexion } from "./Connexion";

function Entete() {
  const { email, admin, deconnecter, championnat } = useSession();
  return (
    <header className="pas-imprime bg-marine text-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="font-semibold text-white no-underline">
          🏇 {championnat?.nom || "Championnat de la Manche"} <span className="font-normal text-white/60">· Pony Games</span>
        </Link>
        {email && (
          <nav className="flex items-center gap-3 text-sm">
            <Link href="/" className="text-white/90 hover:text-white">Concours</Link>
            {admin && <Link href="/admin" className="text-white/90 hover:text-white">Coordination</Link>}
            <span className="hidden text-white/50 sm:inline">{email}</span>
            <button type="button" onClick={() => void deconnecter()} className="rounded-md bg-white/10 px-2.5 py-1 text-white hover:bg-white/20">Se déconnecter</button>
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
  if (!pret) return <p className="p-6 text-center text-slate-500">Chargement…</p>;
  if (!utilisateur || chemin === "/connexion") return <Connexion />;
  return <>{children}</>;
}

export function Cadre({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <Entete />
      <main className="mx-auto max-w-5xl px-4 py-6">
        <Garde>{children}</Garde>
      </main>
    </SessionProvider>
  );
}
