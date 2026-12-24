import { describe, expect, it } from "vitest";
import { boxStats, extent, quantile } from "../numbers";

describe("extent", () => {
  it("supporte un fichier entier (Math.min(...) dépassait la pile vers 130 000 valeurs)", () => {
    const values = Array.from({ length: 500_000 }, (_, i) => (i * 7919) % 500_000);
    expect(extent(values)).toEqual([0, 499_999]);
  });
});

describe("quantile", () => {
  it("interpole comme numpy", () => {
    // np.percentile([1, 2, 3, 4], [25, 50, 75]) → 1.75, 2.5, 3.25
    expect([0.25, 0.5, 0.75].map((q) => quantile([1, 2, 3, 4], q))).toEqual([1.75, 2.5, 3.25]);
    expect(quantile([42], 0.9)).toBe(42);
  });
});

describe("boxStats", () => {
  it("arrête les moustaches à 1,5 écart interquartile et isole le reste", () => {
    const stats = boxStats([5, 1, 2, 3, 4, 100, -50]);
    expect(stats).toMatchObject({ q1: 1.5, median: 3, q3: 4.5, lowerFence: 1, upperFence: 5 });
    expect(stats.outliers).toEqual([-50, 100]);
    expect(stats.mean).toBeCloseTo(65 / 7);
  });

  it("accepte une série constante ou réduite à une valeur", () => {
    expect(boxStats([3, 3, 3])).toMatchObject({ lowerFence: 3, upperFence: 3, outliers: [] });
    expect(boxStats([3])).toMatchObject({ median: 3, outliers: [] });
  });
});
