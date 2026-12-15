import CarteScolaireAdmin from "./CarteScolaireAdmin";
import type { RepereScolaire } from "./reperes-scolaires";

export default function RepereScolaireCard({ repere, compact = false }: { repere: RepereScolaire; compact?: boolean }) {
  return (
    <CarteScolaireAdmin
      debut={repere.startTime}
      fin={repere.endTime}
      titre={`RPI Cambernon · ${repere.classe}`}
      detail={`Scolaires · ${repere.suivi}`}
      compact={compact}
    />
  );
}
