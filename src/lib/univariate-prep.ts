/** Préparation de l'analyse univariée d'une variable qualitative, côté navigateur. */

import { Dataset, isMissing } from "./dataset";
import { categoricalLabel } from "./detect";
import type { Share } from "./figures";

export const MISSING_LABEL = "(manquant)";
/** Au-delà, le graphique s'en tient aux modalités les plus fréquentes, et le dit. */
export const MAX_BARS = 30;

export interface FrequencyRow {
  label: string;
  count: number;
  /** Part de toutes les lignes, manquantes comprises. */
  pct: number;
  cumulativePct: number;
  /** Part des seules lignes renseignées ; null pour les manquantes. */
  validPct: number | null;
  isMissing: boolean;
}

export interface FrequencyTable {
  /** Modalités par fréquence décroissante, puis les valeurs manquantes. */
  rows: FrequencyRow[];
  modalities: number;
  missing: number;
}

export function frequencyTable(dataset: Dataset, columnName: string): FrequencyTable {
  const colIndex = dataset.columns.findIndex((c) => c.name === columnName);
  const counts = new Map<string, number>();
  let missing = 0;
  for (const row of dataset.rows) {
    const v = row[colIndex] ?? null;
    if (v === null || isMissing(v)) {
      missing++;
    } else {
      const label = categoricalLabel(v);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }

  const total = dataset.rows.length;
  const valid = total - missing;
  const entries: [string, number, boolean][] = [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([label, count]) => [label, count, false]);
  if (missing > 0) entries.push([MISSING_LABEL, missing, true]);

  let running = 0;
  const rows = entries.map(([label, count, isMissingRow]) => {
    running += count;
    return {
      label,
      count,
      pct: (count / total) * 100,
      cumulativePct: (running / total) * 100,
      validPct: isMissingRow ? null : (count / valid) * 100,
      isMissing: isMissingRow,
    };
  });
  return { rows, modalities: counts.size, missing };
}

/** Barres du graphique : les modalités les plus fréquentes, puis les valeurs manquantes. */
export function chartShares({ rows }: FrequencyTable): Share[] {
  return [
    ...rows.filter((r) => !r.isMissing).slice(0, MAX_BARS),
    ...rows.filter((r) => r.isMissing),
  ].map(({ label, count, isMissing }) => ({ label, count, muted: isMissing }));
}
