"use client";

import { useCallback, useMemo, useState } from "react";
import { analysisKey, Dataset } from "@/lib/dataset";
import { numericValues } from "@/lib/bivariate-prep";
import { CorrelationMatrixResult, fetchCorrelationMatrix } from "@/lib/api";
import { correlationFigure } from "@/lib/figures";
import { formatCoefficient, formatPEquals } from "@/lib/format";
import { useAnalysis } from "@/lib/use-analysis";
import { AnalysisSkeleton } from "@/components/Skeleton";
import {
  describeSample,
  ErrorNotice,
  FigureCard,
  InterpretationCard,
  SampleNotice,
  SegmentedControl,
  useReportEntry,
  WarningNotice,
} from "@/components/AnalysisParts";

const METHODS = [
  ["pearson", "Pearson"],
  ["spearman", "Spearman"],
  ["kendall", "Kendall"],
] as const;
type Method = (typeof METHODS)[number][0];

/** Limite de l'API. */
const MAX_VARIABLES = 20;

/** Met en avant la paire la plus liée, et explique les cases vides. */
function describe({ variables, matrix, pvalues }: CorrelationMatrixResult): string {
  let best: { i: number; j: number; r: number } | null = null;
  let undefinedPairs = false;
  for (let i = 0; i < variables.length; i++) {
    for (let j = i + 1; j < variables.length; j++) {
      const r = matrix[i][j];
      if (r === null) undefinedPairs = true;
      else if (!best || Math.abs(r) > Math.abs(best.r)) best = { i, j, r };
    }
  }
  const sentences = [
    best
      ? `Les deux variables les plus liées sont « ${variables[best.i]} » et « ${variables[best.j]} » ` +
        `(r = ${formatCoefficient(best.r)}, ${formatPEquals(pvalues[best.i][best.j])}).`
      : "Aucune corrélation n'est calculable entre ces variables.",
    ...(undefinedPairs
      ? [
          "« — » : corrélation non calculable, car l'une des deux variables est constante ou n'est presque jamais renseignée en même temps que l'autre.",
        ]
      : []),
  ];
  return sentences.join(" ");
}

/** Matrice de corrélation pour ≥ 3 variables quantitatives (heatmap). */
export function CorrelationMatrix({ dataset }: { dataset: Dataset }) {
  const numericColumns = dataset.columns.filter((c) => c.type === "numeric").map((c) => c.name);
  const [selected, setSelected] = useState<string[]>(numericColumns.slice(0, 6));
  const [method, setMethod] = useState<Method>("pearson");

  const run = useCallback(
    () =>
      fetchCorrelationMatrix(
        Object.fromEntries(selected.map((name) => [name, numericValues(dataset, name)])),
        method,
        analysisKey(dataset, ...selected)
      ),
    [dataset, selected, method]
  );
  const { result, failure, pending, retry } = useAnalysis(selected.length >= 2 ? run : null);

  const section = useMemo(() => {
    if (!result) return null;
    const { variables, sample } = result;
    const methodLabel = METHODS.find(([key]) => key === result.method)?.[1];
    return {
      // Une section par méthode : changer de variables met la sienne à jour.
      id: `cm:${result.method}`,
      kind: "correlation-matrix" as const,
      variables,
      title: `Matrice de corrélation (${methodLabel})`,
      subtitle: [
        `${variables.length} variables, paires complètes deux à deux`,
        ...(sample ? [`calculs sur un ${describeSample(sample)}`] : []),
      ].join(" — "),
      interpretation: describe(result),
      figures: [correlationFigure(`Corrélations de ${methodLabel}`, result)],
      tables: [],
    };
  }, [result]);
  useReportEntry(section);

  function toggle(name: string) {
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  }

  if (numericColumns.length < 3) {
    return (
      <WarningNotice>
        La matrice de corrélation demande au moins trois variables quantitatives dans le jeu de
        données.
      </WarningNotice>
    );
  }

  return (
    <div className="space-y-6">
      <div className="card space-y-4 p-4">
        <div>
          <div className="mb-2 text-sm font-medium text-slate-700">
            Variables quantitatives à croiser ({selected.length} sélectionnées, {MAX_VARIABLES} max)
          </div>
          <div className="flex flex-wrap gap-2">
            {numericColumns.map((name) => {
              const active = selected.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggle(name)}
                  disabled={!active && selected.length >= MAX_VARIABLES}
                  aria-pressed={active}
                  className={`rounded-lg border px-3 py-1.5 text-sm transition disabled:opacity-50 ${
                    active
                      ? "border-navy-700 bg-navy-800 text-white"
                      : "border-slate-300 bg-white text-slate-600 hover:border-navy-400"
                  }`}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-slate-700">Méthode :</span>
          <SegmentedControl
            label="Méthode de corrélation"
            options={METHODS}
            value={method}
            onChange={setMethod}
          />
        </div>
      </div>

      {selected.length < 2 ? (
        <p className="text-sm text-slate-500">Sélectionnez au moins deux variables.</p>
      ) : failure ? (
        <ErrorNotice failure={failure} onRetry={retry} />
      ) : !result || !section ? (
        <AnalysisSkeleton />
      ) : (
        <div
          aria-busy={pending}
          className={`space-y-6 transition-opacity ${pending ? "opacity-50" : ""}`}
        >
          <SampleNotice sample={result.sample} />
          <InterpretationCard text={section.interpretation} />
          <FigureCard
            figure={section.figures[0]}
            ariaLabel="Matrice de corrélation"
            className="h-[480px]"
          />
        </div>
      )}
    </div>
  );
}
