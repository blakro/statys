"use client";

import { useCallback, useMemo, useState } from "react";
import { analysisKey, Dataset } from "@/lib/dataset";
import { numericValues } from "@/lib/bivariate-prep";
import { fetchTrend } from "@/lib/api";
import { timeFigure } from "@/lib/figures";
import { formatCount, formatDay, formatNumber, formatPercent, plural } from "@/lib/format";
import { partialPeriods, PER_PERIOD, PeriodSummary, summarizePeriods } from "@/lib/time-series";
import { useAnalysis } from "@/lib/use-analysis";
import {
  ErrorNotice,
  FigureCard,
  InterpretationCard,
  SegmentedControl,
  TableCard,
  useReportEntry,
  WarningNotice,
} from "@/components/AnalysisParts";
import { describeIgnoredDates, describeSingleDate, usePeriods } from "@/components/usePeriods";

type Measure = keyof PeriodSummary;
const MEASURES: readonly (readonly [Measure, string])[] = [
  ["mean", "Moyenne"],
  ["median", "Médiane"],
  ["sum", "Somme"],
  ["count", "Effectif"],
];

/** Trois ans de données sont montrés par mois, au-delà par trimestre. */
const TARGET_PERIODS = 40;

/** Évolution par période : du nombre de lignes, ou d'une variable quantitative. */
export function TimeSeries({
  dataset,
  dateName,
  numericName,
}: {
  dataset: Dataset;
  dateName: string;
  numericName?: string;
}) {
  const { column, timeline, picker } = usePeriods(dataset, dateName, { target: TARGET_PERIODS });
  const [measure, setMeasure] = useState<Measure>(numericName ? "mean" : "count");

  const values = useMemo(
    () => (numericName ? numericValues(dataset, numericName) : undefined),
    [dataset, numericName]
  );
  const periods = useMemo(
    () => (timeline ? summarizePeriods(column.dates, timeline, values) : []),
    [column, timeline, values]
  );

  const variables = useMemo(
    () => (numericName ? [dateName, numericName] : [dateName]),
    [dateName, numericName]
  );
  const measureLabel = MEASURES.find(([key]) => key === measure)?.[1] ?? "";
  const measureName =
    measure === "count" ? "Nombre de lignes" : `${measureLabel} de « ${numericName} »`;

  const run = useCallback(() => {
    if (!timeline) return Promise.reject();
    return fetchTrend(
      {
        measure: measureName,
        unit: PER_PERIOD[timeline.unit],
        periods: timeline.labels,
        values: periods.map((p) => p[measure]),
      },
      `${analysisKey(dataset, ...variables)}:${timeline.unit}:${measure}`
    );
  }, [dataset, variables, timeline, periods, measure, measureName]);
  const { result, failure, pending, retry } = useAnalysis(timeline ? run : null);
  // Le graphique et le tableau sont calculés ici : ils n'attendent pas le moteur.
  const trend = pending ? null : result;

  const section = useMemo(() => {
    if (!timeline || !column.range) return null;
    const per = PER_PERIOD[timeline.unit];
    const total = periods.reduce((sum, p) => sum + p.count, 0);
    const excluded = column.dates.length - total;
    // Une moyenne sur la moitié d'un mois reste une moyenne ; un cumul, non.
    const additive = measure === "sum" || measure === "count";
    const partial = additive ? partialPeriods(column.range, timeline) : [];
    const slope = trend?.test?.significant && trend.test.slope !== 0 ? trend.test : null;
    return {
      id: `time:${variables.join("|")}`,
      kind: "time-series" as const,
      variables,
      title: numericName ? `${numericName} dans le temps (${dateName})` : `Évolution — ${dateName}`,
      subtitle: [
        `Du ${formatDay(column.range[0])} au ${formatDay(column.range[1])}`,
        plural(total, "ligne analysée", "lignes analysées"),
        ...(excluded > 0 ? [plural(excluded, "ligne exclue", "lignes exclues")] : []),
        ...(partial.length > 0 ? [`période incomplète : ${partial.join(" et ")}`] : []),
      ].join(" — "),
      interpretation: trend?.interpretation ?? "",
      figures: [
        timeFigure({
          title: `${measureName} par ${per}`,
          dateName,
          measure: measureName,
          periods: timeline.labels,
          values: periods.map((p) => p[measure]),
          additive,
          trend: slope && {
            ...slope,
            name: `Tendance : ${slope.slope > 0 ? "+" : ""}${formatNumber(slope.slope)} par ${per}`,
          },
        }),
      ],
      tables: [
        {
          title: `Détail par ${per}, du plus récent au plus ancien`,
          columns: numericName
            ? ["Période", "Effectif", "Moyenne", "Médiane", "Somme"]
            : ["Période", "Effectif", "Part"],
          // Le rapport ne garde que les premières lignes : ce sont les plus récentes.
          rows: periods
            .map((p, i) => [
              timeline.labels[i],
              formatCount(p.count),
              ...(numericName
                ? [formatNumber(p.mean), formatNumber(p.median), formatNumber(p.sum)]
                : [formatPercent((p.count / total) * 100)]),
            ])
            .reverse(),
        },
      ],
    };
  }, [column, timeline, periods, trend, measure, measureName, dateName, numericName, variables]);
  useReportEntry(trend ? section : null);

  if (!section) return <WarningNotice>{describeSingleDate(column)}</WarningNotice>;

  const ignored = describeIgnoredDates(column);
  return (
    <div className="space-y-6">
      {failure ? (
        <ErrorNotice failure={failure} onRetry={retry} />
      ) : (
        <InterpretationCard text={trend?.interpretation ?? "Recherche d'une tendance…"} />
      )}
      {ignored && <WarningNotice>{ignored}</WarningNotice>}
      <FigureCard
        figure={section.figures[0]}
        ariaLabel={section.figures[0].title}
        className="h-96"
      >
        <div className="mb-2 flex flex-wrap gap-2">
          {picker}
          {numericName && (
            <SegmentedControl
              label="Grandeur suivie"
              options={MEASURES}
              value={measure}
              onChange={setMeasure}
            />
          )}
        </div>
      </FigureCard>
      <TableCard table={section.tables[0]} note={section.subtitle} className="max-h-[30rem]" />
    </div>
  );
}
