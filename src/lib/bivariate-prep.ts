/**
 * Préparation des données bivariées côté navigateur : extraction de paires,
 * regroupement par modalité, tableau de contingence. Seul le strict
 * nécessaire est ensuite envoyé au moteur Python (le tableau de contingence
 * part même déjà agrégé — aucune donnée individuelle ne quitte la session).
 */

import { Dataset, isMissing } from "./dataset";
import { categoricalLabel, convertCell, numericColumn } from "./detect";

/** Nombre maximal de modalités croisables (au-delà, l'analyse perd son sens). */
export const MAX_CROSS_MODALITIES = 30;

/** Valeurs d'une variable quantitative, dans l'ordre des lignes (null = manquante). */
export function numericValues(dataset: Dataset, name: string): (number | null)[] {
  const i = dataset.columns.findIndex((c) => c.name === name);
  return numericColumn(dataset.rows, i, dataset.columns[i].numberFormat);
}

/**
 * Regroupe les valeurs quantitatives par modalité de la variable qualitative.
 * Les lignes où l'une des deux valeurs manque sont ignorées.
 */
export function groupNumericByCategory(
  dataset: Dataset,
  categoricalName: string,
  numericName: string
): { groups: Record<string, number[]>; excluded: number; tooManyGroups: boolean } {
  const ci = dataset.columns.findIndex((c) => c.name === categoricalName);
  const ni = dataset.columns.findIndex((c) => c.name === numericName);
  const { numberFormat } = dataset.columns[ni];
  // Sans prototype : une modalité nommée « constructor » reste une clé ordinaire.
  const groups: Record<string, number[]> = Object.create(null);
  let excluded = 0;
  for (const row of dataset.rows) {
    const rawCat = row[ci] ?? null;
    const num = convertCell(row[ni] ?? null, "numeric", numberFormat);
    if (rawCat === null || isMissing(rawCat) || typeof num !== "number" || !Number.isFinite(num)) {
      excluded++;
      continue;
    }
    const label = categoricalLabel(rawCat);
    (groups[label] ??= []).push(num);
  }
  return {
    groups,
    excluded,
    tooManyGroups: Object.keys(groups).length > MAX_CROSS_MODALITIES,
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

/**
 * Tableau de contingence trié par effectifs marginaux décroissants.
 * Les valeurs manquantes sont exclues du test (conformément à l'usage).
 */
export function buildCrosstab(dataset: Dataset, xName: string, yName: string): Crosstab {
  const xi = dataset.columns.findIndex((c) => c.name === xName);
  const yi = dataset.columns.findIndex((c) => c.name === yName);

  const counts = new Map<string, Map<string, number>>();
  const rowTotals = new Map<string, number>();
  const colTotals = new Map<string, number>();
  let excluded = 0;
  let total = 0;

  for (const row of dataset.rows) {
    const a = row[xi] ?? null;
    const b = row[yi] ?? null;
    if (a === null || b === null || isMissing(a) || isMissing(b)) {
      excluded++;
      continue;
    }
    const ra = categoricalLabel(a);
    const cb = categoricalLabel(b);
    const inner = counts.get(ra) ?? new Map<string, number>();
    inner.set(cb, (inner.get(cb) ?? 0) + 1);
    counts.set(ra, inner);
    rowTotals.set(ra, (rowTotals.get(ra) ?? 0) + 1);
    colTotals.set(cb, (colTotals.get(cb) ?? 0) + 1);
    total++;
  }

  const rowLabels = Array.from(rowTotals.entries())
    .sort((p, q) => q[1] - p[1])
    .map(([label]) => label);
  const colLabels = Array.from(colTotals.entries())
    .sort((p, q) => q[1] - p[1])
    .map(([label]) => label);

  const observed = rowLabels.map((r) =>
    colLabels.map((c) => counts.get(r)?.get(c) ?? 0)
  );

  return {
    rowLabels,
    colLabels,
    observed,
    excluded,
    total,
    tooManyModalities:
      rowLabels.length > MAX_CROSS_MODALITIES || colLabels.length > MAX_CROSS_MODALITIES,
  };
}
