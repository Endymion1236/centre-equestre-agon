"use client";

import { Settings, Trash2 } from "lucide-react";
import CarteScolaireAdmin from "./CarteScolaireAdmin";
import type { Creneau } from "./types";

type Props = {
  creneau: Creneau;
  compact?: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

export default function CreneauScolaireCard({ creneau, compact, onSelect, onEdit, onDelete }: Props) {
  return (
    <CarteScolaireAdmin
      debut={creneau.startTime}
      fin={creneau.endTime}
      titre={creneau.activityTitle}
      detail={creneau.monitor?.trim() ? `Séance au planning · ${creneau.monitor.trim()}` : "Séance au planning"}
      compact={compact}
      onOpen={onSelect}
      actions={
        <>
          <button type="button" onClick={onEdit} aria-label="Modifier le créneau"
            className="flex h-6 w-6 items-center justify-center rounded-lg border border-amber-200 bg-white/70 text-amber-900 hover:bg-white focus-visible:outline focus-visible:outline-amber-700">
            <Settings size={11} />
          </button>
          <button type="button" onClick={onDelete} aria-label="Supprimer le créneau"
            className="flex h-6 w-6 items-center justify-center rounded-lg border border-amber-200 bg-white/70 text-amber-900 hover:bg-red-50 hover:text-red-700 focus-visible:outline focus-visible:outline-amber-700">
            <Trash2 size={11} />
          </button>
        </>
      }
    />
  );
}
