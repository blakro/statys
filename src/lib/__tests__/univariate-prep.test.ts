import { describe, expect, it } from "vitest";
import { barFigure, crossFigure } from "../figures";
import { chartShares, frequencyTable } from "../univariate-prep";
import { makeDataset } from "./make-dataset";

describe("frequencyTable", () => {
  it("classe les modalités et met les manquantes à la fin", () => {
    const dataset = makeDataset(["statut"], [["b"], ["a"], ["b"], [null], ["b"]]);
    const table = frequencyTable(dataset, "statut");
    expect(table).toMatchObject({ modalities: 2, missing: 1 });
    expect(table.rows.map((r) => [r.label, r.count])).toEqual([
      ["b", 3],
      ["a", 1],
      ["(manquant)", 1],
    ]);
    expect(table.rows[0]).toMatchObject({ pct: 60, validPct: 75 });
    expect(table.rows[2]).toMatchObject({ validPct: null, isMissing: true });
    expect(table.rows[2].cumulativePct).toBeCloseTo(100);
  });
});

describe("chartShares", () => {
  const rows = Array.from({ length: 40 }, (_, i) => Array.from({ length: 41 - i }, () => [`m${i}`]));
  const dataset = makeDataset(["code"], [...rows.flat(), [null]]);
  const shares = chartShares(frequencyTable(dataset, "code"));

  it("s'en tient aux modalités les plus fréquentes, et montre toujours les manquantes", () => {
    expect(shares).toHaveLength(31);
    expect(shares[0]).toEqual({ label: "m0", count: 41, muted: false });
    expect(shares[29]).toMatchObject({ label: "m29" });
    expect(shares[30]).toEqual({ label: "(manquant)", count: 1, muted: true });
  });

  it("garde toutes les barres lisibles : hauteur proportionnelle, axe de libellés", () => {
    const figure = barFigure("Répartition", shares);
    expect(figure.height).toBeGreaterThan(31 * 20);
    expect(figure.layout.yaxis).toMatchObject({ type: "category" });
  });
});

describe("crossFigure", () => {
  const colLabels = Array.from({ length: 10 }, (_, j) => `c${j}`);
  const table = { rowLabels: ["r0", "r1"], colLabels, observed: [colLabels.map((_, j) => j), colLabels.map(() => 1)] };

  it("n'emploie jamais deux fois la même couleur : le reste devient « Autres »", () => {
    const { data } = crossFigure("x", "y", table, "stack");
    const colors = data.map((t) => (t.marker as { color: string }).color);
    expect(new Set(colors).size).toBe(data.length);
    expect(data.at(-1)).toMatchObject({ name: "Autres (4 modalités)", y: [6 + 7 + 8 + 9, 4] });
  });

  it("coupe les longs libellés en deux lignes sans toucher aux modalités", () => {
    const long = { rowLabels: ["Niamey Grand Marché", "T1"], colLabels: ["a"], observed: [[1], [2]] };
    const { data, layout } = crossFigure("x", "y", long, "stack");
    expect(data[0].x).toEqual(long.rowLabels);
    expect(layout.xaxis).toMatchObject({ ticktext: ["Niamey Grand<br>Marché", "T1"] });
  });

  it("calcule les parts par modalité en abscisse", () => {
    const { data } = crossFigure("x", "y", table, "share");
    for (const i of [0, 1]) {
      expect(data.reduce((sum, t) => sum + (t.y as number[])[i], 0)).toBeCloseTo(100);
    }
  });
});
