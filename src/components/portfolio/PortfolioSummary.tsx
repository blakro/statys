"use client";

import { useMemo } from "react";
import { formatCount, formatPercent } from "@/lib/format";
import { formatPar, meetsNorm, PAR_LEVELS, Portfolio } from "@/lib/portfolio";
import { describeCounts, describeQuality, notices, qualitySection } from "@/lib/portfolio-report";
import {
  ConditionBadge,
  FigureCard,
  InterpretationCard,
  TableCard,
  useReportEntry,
  WarningNotice,
} from "@/components/AnalysisParts";

function Tile({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <div className="card p-4">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight text-navy-950">{value}</dd>
      <dd className="mt-2 text-xs text-slate-500">{children}</dd>
    </div>
  );
}

/** Encours, PAR 30, 90 et 180 face aux normes, et répartition par ancienneté du retard. */
export function PortfolioSummary({
  portfolio,
  variables,
}: {
  portfolio: Portfolio;
  /** Colonnes dont dépend le calcul ; tableau mémorisé. */
  variables: string[];
}) {
  const { total } = portfolio;
  const section = useMemo(() => qualitySection(portfolio, variables), [portfolio, variables]);
  useReportEntry(section);

  return (
    <div className="space-y-6">
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Encours brut" value={formatCount(total.outstanding)}>
          {describeCounts(portfolio)}
          {total.averageGranted !== null &&
            `, prêt moyen de ${formatCount(total.averageGranted)}`}
        </Tile>
        {PAR_LEVELS.map(({ label, delay, norm }, i) => {
          const met = meetsNorm(total.par[i], i);
          return (
            <Tile key={label} label={`${label} — ${delay}`} value={formatPar(total.par[i], i)}>
              <ConditionBadge met={met}>
                {met ? "✓ Norme respectée" : "▲ Norme dépassée"} : moins de {formatPercent(norm)}
              </ConditionBadge>
            </Tile>
          );
        })}
      </dl>
      {notices(portfolio).map((text) => (
        <WarningNotice key={text}>{text}</WarningNotice>
      ))}
      <InterpretationCard text={describeQuality(portfolio)} />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <FigureCard
          figure={section.figures[0]}
          ariaLabel="Part de l'encours par tranche de retard"
          className="h-80"
        />
        <TableCard table={section.tables[1]} />
      </div>
    </div>
  );
}
