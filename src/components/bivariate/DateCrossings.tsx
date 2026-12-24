"use client";

/** Croisements d'une date avec une variable qualitative ou avec une autre date. */

import { useMemo } from "react";
import { analysisKey, Dataset } from "@/lib/dataset";
import { buildPeriodCrosstab, MAX_CROSS_MODALITIES } from "@/lib/bivariate-prep";
import { plural } from "@/lib/format";
import { dateColumn, delays, PER_PERIOD, Timeline } from "@/lib/time-series";
import { WarningNotice } from "@/components/AnalysisParts";
import { CrosstabAnalysis } from "@/components/bivariate/CategoricalCategorical";
import { NumericSeries } from "@/components/univariate/NumericUnivariate";
import { describeIgnoredDates, describeSingleDate, usePeriods } from "@/components/usePeriods";

/** Un tableau croisé reste lisible jusqu'à une douzaine de lignes. */
const TARGET_PERIODS = 12;

/** La répartition d'une variable qualitative change-t-elle d'une période à l'autre ? */
export function DateCategorical({
  dataset,
  dateName,
  categoricalName,
}: {
  dataset: Dataset;
  dateName: string;
  categoricalName: string;
}) {
  const { column, timeline, picker } = usePeriods(dataset, dateName, {
    target: TARGET_PERIODS,
    max: MAX_CROSS_MODALITIES,
  });
  if (!timeline) return <WarningNotice>{describeSingleDate(column)}</WarningNotice>;
  const ignored = describeIgnoredDates(column);
  return (
    <div className="space-y-6">
      {ignored && <WarningNotice>{ignored}</WarningNotice>}
      <PeriodCrosstab
        dataset={dataset}
        dates={column.dates}
        dateName={dateName}
        categoricalName={categoricalName}
        timeline={timeline}
        picker={picker}
      />
    </div>
  );
}

function PeriodCrosstab({
  dataset,
  dates,
  dateName,
  categoricalName,
  timeline,
  picker,
}: {
  dataset: Dataset;
  dates: (Date | null)[];
  dateName: string;
  categoricalName: string;
  timeline: Timeline;
  picker: React.ReactNode;
}) {
  const crosstab = useMemo(
    () => buildPeriodCrosstab(dates, timeline, dataset, categoricalName),
    [dates, timeline, dataset, categoricalName]
  );
  const variables = useMemo(() => [dateName, categoricalName], [dateName, categoricalName]);
  return (
    <CrosstabAnalysis
      crosstab={crosstab}
      xName={`${dateName} (par ${PER_PERIOD[timeline.unit]})`}
      yName={categoricalName}
      variables={variables}
      cacheKey={`${analysisKey(dataset, dateName, categoricalName)}:${timeline.unit}`}
      defaultMode="share"
      controls={picker}
    />
  );
}

/** Délai entre deux dates d'une même ligne, étudié comme une variable quantitative. */
export function DateDelay({
  dataset,
  xName,
  yName,
}: {
  dataset: Dataset;
  xName: string;
  yName: string;
}) {
  const { days, reversed, negative } = useMemo(
    () => delays(dateColumn(dataset, xName).dates, dateColumn(dataset, yName).dates),
    [dataset, xName, yName]
  );
  const variables = useMemo(() => [xName, yName], [xName, yName]);
  const [from, to] = reversed ? [yName, xName] : [xName, yName];
  return (
    <div className="space-y-6">
      {negative > 0 && (
        <WarningNotice>
          {plural(negative, "ligne a", "lignes ont")} une date « {to} » antérieure à « {from} » :
          leur délai est négatif, vérifiez-les dans votre fichier.
        </WarningNotice>
      )}
      <NumericSeries
        name={`Délai en jours de ${from} à ${to}`}
        values={days}
        variables={variables}
        cacheKey={`${analysisKey(dataset, xName, yName)}:jours`}
      />
    </div>
  );
}
