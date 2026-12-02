"use client";

import Link from "next/link";
import { ChevronDown, Gift } from "lucide-react";
import {
  applyVitrineOverride,
  getVitrineActivityOverride,
  PUBLIC_ACTIVITIES,
} from "@/lib/public-activities";
import { useVitrine } from "@/lib/use-vitrine";

const stages = PUBLIC_ACTIVITIES.filter((activity) => activity.category === "stages");

export function GuideChoixStage() {
  const { vitrine } = useVitrine();
  const overrides = (vitrine.activites || {}) as Record<string, unknown>;

  return (
    <details className="group rounded-2xl border border-amber-200 bg-amber-50/60">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 font-body text-sm font-bold text-blue-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:px-5 [&::-webkit-details-marker]:hidden">
        Quel stage pour mon enfant ?
        <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-amber-700 group-open:rotate-180" />
      </summary>

      <div className="border-t border-amber-100 px-4 pb-4 pt-3 sm:px-5">
        <p className="font-body text-sm leading-relaxed text-slate-700">
          Les âges sont des repères. Si deux stages correspondent à son âge, regardez surtout son expérience à poney.
          Les dates et les places disponibles sont celles du planning.
        </p>

        <ul className="mt-3 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {stages.map((activity) => {
            const stage = applyVitrineOverride(activity, getVitrineActivityOverride(activity, overrides));
            return (
              <li key={stage.id} className="rounded-xl border border-amber-100 bg-white px-3 py-2.5">
                <p className="font-body text-sm font-bold text-blue-950">{stage.title}</p>
                <p className="mt-1 font-body text-xs text-slate-700">
                  {stage.ages}{stage.level && <> · {stage.level}</>}
                </p>
              </li>
            );
          })}
        </ul>

        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/contact" className="inline-flex items-center rounded-lg border border-blue-200 bg-white px-3 py-2.5 font-body text-xs font-bold text-blue-800 no-underline hover:bg-blue-50">
            Demander conseil au club
          </Link>
          <Link href="/offrir-un-bon" className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2.5 font-body text-xs font-bold text-amber-800 no-underline hover:bg-amber-100">
            <Gift size={15} aria-hidden="true" /> Offrir un bon cadeau
          </Link>
        </div>
      </div>
    </details>
  );
}
