"use client";

import { useMemo } from "react";
import type { Portfolio } from "@/lib/portfolio";
import { breakdownSection } from "@/lib/portfolio-report";
import { FigureCard, InterpretationCard, TableCard, useReportEntry } from "@/components/AnalysisParts";

/** PAR de chaque agence, agent, produit… : où se trouve le risque. */
export function PortfolioBreakdown({
  portfolio,
  name,
  label,
  variables,
  children,
}: {
  portfolio: Portfolio;
  /** Colonne de la répartition, et son nom en toutes lettres. */
  name: string;
  label: string;
  /** Colonnes dont dépend le calcul ; tableau mémorisé. */
  variables: string[];
  /** Choix de la répartition. */
  children: React.ReactNode;
}) {
  const section = useMemo(
    () => breakdownSection(portfolio, { name, label }, variables),
    [portfolio, name, label, variables]
  );
  useReportEntry(section);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-lg font-semibold tracking-tight text-navy-950">Où se trouve le risque ?</h2>
        {children}
      </div>
      <InterpretationCard text={section.interpretation} />
      <FigureCard figure={section.figures[0]} ariaLabel={section.figures[0].title} />
      <TableCard
        table={section.tables[0]}
        note="Part du risque : poids du groupe dans l'encours en retard de 30 jours ou plus."
        className="max-h-[36rem]"
      />
    </div>
  );
}
