"use client";

import { useCallback, useMemo } from "react";
import { analysisKey, Dataset } from "@/lib/dataset";
import { completePairs, numericValues } from "@/lib/bivariate-prep";
import { fetchNumericNumeric } from "@/lib/api";
import { regressionFigure } from "@/lib/figures";
import {
  formatCoefficient,
  formatInterval,
  formatNumber,
  formatP,
  plural,
} from "@/lib/format";
import { extent } from "@/lib/numbers";
import { useAnalysis } from "@/lib/use-analysis";
import { AnalysisSkeleton } from "@/components/Skeleton";
import {
  describeSample,
  ErrorNotice,
  FigureCard,
  InterpretationCard,
  SampleNotice,
  TableCard,
  useReportEntry,
} from "@/components/AnalysisParts";

/** Quantitatif × quantitatif : nuage + régression, trois corrélations avec IC. */
export function NumericNumeric({
  dataset,
  xName,
  yName,
}: {
  dataset: Dataset;
  xName: string;
  yName: string;
}) {
  const pairs = useMemo(
    () => completePairs(numericValues(dataset, xName), numericValues(dataset, yName)),
    [dataset, xName, yName]
  );
  const excluded = dataset.rows.length - pairs.x.length;

  const run = useCallback(
    () => fetchNumericNumeric(pairs.x, pairs.y, analysisKey(dataset, xName, yName)),
    [dataset, xName, yName, pairs]
  );
  const { result, failure, retry } = useAnalysis(run);

  const section = useMemo(() => {
    if (!result) return null;
    const { regression, sample } = result;
    return {
      id: `nn:${xName}|${yName}`,
      kind: "bivariate-nn" as const,
      variables: [xName, yName],
      title: `Corrélation — ${xName} × ${yName}`,
      subtitle: [
        plural(pairs.x.length, "paire complète", "paires complètes"),
        ...(excluded > 0 ? [plural(excluded, "ligne exclue", "lignes exclues")] : []),
        ...(sample ? [`calculs sur un ${describeSample(sample)}`] : []),
      ].join(" — "),
      interpretation: result.interpretation,
      figures: [
        regressionFigure(
          xName,
          yName,
          pairs,
          regression,
          extent(pairs.x),
          `Régression (R² = ${formatCoefficient(regression.r_squared)})`
        ),
      ],
      tables: [
        {
          title: "Coefficients de corrélation",
          columns: ["Coefficient", "r", "p-value", "IC 95 %"],
          rows: (
            [
              ["Pearson (linéaire)", result.pearson],
              ["Spearman (rangs)", result.spearman],
              ["Kendall (τ, rangs)", result.kendall],
            ] as const
          ).map(([label, { r, pvalue, ci95 }]) => [
            label,
            formatCoefficient(r),
            formatP(pvalue),
            formatInterval(ci95),
          ]),
        },
      ],
    };
  }, [result, xName, yName, pairs, excluded]);
  useReportEntry(section);

  if (failure) return <ErrorNotice failure={failure} onRetry={retry} />;
  if (!result || !section) return <AnalysisSkeleton />;

  const { slope, intercept } = result.regression;

  return (
    <div className="space-y-6">
      <SampleNotice sample={result.sample} />
      <InterpretationCard text={result.interpretation} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-2">
          <FigureCard
            figure={section.figures[0]}
            ariaLabel={`Nuage de points ${xName} × ${yName}`}
            className="h-96"
          />
          <p className="text-xs text-slate-500">
            {yName} = {formatNumber(slope)} × {xName} {intercept >= 0 ? "+" : "−"}{" "}
            {formatNumber(Math.abs(intercept))} — {section.subtitle}
          </p>
        </div>
        <TableCard
          table={section.tables[0]}
          note="Chaque coefficient avec sa p-value et son intervalle de confiance à 95 %."
        />
      </div>
    </div>
  );
}
