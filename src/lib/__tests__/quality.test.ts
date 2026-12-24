import { describe, expect, it } from "vitest";
import { computeQuality, countUnreadable } from "../quality";
import { makeDataset } from "./make-dataset";

describe("computeQuality", () => {
  it("compte les valeurs manquantes par colonne", () => {
    const ds = makeDataset(["c1", "c2"], [
      ["a", ""],
      ["b", "NA"],
      ["c", "x"],
    ]);
    const report = computeQuality(ds);
    expect(report.columns[0].missing).toBe(0);
    expect(report.columns[1].missing).toBe(2);
    expect(report.totalMissing).toBe(2);
  });

  it("détecte les lignes dupliquées", () => {
    const ds = makeDataset(["c1", "c2"], [
      ["a", "1"],
      ["a", "1"],
      ["a", "2"],
      ["a", "1"],
    ]);
    expect(computeQuality(ds).duplicateRows).toBe(2);
  });

  it("ne confond pas des lignes dont la concaténation est identique", () => {
    const ds = makeDataset(["c1", "c2"], [
      ["ab", "c"],
      ["a", "bc"],
    ]);
    expect(computeQuality(ds).duplicateRows).toBe(0);
  });

  it("calcule la cardinalité par colonne", () => {
    const ds = makeDataset(["c1", "c2"], [
      ["x", "1"],
      ["y", "1"],
      ["x", "2"],
    ]);
    const report = computeQuality(ds);
    expect(report.columns[0].distinct).toBe(2);
    expect(report.columns[1].distinct).toBe(2);
  });
});

describe("countUnreadable", () => {
  const rows = [["12,5"], ["en cours"], [""], ["N/A"], ["7"]];

  it("compte les cellules remplies que le type de la colonne ne permet pas de lire", () => {
    const ds = makeDataset([{ name: "montant", type: "numeric" }], rows);
    expect(countUnreadable(ds, 0)).toBe(1);
  });

  it("suit le type choisi par l'utilisateur", () => {
    const ds = makeDataset([{ name: "montant", type: "numeric" }], rows);
    countUnreadable(ds, 0);
    const forced = { ...ds, columns: [{ ...ds.columns[0], type: "categorical" as const }] };
    expect(countUnreadable(forced, 0)).toBe(0);
  });
});
