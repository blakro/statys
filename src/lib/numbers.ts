/** Calculs sur de grandes séries côté navigateur (jusqu'à 500 000 valeurs). */

/** Minimum et maximum. `Math.min(...values)` dépasse la pile au-delà de ~100 000 valeurs. */
export function extent(values: ArrayLike<number>): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    if (values[i] < min) min = values[i];
    if (values[i] > max) max = values[i];
  }
  return [min, max];
}

/** Quantile par interpolation linéaire, même définition que numpy : graphique et tableau concordent. */
export function quantile(sorted: ArrayLike<number>, q: number): number {
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position);
  const high = Math.min(low + 1, sorted.length - 1);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

export interface BoxStats {
  q1: number;
  median: number;
  q3: number;
  mean: number;
  /** Dernières valeurs observées à moins de 1,5 écart interquartile de la boîte. */
  lowerFence: number;
  upperFence: number;
  /** Valeurs au-delà des moustaches, triées. */
  outliers: number[];
}

/** Boîte à moustaches d'une série non vide. */
export function boxStats(values: ArrayLike<number>): BoxStats {
  const sorted = Float64Array.from(values).sort();
  const [q1, median, q3] = [0.25, 0.5, 0.75].map((q) => quantile(sorted, q));
  const reach = 1.5 * (q3 - q1);
  const isInside = (v: number) => v >= q1 - reach && v <= q3 + reach;
  const first = sorted.findIndex(isInside);
  const last = sorted.findLastIndex(isInside);
  return {
    q1,
    median,
    q3,
    mean: sorted.reduce((sum, v) => sum + v, 0) / sorted.length,
    lowerFence: sorted[first],
    upperFence: sorted[last],
    outliers: [...sorted.subarray(0, first), ...sorted.subarray(last + 1)],
  };
}
