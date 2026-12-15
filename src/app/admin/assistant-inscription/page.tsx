import { configControleNominatif,configSuiviNominatif,suiviHistoriqueDisponible } from "@/lib/assistant-bureau-controle-nominatif";
import { perimetreBureauRecette } from "@/lib/assistant-bureau-perimetre-recette";
import { validationGroupeeRecetteActive } from "@/lib/assistant-inscription-bureau";
import { notFound } from "next/navigation";
import { ParcoursInscription } from "./ParcoursInscription";

export const dynamic = "force-dynamic";

export default function AssistantInscriptionPage() {
  if (configSuiviNominatif()) return <ParcoursInscription direct={false} nominatif historique={suiviHistoriqueDisponible()} />;
  if (configControleNominatif()) return <ParcoursInscription direct={false} lectureSeule />;
  if (!perimetreBureauRecette()) notFound();
  return <ParcoursInscription direct={process.env.ASSISTANT_BUREAU_DIRECT_TEST === "1"} validationGroupee={validationGroupeeRecetteActive()} />;
}
