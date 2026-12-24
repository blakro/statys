import { describe, expect, it } from "vitest";
import { Dataset } from "../dataset";
import {
  buildCrosstab,
  completePairs,
  groupNumericByCategory,
  numericValues,
} from "../bivariate-prep";
import { makeDataset } from "./make-dataset";

describe("numericValues", () => {
  it("convertit les nombres français et garde l'alignement des lignes", () => {
    const ds = makeDataset(["a", "b"], [
      ["1,5", "2,5"],
      ["", "3"],
      ["2,0", "abc"],
    ]);
    expect(numericValues(ds, "a")).toEqual([1.5, null, 2]);
    expect(numericValues(ds, "b")).toEqual([2.5, 3, null]);
  });

  it("applique à chaque colonne sa propre règle de lecture", () => {
    const ds = makeDataset(
      [
        { name: "montant", numberFormat: "auto," },
        { name: "taux", numberFormat: "auto." },
      ],
      [["950.000", "7.125"]]
    );
    expect(numericValues(ds, "montant")).toEqual([950000]);
    expect(numericValues(ds, "taux")).toEqual([7.125]);
  });
});

describe("completePairs", () => {
  it("ne garde que les lignes complètes, sans confondre 0 et valeur manquante", () => {
    expect(completePairs([1, null, 0, 4], [5, 6, 0, null])).toEqual({ x: [1, 0], y: [5, 0] });
  });
});

describe("groupNumericByCategory", () => {
  it("regroupe par modalité et exclut les lignes incomplètes", () => {
    const ds = makeDataset(["grp", "val"], [
      ["A", "1"],
      ["A", "2"],
      ["B", "3"],
      ["", "4"],
      ["B", ""],
    ]);
    const { groups, excluded } = groupNumericByCategory(ds, "grp", "val");
    expect({ ...groups }).toEqual({ A: [1, 2], B: [3] });
    expect(excluded).toBe(2);
  });

  it("accepte une modalité qui porte le nom d'une propriété JavaScript", () => {
    const ds = makeDataset(["grp", "val"], [
      ["constructor", "1"],
      ["__proto__", "2"],
      ["constructor", "3"],
    ]);
    const { groups } = groupNumericByCategory(ds, "grp", "val");
    expect(Object.entries(groups)).toEqual([
      ["__proto__", [2]],
      ["constructor", [1, 3]],
    ]);
    // Les deux partent bien vers le moteur.
    expect(JSON.stringify(groups)).toBe('{"__proto__":[2],"constructor":[1,3]}');
  });

  it("range les groupes par libellé, quel que soit l'ordre du fichier", () => {
    const ds = makeDataset(["grp", "val"], [
      ["T10", "1"],
      ["Écart", "2"],
      ["T2", "3"],
      ["Zinder", "4"],
      ["Dosso", "5"],
    ]);
    const { groups } = groupNumericByCategory(ds, "grp", "val");
    expect(Object.keys(groups)).toEqual(["Dosso", "Écart", "T2", "T10", "Zinder"]);
  });
});

describe("buildCrosstab", () => {
  it("compte les croisements et trie par effectifs marginaux décroissants", () => {
    const ds = makeDataset(["x", "y"], [
      ["A", "Oui"],
      ["A", "Oui"],
      ["A", "Non"],
      ["B", "Non"],
      ["", "Oui"],
    ]);
    const ct = buildCrosstab(ds, "x", "y");
    expect(ct.rowLabels).toEqual(["A", "B"]);
    // "Oui" (2) < "Non" (2) à égalité — l'ordre est stable ; vérifie les effectifs.
    expect(ct.total).toBe(4);
    expect(ct.excluded).toBe(1);
    const iOui = ct.colLabels.indexOf("Oui");
    const iNon = ct.colLabels.indexOf("Non");
    expect(ct.observed[0][iOui]).toBe(2); // A × Oui
    expect(ct.observed[0][iNon]).toBe(1); // A × Non
    expect(ct.observed[1][iNon]).toBe(1); // B × Non
    expect(ct.observed[1][iOui]).toBe(0);
  });

  it("signale un croisement à trop de modalités", () => {
    const rows = Array.from({ length: 40 }, (_, i) => [`m${i}`, "x"] as Dataset["rows"][number]);
    const ct = buildCrosstab(makeDataset(["x", "y"], rows), "x", "y");
    expect(ct.tooManyModalities).toBe(true);
  });
});
