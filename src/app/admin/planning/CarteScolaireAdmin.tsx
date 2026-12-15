import type { ReactNode } from "react";
import { paletteScolaireAdmin } from "./reperes-scolaires";

type Props = {
  debut: string;
  fin: string;
  titre: string;
  detail: string;
  compact?: boolean;
  onOpen?: () => void;
  actions?: ReactNode;
};

/** Même présentation pour un repère informatif et une séance inscrite. */
export default function CarteScolaireAdmin({ debut, fin, titre, detail, compact = false, onOpen, actions }: Props) {
  const contenu = (
    <>
      <span className="block font-semibold">{debut}–{fin}</span>
      <span className="block font-bold">{titre}</span>
      <span className={`mt-1 block text-amber-900 ${compact ? "text-[9px]" : "text-xs"}`}>{detail}</span>
    </>
  );
  const espace = compact ? "p-2 text-[10px]" : "px-4 py-3 text-sm";

  return (
    <div className={`group relative min-w-0 break-words rounded-xl border ${paletteScolaireAdmin} font-body ${onOpen ? "" : espace}`}>
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-label={`Voir le créneau ${titre} de ${debut} à ${fin}`}
          className={`block w-full break-words rounded-xl text-left hover:bg-amber-100/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700 ${espace} ${actions ? "pr-14" : ""}`}>
          {contenu}
        </button>
      ) : contenu}
      {actions && (
        <div className="absolute right-1.5 top-1.5 flex gap-1">
          {actions}
        </div>
      )}
    </div>
  );
}
