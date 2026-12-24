"use client";

import { useMemo, useState } from "react";
import type { Dataset } from "@/lib/dataset";
import { formatCount, formatDay } from "@/lib/format";
import {
  dateColumn,
  DateColumn,
  defaultTimeline,
  PERIOD_LABELS,
  PeriodUnit,
  timelines,
} from "@/lib/time-series";
import { SegmentedControl } from "@/components/AnalysisParts";

/**
 * Découpage d'une date en périodes, réglable par l'utilisateur. `target` :
 * nombre de périodes à ne pas dépasser dans le découpage proposé d'emblée ;
 * `max` : dans ceux qu'il peut choisir.
 */
export function usePeriods(
  dataset: Dataset,
  dateName: string,
  { target, max }: { target: number; max?: number }
) {
  const column = useMemo(() => dateColumn(dataset, dateName), [dataset, dateName]);
  const options = useMemo(
    () => (column.range ? timelines(column.range, max) : []),
    [column, max]
  );
  const [unit, setUnit] = useState<PeriodUnit | null>(null);
  const timeline = options.find((t) => t.unit === unit) ?? defaultTimeline(options, target) ?? null;

  const picker = timeline && (
    <SegmentedControl
      label="Durée d'une période"
      options={options.map((t) => [t.unit, PERIOD_LABELS[t.unit]] as const)}
      value={timeline.unit}
      onChange={setUnit}
    />
  );
  return { column, timeline, picker };
}

/** Pourquoi une colonne de dates ne se découpe pas en périodes. */
export function describeSingleDate({ range }: DateColumn): string {
  return range
    ? `Toutes les dates tombent le même jour (${formatDay(range[0])}) : il n'y a pas d'évolution à décrire.`
    : "Aucune date exploitable dans cette colonne.";
}

/** Lignes laissées de côté faute de date utilisable, ou null s'il n'y en a pas. */
export function describeIgnoredDates({ missing, implausible }: DateColumn): string | null {
  const parts = [
    ...(missing > 0 ? [`${formatCount(missing)} sans date`] : []),
    ...(implausible > 0
      ? [`${formatCount(implausible)} avec une date conventionnelle (comme 31/12/9999)`]
      : []),
  ];
  return parts.length > 0 ? `Lignes laissées de côté : ${parts.join(", ")}.` : null;
}
