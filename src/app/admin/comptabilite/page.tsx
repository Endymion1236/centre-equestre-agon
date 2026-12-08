import { Suspense } from "react";
import { headers } from "next/headers";
import { contexteDiagnosticReprise } from "@/lib/diagnostic-reprise-acces";
import ComptabiliteClient from "./ComptabiliteClient";

export default async function ComptabilitePage() {
  const contexte = contexteDiagnosticReprise(process.env, (await headers()).get("host"));
  return (
    <Suspense fallback={null}>
      <ComptabiliteClient diagnosticReprise={contexte !== "ferme"}
        diagnosticPointDepart={contexte === "atelier" || (contexte === "club" && process.env.POINT_DEPART_LECTURE !== "0")} />
    </Suspense>
  );
}
