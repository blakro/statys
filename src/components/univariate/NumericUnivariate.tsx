"use client";

import { useCallback, useMemo, useState } from "react";
import { analysisKey, Dataset } from "@/lib/dataset";
import { numericValues } from "@/lib/bivariate-prep";
import { fetchUnivariateNumeric, NumericStats } from "@/lib/api";
import { boxFigure, histogramFigure, qqFigure, sequenceFigure } from "@/lib/figures";
import {
  formatCoefficient,
  formatCount,
  formatInterval,
  formatNumber,
  formatP,
  formatPEquals,
  formatPercent,
  plural,
} from "@/lib/format";
import { boxStats } from "@/lib/numbers";
import { useAnalysis } from "@/lib/use-analysis";
import { AnalysisSkeleton } from "@/components/Skeleton";
import { ErrorNotice, FigureCard, useReportEntry } from "@/components/AnalysisParts";

/** Indicateurs descriptifs, regroupés comme à l'écran ; le rapport les met bout à bout. */
function describeStats({ n, central, dispersion, position, outliers }: NumericStats) {
  const share = (count: number) => formatPercent((count / n) * 100);
  return [
    {
      title: "Somme et tendance centrale",
      rows: [
        ["Somme", formatNumber(central.sum)],
        ["Moyenne", formatNumber(central.mean)],
        ["IC 95 % de la moyenne", formatInterval(central.ci95)],
        ["Médiane", formatNumber(central.median)],
        [
          "Mode (part des valeurs)",
          central.mode === null
            ? "—"
            : `${formatNumber(central.mode)} (${share(central.mode_count)})`,
        ],
      ],
    },
    {
      title: "Dispersion",
      rows: [
        ["Écart-type", formatNumber(dispersion.std)],
        ["Variance", formatNumber(dispersion.variance)],
        ["Écart interquartile (IQR)", formatNumber(dispersion.iqr)],
        ["Étendue", formatNumber(dispersion.range)],
        ["Coefficient de variation", formatPercent(dispersion.cv && dispersion.cv * 100)],
        ["Valeurs atypiques", `${formatCount(outliers)} (${share(outliers)})`],
      ],
    },
    {
      title: "Position et forme",
      rows: [
        ["Minimum", formatNumber(position.min)],
        ["P10", formatNumber(position.p10)],
        ["Q1", formatNumber(position.q1)],
        ["Q3", formatNumber(position.q3)],
        ["P90", formatNumber(position.p90)],
        ["Maximum", formatNumber(position.max)],
        ["Asymétrie (skewness)", formatNumber(position.skewness)],
        ["Aplatissement (kurtosis)", formatNumber(position.kurtosis)],
      ],
    },
  ];
}

/** Analyse univariée d'une variable quantitative du fichier. */
export function NumericUnivariate({ dataset, columnName }: { dataset: Dataset; columnName: string }) {
  const values = useMemo(() => numericValues(dataset, columnName), [dataset, columnName]);
  const variables = useMemo(() => [columnName], [columnName]);
  return (
    <NumericSeries
      name={columnName}
      values={values}
      variables={variables}
      cacheKey={analysisKey(dataset, columnName)}
    />
  );
}

/** Analyse d'une série de nombres : une variable du fichier, ou une grandeur qui en est déduite. */
export function NumericSeries({
  name,
  values,
  variables,
  cacheKey,
}: {
  name: string;
  /** Une valeur par ligne du fichier, null si elle manque. */
  values: (number | null)[];
  /** Colonnes dont la série dépend ; tableau mémorisé. */
  variables: string[];
  cacheKey: string;
}) {
  const present = useMemo(() => values.filter((v): v is number => v !== null), [values]);

  const run = useCallback(() => fetchUnivariateNumeric(values, cacheKey), [values, cacheKey]);
  const { result, failure, retry } = useAnalysis(run);

  const [bins, setBins] = useState(30);
  const [jitter, setJitter] = useState(false);

  const histogram = useMemo(
    () => histogramFigure(name, present, bins),
    [name, present, bins]
  );
  const box = useMemo(
    () => (present.length > 0 ? boxFigure(name, boxStats(present)) : null),
    [name, present]
  );
  const qq = useMemo(
    () =>
      result?.qq
        ? qqFigure(result.qq, `Droite de Henry (R² = ${formatCoefficient(result.qq.r_squared)})`)
        : null,
    [result]
  );
  const spread = jitter && result ? result.stats.dispersion.iqr || result.stats.dispersion.std : 0;
  const sequence = useMemo(
    () =>
      sequenceFigure(
        name,
        spread === 0 ? present : present.map((v) => v + (Math.random() - 0.5) * 0.1 * spread)
      ),
    [name, present, spread]
  );

  const section = useMemo(() => {
    if (!result || !box) return null;
    const { stats, normality } = result;
    return {
      id: `uni-num:${variables.join("|")}`,
      kind: "univariate-numeric" as const,
      variables,
      title: `Analyse univariée — ${name}`,
      subtitle:
        `Variable quantitative — ${plural(stats.n, "valeur analysée", "valeurs analysées")}` +
        (result.excluded > 0 ? `, ${plural(result.excluded, "exclue")}` : ""),
      interpretation: result.interpretation,
      figures: [histogram, box, ...(qq ? [qq] : [])],
      tables: [
        {
          title: "Statistiques descriptives",
          columns: ["Indicateur", "Valeur"],
          rows: describeStats(stats).flatMap((group) => group.rows),
        },
        ...(normality
          ? [
              {
                title: "Test de normalité",
                columns: ["Test", "Statistique", "p-value", "Conclusion"],
                rows: [
                  [
                    normality.test,
                    formatNumber(normality.statistic),
                    formatP(normality.pvalue),
                    normality.normal
                      ? "compatible avec la loi normale"
                      : "s'écarte de la loi normale",
                  ],
                ],
              },
            ]
          : []),
      ],
    };
  }, [result, name, variables, histogram, box, qq]);
  useReportEntry(section);

  if (failure) return <ErrorNotice failure={failure} onRetry={retry} />;
  if (!result) return <AnalysisSkeleton />;

  const { stats, normality } = result;

  return (
    <div className="space-y-6">
      {/* Interprétation automatique + test de normalité */}
      <div className="card p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`badge ${
              normality === null
                ? "bg-slate-100 text-slate-600"
                : normality.normal
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-700"
            }`}
          >
            {normality === null
              ? "Normalité non testable"
              : normality.normal
                ? "Compatible avec la loi normale"
                : "Non normale"}
          </span>
          {normality && (
            <span className="text-xs text-slate-500">
              {normality.test} ({normality.reason}) — statistique ={" "}
              {formatNumber(normality.statistic)}, {formatPEquals(normality.pvalue)}
            </span>
          )}
        </div>
        <p className="mt-2 text-sm text-slate-700">{result.interpretation}</p>
        <p className="mt-1 text-xs text-slate-500">
          {plural(stats.n, "valeur analysée", "valeurs analysées")}
          {result.excluded > 0 &&
            ` — ${plural(result.excluded, "manquante ou non numérique exclue", "manquantes ou non numériques exclues")}`}
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <FigureCard figure={histogram} ariaLabel={`Histogramme de ${name}`} className="h-64">
          <label className="mb-1 flex items-center gap-2 text-xs text-slate-500">
            Classes : <span className="font-medium tabular-nums">{bins}</span>
            <input
              type="range"
              min={5}
              max={100}
              step={1}
              value={bins}
              onChange={(e) => setBins(Number(e.target.value))}
              className="w-40 accent-navy-700"
              aria-label="Nombre de classes de l'histogramme"
            />
          </label>
        </FigureCard>

        {box && (
          <FigureCard
            figure={box}
            ariaLabel={`Boîte à moustaches de ${name}`}
            className="h-72"
          />
        )}

        {qq ? (
          <FigureCard figure={qq} ariaLabel={`QQ-plot de ${name}`} className="h-72" />
        ) : (
          <div className="card p-4 text-sm text-slate-500">
            Échantillon trop petit pour un QQ-plot.
          </div>
        )}

        <FigureCard
          figure={sequence}
          ariaLabel={`Valeurs de ${name} dans l'ordre du fichier`}
          className="h-64"
        >
          <label className="mb-1 flex items-center gap-2 text-xs text-slate-500">
            <input
              type="checkbox"
              checked={jitter}
              onChange={(e) => setJitter(e.target.checked)}
              className="accent-navy-700"
            />
            Décaler légèrement les points superposés (utile pour des valeurs entières)
          </label>
        </FigureCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {describeStats(stats).map((group) => (
          <div key={group.title} className="card p-5">
            <h3 className="mb-2 text-sm font-semibold text-navy-950">{group.title}</h3>
            <table className="w-full text-sm">
              <tbody>
                {group.rows.map(([label, value]) => (
                  <tr key={label} className="border-b border-slate-100 last:border-0">
                    <th scope="row" className="py-1.5 pr-4 text-left font-normal text-slate-600">
                      {label}
                    </th>
                    <td className="py-1.5 text-right font-medium tabular-nums text-navy-950">
                      {value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}
