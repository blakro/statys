"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { Dataset } from "@/lib/dataset";
import { resolveColumns } from "@/lib/portfolio";
import { useSession } from "@/lib/store";

/** Assemble d'un clic le rapport qu'une direction ou un bailleur attend. */
export function StandardReportCard({ dataset }: { dataset: Dataset }) {
  const chosen = useSession((s) => s.portfolioColumns);
  const prepare = useSession((s) => s.prepareStandardReport);
  const isPrepared = useSession((s) => s.reportEntries.some((e) => e.kind === "synthesis"));
  const { outstanding, daysLate } = useMemo(
    () => resolveColumns(dataset, chosen),
    [dataset, chosen]
  );
  const isReady = outstanding !== null && daysLate !== null;

  return (
    <div className="card flex flex-wrap items-center justify-between gap-4 border-navy-200 bg-navy-50 px-5 py-4">
      <div className="min-w-0 flex-1 basis-80">
        <h2 className="text-sm font-semibold text-navy-900">Rapport type de portefeuille</h2>
        <p role="status" className="mt-0.5 text-sm text-navy-700">
          {!isReady
            ? "Indiquez d'abord quelles colonnes contiennent l'encours et les jours de retard."
            : isPrepared
              ? "Prêt : la synthèse ouvre le rapport, le détail du risque suit, puis vos autres analyses."
              : "Une synthèse d'une page pour la direction ou les bailleurs, puis le PAR par agence, agent de crédit, produit… Vos autres analyses suivent."}
        </p>
      </div>
      {isReady ? (
        <button type="button" onClick={prepare} className={isPrepared ? "btn-ghost" : "btn-primary"}>
          {isPrepared ? "Préparer à nouveau" : "Préparer le rapport type"}
        </button>
      ) : (
        <Link href="/app/portefeuille" className="btn-primary">
          Choisir les colonnes
        </Link>
      )}
    </div>
  );
}
