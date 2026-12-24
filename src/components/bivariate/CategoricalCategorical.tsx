"use client";

import { useCallback, useMemo, useState } from "react";
import { analysisKey, Dataset } from "@/lib/dataset";
import { buildCrosstab, Crosstab, MAX_CROSS_MODALITIES } from "@/lib/bivariate-prep";
import { fetchCategoricalCategorical } from "@/lib/api";
import { crossFigure, CrossMode } from "@/lib/figures";
import {
  formatCoefficient,
  formatCount,
  formatNumber,
  formatPEquals,
  formatStatistic,
  plural,
} from "@/lib/format";
import { useAnalysis } from "@/lib/use-analysis";
import { AnalysisSkeleton } from "@/components/Skeleton";
import {
  ErrorNotice,
  FigureCard,
  InterpretationCard,
  SegmentedControl,
  TestResult,
  useReportEntry,
  WarningNotice,
} from "@/components/AnalysisParts";

const CHART_MODES = [
  ["stack", "Empilé"],
  ["share", "En %"],
  ["group", "Groupé"],
] as const;

const TABLE_VIEWS = [
  ["observed", "Observés"],
  ["expected", "Attendus"],
  ["residuals", "Résidus standardisés"],
] as const;
type TableView = (typeof TABLE_VIEWS)[number][0];

/** Croisement de deux variables qualitatives du fichier. */
export function CategoricalCategorical({
  dataset,
  xName,
  yName,
}: {
  dataset: Dataset;
  xName: string;
  yName: string;
}) {
  const crosstab = useMemo(() => buildCrosstab(dataset, xName, yName), [dataset, xName, yName]);
  const variables = useMemo(() => [xName, yName], [xName, yName]);
  return (
    <CrosstabAnalysis
      crosstab={crosstab}
      xName={xName}
      yName={yName}
      variables={variables}
      cacheKey={analysisKey(dataset, xName, yName)}
    />
  );
}

/** Contingence, Khi-deux / Fisher / simulation, V de Cramér, résidus. */
export function CrosstabAnalysis({
  crosstab,
  xName,
  yName,
  variables,
  cacheKey,
  defaultMode = "stack",
  controls,
}: {
  crosstab: Crosstab;
  /** Ce que comptent les lignes et les colonnes du tableau. */
  xName: string;
  yName: string;
  /** Colonnes du fichier dont le tableau dépend ; tableau mémorisé. */
  variables: string[];
  cacheKey: string;
  defaultMode?: CrossMode;
  /** Réglages propres à l'appelant, affichés avec ceux du graphique. */
  controls?: React.ReactNode;
}) {
  const { rowLabels, colLabels, observed, total, excluded } = crosstab;
  const testable =
    !crosstab.tooManyModalities && rowLabels.length >= 2 && colLabels.length >= 2;

  const [mode, setMode] = useState<CrossMode>(defaultMode);
  const [view, setView] = useState<TableView>("observed");

  const run = useCallback(
    () => fetchCategoricalCategorical(observed, rowLabels, colLabels, cacheKey),
    [observed, rowLabels, colLabels, cacheKey]
  );
  const { result, failure, retry } = useAnalysis(testable ? run : null);

  const section = useMemo(() => {
    if (!result) return null;
    const { test } = result;
    const corner = `${xName} \\ ${yName}`;
    return {
      id: `cc:${variables.join("|")}`,
      kind: "bivariate-cc" as const,
      variables,
      title: `${xName} × ${yName}`,
      subtitle: `Tableau ${rowLabels.length} × ${colLabels.length} — ${plural(total, "observation")}`,
      interpretation: result.interpretation,
      figures: [crossFigure(xName, yName, crosstab, mode)],
      tables: [
        {
          title: "Test d'indépendance",
          columns: ["Élément", "Valeur"],
          rows: [
            ["Test", test.name + (test.reason ? ` (${test.reason})` : "")],
            [
              "Résultat",
              `${formatStatistic(test.statistic_label, test)}, ${formatPEquals(test.pvalue)}`,
            ],
            ["V de Cramér", `${formatCoefficient(result.cramer_v)} (effet ${result.cramer_v_magnitude})`],
            ["Effectif attendu min.", formatNumber(result.min_expected)],
          ],
        },
        {
          title: "Effectifs observés",
          columns: [corner, ...colLabels],
          rows: rowLabels.map((label, i) => [label, ...observed[i].map(formatCount)]),
        },
        // Sans association significative, un résidu élevé ne serait qu'un effet du hasard.
        ...(test.significant
          ? [
              {
                title: "Résidus standardisés ajustés (au-delà de ± 2 : écart notable)",
                columns: [corner, ...colLabels],
                rows: rowLabels.map((label, i) => [
                  label,
                  ...result.residuals[i].map(formatNumber),
                ]),
              },
            ]
          : []),
      ],
    };
  }, [result, xName, yName, variables, crosstab, rowLabels, colLabels, observed, total, mode]);
  useReportEntry(section);

  if (crosstab.tooManyModalities) {
    return (
      <WarningNotice>
        Une des deux variables dépasse {MAX_CROSS_MODALITIES} modalités : le croisement ne serait
        pas interprétable. Regroupez d&apos;abord les modalités rares.
      </WarningNotice>
    );
  }
  if (!testable) {
    return (
      <WarningNotice>
        Chaque variable doit avoir au moins deux modalités non manquantes pour tester
        l&apos;indépendance.
      </WarningNotice>
    );
  }
  if (failure) return <ErrorNotice failure={failure} onRetry={retry} />;
  if (!result || !section) return <AnalysisSkeleton />;

  const { test } = result;
  const cells = view === "observed" ? observed : result[view];

  return (
    <div className="space-y-6">
      <InterpretationCard text={result.interpretation} />

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <FigureCard
          figure={section.figures[0]}
          ariaLabel={`Diagramme en barres ${xName} × ${yName}`}
          className="h-96"
        >
          <div className="mb-2 flex flex-wrap gap-2">
            {controls}
            <SegmentedControl
              label="Présentation du graphique"
              options={CHART_MODES}
              value={mode}
              onChange={setMode}
            />
          </div>
        </FigureCard>

        <div className="card space-y-3 p-5 text-sm">
          <h3 className="font-semibold text-navy-950">Test d&apos;indépendance</h3>
          <TestResult
            name={test.name}
            reason={test.reason}
            statistic={formatStatistic(test.statistic_label, test)}
            pvalue={test.pvalue}
            effect={`V de Cramér = ${formatCoefficient(result.cramer_v)}`}
            magnitude={result.cramer_v_magnitude}
          />
          <dl className="grid grid-cols-2 gap-3">
            {[
              ["Effectif total (test)", formatCount(total)],
              ["Effectif attendu minimal", formatNumber(result.min_expected)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="font-medium tabular-nums text-navy-950">{value}</dd>
              </div>
            ))}
          </dl>
          {excluded > 0 && (
            <p className="text-xs text-slate-500">
              {plural(excluded, "ligne exclue", "lignes exclues")} (valeur manquante sur l&apos;une
              des deux variables).
            </p>
          )}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-navy-950">Tableau de contingence</h3>
          <SegmentedControl
            label="Contenu du tableau"
            options={TABLE_VIEWS}
            value={view}
            onChange={setView}
          />
        </div>
        {view === "residuals" && (
          <p className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
            {test.significant
              ? "En couleur, les combinaisons qui portent l'association : au-dessus de + 2, plus fréquentes qu'attendu ; en dessous de − 2, moins fréquentes."
              : "Aucune association significative : même au-delà de ± 2, ces écarts peuvent venir du hasard."}
          </p>
        )}
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  {xName} \ {yName}
                </th>
                {colLabels.map((label) => (
                  <th key={label} scope="col" className="px-4 py-2 text-right font-medium">
                    {label}
                  </th>
                ))}
                {view === "observed" && (
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Total
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rowLabels.map((label, i) => (
                <tr key={label}>
                  <th
                    scope="row"
                    title={label}
                    className="max-w-[160px] truncate px-4 py-2 text-left font-medium text-navy-950"
                  >
                    {label}
                  </th>
                  {cells[i].map((v, j) => {
                    const strong = view === "residuals" && test.significant && Math.abs(v) > 2;
                    const color = v > 0 ? "bg-navy-50 text-navy-800" : "bg-amber-50 text-amber-800";
                    return (
                      <td
                        key={j}
                        className={`px-4 py-2 text-right tabular-nums ${strong ? `font-semibold ${color}` : ""}`}
                      >
                        {formatNumber(v)}
                      </td>
                    );
                  })}
                  {view === "observed" && (
                    <td className="px-4 py-2 text-right font-medium tabular-nums text-slate-600">
                      {formatCount(observed[i].reduce((a, b) => a + b, 0))}
                    </td>
                  )}
                </tr>
              ))}
              {view === "observed" && (
                <tr className="bg-slate-50 font-medium">
                  <th scope="row" className="px-4 py-2 text-left">
                    Total
                  </th>
                  {colLabels.map((label, j) => (
                    <td key={label} className="px-4 py-2 text-right tabular-nums">
                      {formatCount(observed.reduce((sum, row) => sum + row[j], 0))}
                    </td>
                  ))}
                  <td className="px-4 py-2 text-right tabular-nums">{formatCount(total)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
