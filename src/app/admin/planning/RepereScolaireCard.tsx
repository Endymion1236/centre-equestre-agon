import { paletteScolaireAdmin, type RepereScolaire } from "./reperes-scolaires";

export default function RepereScolaireCard({ repere, compact = false }: { repere: RepereScolaire; compact?: boolean }) {
  return (
    <div className={`min-w-0 break-words rounded-xl border ${paletteScolaireAdmin} font-body ${compact ? "p-2 text-[10px]" : "px-4 py-3 text-sm"}`}>
      <div className="font-semibold">{repere.startTime}–{repere.endTime}</div>
      <div className="font-bold">RPI Cambernon · {repere.classe}</div>
      <div className={`mt-1 text-amber-900 ${compact ? "text-[9px]" : "text-xs"}`}>Scolaires · {repere.suivi}</div>
    </div>
  );
}
