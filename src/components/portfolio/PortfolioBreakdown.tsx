"use client";

import { useMemo } from "react";
import { riskFigure } from "@/lib/figures";
import { formatCount, formatPercent, plural } from "@/lib/format";
import {
  DELAY_BANDS,
  FIRST_RISKY_BAND,
  formatPar,
  meetsNorm,
  MIN_COMPARABLE_LOANS,
  PAR_LEVELS,
  Portfolio,
  Slice,
} from "@/lib/portfolio";
import { MISSING_LABEL } from "@/lib/univariate-prep";
import { FigureCard, InterpretationCard, TableCard, useReportEntry } from "@/components/AnalysisParts";

/** Encours des prêts en retard de 30 jours ou plus. */
const atRisk = ({ bands }: Slice) =>
  bands.slice(FIRST_RISKY_BAND).reduce((sum, b) => sum + b.outstanding, 0);

function describe({ total, groups }: Portfolio): string {
  if (atRisk(total) === 0) return "Aucun prêt n'a 30 jours de retard ou plus.";
  const named = groups.filter((g) => g.label !== MISSING_LABEL);
  const comparable = named
    .filter((g) => g.loans >= MIN_COMPARABLE_LOANS)
    .sort((a, b) => b.par[0] - a.par[0]);
  const small = named.length - comparable.length;
  const setAside =
    small > 0
      ? ` ${plural(small, "groupe de moins", "groupes de moins")} de ${MIN_COMPARABLE_LOANS} prêts actifs ` +
        `${small > 1 ? "sont laissés" : "est laissé"} de côté : un seul impayé y change beaucoup le PAR.`
      : "";
  if (comparable.length < 2) return `Trop peu de prêts par groupe pour les comparer.${setAside}`;

  const worst = comparable[0];
  const best = comparable[comparable.length - 1];
  const above = comparable.filter((g) => !meetsNorm(g.par[0], 0)).length;
  const counted =
    above === 0
      ? "Aucun groupe comparé n'atteint"
      : above === comparable.length
        ? "Tous les groupes comparés atteignent ou dépassent"
        : `${above} des ${comparable.length} groupes comparés ${above > 1 ? "atteignent ou dépassent" : "atteint ou dépasse"}`;
  const scope = small > 0 ? `Parmi les groupes d'au moins ${MIN_COMPARABLE_LOANS} prêts, ` : "";
  return (
    `${scope}« ${worst.label} » a le PAR 30 le plus élevé (${formatPar(worst.par[0], 0)}) ` +
    `et « ${best.label} » le plus bas (${formatPar(best.par[0], 0)}). ` +
    `« ${worst.label} » porte ${formatPercent((100 * atRisk(worst)) / atRisk(total))} de l'encours à risque ` +
    `pour ${formatPercent((100 * worst.outstanding) / total.outstanding)} de l'encours total. ` +
    `${counted} ` +
    `${formatPercent(PAR_LEVELS[0].norm)}, la norme fixée pour l'institution entière.${setAside}`
  );
}

/** PAR de chaque agence, agent, produit… : où se trouve le risque. */
export function PortfolioBreakdown({
  portfolio,
  dimension,
  variables,
  children,
}: {
  portfolio: Portfolio;
  dimension: string;
  /** Colonnes dont dépend le calcul ; tableau mémorisé. */
  variables: string[];
  /** Choix de la répartition. */
  children: React.ReactNode;
}) {
  const { total, groups } = portfolio;

  const section = useMemo(() => {
    const showAverage = total.averageGranted !== null;
    const riskyBands = DELAY_BANDS.slice(FIRST_RISKY_BAND);
    const row = (slice: Slice) => [
      slice.label,
      formatCount(slice.loans),
      formatCount(slice.outstanding),
      ...slice.par.map(formatPar),
      atRisk(total) > 0 ? formatPercent((100 * atRisk(slice)) / atRisk(total)) : "—",
      ...(showAverage
        ? [slice.averageGranted === null ? "—" : formatCount(slice.averageGranted)]
        : []),
    ];
    return {
      id: `portfolio:${dimension}`,
      kind: "portfolio" as const,
      variables: [...variables, dimension],
      title: `Portefeuille à risque par ${dimension}`,
      subtitle: `${plural(groups.length, "groupe")} — ${plural(total.loans, "prêt actif", "prêts actifs")}`,
      interpretation: describe(portfolio),
      figures: [
        riskFigure(
          `PAR 30 par ${dimension}, selon l'ancienneté du retard`,
          groups.map((g) => ({
            label: g.label,
            shares: riskyBands.map(
              (_, i) => (100 * g.bands[FIRST_RISKY_BAND + i].outstanding) / g.outstanding
            ),
            // Un PAR élevé sur quelques prêts ne se lit pas comme les autres.
            total:
              formatPar(g.par[0], 0) +
              (g.loans < MIN_COMPARABLE_LOANS ? ` (${plural(g.loans, "prêt")})` : ""),
          })),
          riskyBands,
          PAR_LEVELS[0].norm
        ),
      ],
      tables: [
        {
          title: `Détail par ${dimension}`,
          columns: [
            dimension,
            "Prêts",
            "Encours",
            ...PAR_LEVELS.map((l) => l.label),
            "Part du risque",
            ...(showAverage ? ["Prêt moyen"] : []),
          ],
          // Le total d'abord : le rapport n'imprime que les premières lignes d'un long tableau.
          rows: [row(total), ...groups.map(row)],
        },
      ],
    };
  }, [portfolio, total, groups, dimension, variables]);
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
