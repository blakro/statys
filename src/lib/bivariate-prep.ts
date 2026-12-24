/**
 * Préparation des données bivariées côté navigateur : extraction de paires,
 * regroupement par modalité, tableau de contingence. Seul le strict
 * nécessaire est ensuite envoyé au moteur Python (le tableau de contingence
 * part même déjà agrégé — aucune donnée individuelle ne quitte la session).
 */

import { Dataset, isMissing } from "./dataset";
import { categoricalLabel, convertCell, numericColumn } from "./detect";
import { periodRanks, Timeline } from "./time-series";

/** Nombre maximal de modalités croisables (au-delà, l'analyse perd son sens). */
export const MAX_CROSS_MODALITIES = 30;

/** Ordre alphabétique français, où « T2 » précède « T10 ». */
const byLabel = new Intl.Collator("fr", { numeric: true }).compare;

/** Valeurs d'une variable quantitative, dans l'ordre des lignes (null = manquante). */
export function numericValues(dataset: Dataset, name: string): (number | null)[] {
  const i = dataset.columns.findIndex((c) => c.name === name);
  return numericColumn(dataset.rows, i, dataset.columns[i].numberFormat);
}

/** Ne garde que les lignes où les deux variables sont renseignées. */
export function completePairs(
  x: (number | null)[],
  y: (number | null)[]
): { x: number[]; y: number[] } {
  const pairs = { x: [] as number[], y: [] as number[] };
  for (let i = 0; i < x.length; i++) {
    const a = x[i];
    const b = y[i];
    if (a === null || b === null) continue;
    pairs.x.push(a);
    pairs.y.push(b);
  }
  return pairs;
}

/**
 * Regroupe les valeurs quantitatives par modalité de la variable qualitative,
 * dans l'ordre des libellés. Les lignes où l'une des deux valeurs manque sont
 * ignorées.
 */
export function groupNumericByCategory(
  dataset: Dataset,
  categoricalName: string,
  numericName: string
): { groups: Record<string, number[]>; excluded: number; tooManyGroups: boolean } {
  const ci = dataset.columns.findIndex((c) => c.name === categoricalName);
  const ni = dataset.columns.findIndex((c) => c.name === numericName);
  const { numberFormat } = dataset.columns[ni];
  const byModality = new Map<string, number[]>();
  let excluded = 0;
  for (const row of dataset.rows) {
    const rawCat = row[ci] ?? null;
    const num = convertCell(row[ni] ?? null, "numeric", numberFormat);
    if (rawCat === null || isMissing(rawCat) || typeof num !== "number" || !Number.isFinite(num)) {
      excluded++;
      continue;
    }
    const label = categoricalLabel(rawCat);
    const group = byModality.get(label);
    if (group) group.push(num);
    else byModality.set(label, [num]);
  }
  return {
    groups: Object.fromEntries([...byModality].sort(([a], [b]) => byLabel(a, b))),
    excluded,
    tooManyGroups: byModality.size > MAX_CROSS_MODALITIES,
  };
}

export interface Crosstab {
  rowLabels: string[];
  colLabels: string[];
  observed: number[][];
  /** Lignes ignorées (valeur manquante sur l'une des deux variables). */
  excluded: number;
  total: number;
  tooManyModalities: boolean;
}

/** Modalité de chaque ligne ; null = manquante. */
function categoryLabels(dataset: Dataset, name: string): (string | null)[] {
  const i = dataset.columns.findIndex((c) => c.name === name);
  return dataset.rows.map((row) => {
    const v = row[i] ?? null;
    return v === null || isMissing(v) ? null : categoricalLabel(v);
  });
}

/**
 * Compte les couples de modalités. Les lignes où l'une des deux manque sont
 * exclues du test (conformément à l'usage). Modalités par effectif décroissant,
 * sauf en ligne si `rowOrder` impose un ordre.
 */
function tabulate(
  rows: (string | null)[],
  cols: (string | null)[],
  rowOrder?: string[]
): Crosstab {
  const counts = new Map<string, Map<string, number>>();
  const rowTotals = new Map<string, number>();
  const colTotals = new Map<string, number>();
  let total = 0;
  rows.forEach((r, i) => {
    const c = cols[i];
    if (r === null || c === null) return;
    const inner = counts.get(r) ?? new Map<string, number>();
    inner.set(c, (inner.get(c) ?? 0) + 1);
    counts.set(r, inner);
    rowTotals.set(r, (rowTotals.get(r) ?? 0) + 1);
    colTotals.set(c, (colTotals.get(c) ?? 0) + 1);
    total++;
  });

  const byTotal = (totals: Map<string, number>) =>
    [...totals].sort((a, b) => b[1] - a[1]).map(([label]) => label);
  const rowLabels = rowOrder?.filter((label) => rowTotals.has(label)) ?? byTotal(rowTotals);
  const colLabels = byTotal(colTotals);
  return {
    rowLabels,
    colLabels,
    observed: rowLabels.map((r) => colLabels.map((c) => counts.get(r)?.get(c) ?? 0)),
    excluded: rows.length - total,
    total,
    tooManyModalities:
      rowLabels.length > MAX_CROSS_MODALITIES || colLabels.length > MAX_CROSS_MODALITIES,
  };
}

export function buildCrosstab(dataset: Dataset, xName: string, yName: string): Crosstab {
  return tabulate(categoryLabels(dataset, xName), categoryLabels(dataset, yName));
}

/** Croise les périodes d'une date, dans l'ordre chronologique, avec une variable qualitative. */
export function buildPeriodCrosstab(
  dates: (Date | null)[],
  timeline: Timeline,
  dataset: Dataset,
  categoricalName: string
): Crosstab {
  const periods = periodRanks(dates, timeline).map((i) => (i === null ? null : timeline.labels[i]));
  return tabulate(periods, categoryLabels(dataset, categoricalName), timeline.labels);
}
