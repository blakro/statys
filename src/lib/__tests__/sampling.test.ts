import { describe, expect, it } from "vitest";
import { MAX_ROWS } from "../parse";
import { fitColumns, fitGroups, MAX_BODY_CHARS, stratifiedIndices } from "../sampling";

/** Limite de Vercel sur le corps d'une requête. */
const VERCEL_LIMIT = 4.5 * 1024 * 1024;

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

describe("stratifiedIndices", () => {
  it("couvre tout le fichier, sans doublon et dans l'ordre", () => {
    const indices = stratifiedIndices(100_000, 1000);
    expect(indices).toHaveLength(1000);
    expect(indices.every((v, i) => i === 0 || v > indices[i - 1])).toBe(true);
    expect(indices[0]).toBeLessThan(100);
    expect(indices[999]).toBeGreaterThanOrEqual(99_900);
  });

  it("ne se cale pas sur un cycle des lignes", () => {
    // Agences A, B, C, D à tour de rôle : un pas constant de 4 n'en verrait qu'une.
    const seen = [0, 0, 0, 0];
    for (const i of stratifiedIndices(40_000, 10_000)) seen[i % 4]++;
    for (const n of seen) expect(n).toBeGreaterThan(2200);
  });

  it("redonne toujours le même tirage", () => {
    expect(stratifiedIndices(5000, 100)).toEqual(stratifiedIndices(5000, 100));
  });
});

describe("fitColumns", () => {
  it("n'échantillonne pas ce qui tient dans une requête", () => {
    const columns = [
      [1, 2, null],
      [4, 5, 6],
    ];
    expect(fitColumns(columns)).toEqual({ columns, sample: null });
  });

  it("réduit un gros fichier sous la limite, sans biais et sans désaligner les lignes", () => {
    const n = 300_000;
    // Dérive au fil du fichier : ne garder que le début fausserait la moyenne de moitié.
    const x = Array.from({ length: n }, (_, i) => i + 0.123456789);
    const y = x.map((v) => 2 * v);
    const { columns, sample } = fitColumns([x, y]);
    expect(JSON.stringify(columns).length).toBeLessThan(MAX_BODY_CHARS + 100);
    expect(sample).toEqual({ used: columns[0].length, total: n });
    expect(sample!.used).toBeGreaterThan(50_000);
    expect(mean(columns[0] as number[]) / mean(x)).toBeCloseTo(1, 2);
    expect(columns[1].every((v, i) => v === 2 * (columns[0][i] as number))).toBe(true);
  });
});

describe("fitGroups", () => {
  it("garde assez de valeurs dans une modalité rare", () => {
    const groups = {
      courante: Array.from({ length: 400_000 }, (_, i) => i + 0.987654321),
      rare: Array.from({ length: 40 }, (_, i) => i),
    };
    const { groups: fitted, sample } = fitGroups(groups, 1_000_000);
    expect(fitted.rare).toEqual(groups.rare);
    expect(JSON.stringify(fitted).length).toBeLessThan(1_000_000);
    expect(sample).toEqual({ used: fitted.courante.length + 40, total: 400_040 });
  });
});

describe("envoi binaire", () => {
  it("fait tenir une colonne entière dans une requête, au nombre maximal de lignes", () => {
    expect(MAX_ROWS * Float64Array.BYTES_PER_ELEMENT).toBeLessThan(VERCEL_LIMIT);
  });
});
