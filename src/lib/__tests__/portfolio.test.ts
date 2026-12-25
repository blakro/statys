import { describe, expect, it } from "vitest";
import type { Dataset } from "../dataset";
import {
  buildPortfolio,
  defaultDimension,
  dimensions,
  formatPar,
  meetsNorm,
  PortfolioColumns,
  resolveColumns,
  standardDimensions,
} from "../portfolio";
import { makeDataset } from "./make-dataset";

const numeric = (name: string) => ({ name, type: "numeric" as const });
const category = (name: string) => ({ name, type: "categorical" as const });
const used = { outstanding: "encours", daysLate: "retard", granted: null };

/** Prêts de même encours, un par retard donné. */
const loansLate = (...days: Dataset["rows"][number]) =>
  makeDataset(
    [numeric("encours"), numeric("retard")],
    days.map((d) => ["100", d])
  );

describe("resolveColumns", () => {
  const guess = (...names: string[]) => resolveColumns(makeDataset(names.map(numeric), []), {});

  it.each([
    [["encours_fcfa", "jours_retard", "montant_octroye"], ["encours_fcfa", "jours_retard", "montant_octroye"]],
    [["Capital restant dû", "Nb jours de retard", "Montant décaissé"], ["Capital restant dû", "Nb jours de retard", "Montant décaissé"]],
    [["Montant accordé", "CRD", "Retard (j)"], ["CRD", "Retard (j)", "Montant accordé"]],
    [["SOLDE DU PRÊT", "Jrs impayés", "Capital initial"], ["SOLDE DU PRÊT", "Jrs impayés", "Capital initial"]],
  ])("reconnaît %j", (names, [outstanding, daysLate, granted]) => {
    expect(guess(...names)).toEqual({ outstanding, daysLate, granted });
  });

  it("ne prend ni l'épargne pour un prêt, ni un montant en retard pour des jours", () => {
    expect(guess("encours_epargne", "montant_retard_fcfa", "capital_en_retard", "encours_impaye")).toEqual({
      outstanding: null,
      daysLate: null,
      granted: null,
    });
  });

  it("suit le choix de l'utilisateur tant que la colonne reste numérique", () => {
    const columns = [numeric("encours"), numeric("solde"), numeric("jours_retard"), numeric("montant_accorde")];
    const chosen: Partial<PortfolioColumns> = { outstanding: "solde", granted: null };
    expect(resolveColumns(makeDataset(columns, []), chosen)).toEqual({
      outstanding: "solde",
      daysLate: "jours_retard",
      granted: null,
    });
    columns[1] = { name: "solde", type: "text" as never };
    expect(resolveColumns(makeDataset(columns, []), chosen).outstanding).toBe("encours");
  });

  it("n'attribue pas deux rôles à une même colonne", () => {
    const dataset = makeDataset([numeric("encours"), numeric("jours_retard")], []);
    expect(resolveColumns(dataset, { granted: "encours" }).outstanding).toBeNull();
  });
});

describe("buildPortfolio", () => {
  it("range chaque retard dans sa tranche : 30 et 90 jours comptent, 180 pas encore", () => {
    const { total } = buildPortfolio(
      loansLate("-3", "0", "1", "29", "30", "89", "90", "180", "181", "400"),
      used,
      null
    );
    expect(total.bands.map((b) => b.loans)).toEqual([2, 2, 2, 2, 2]);
    expect(total.par).toEqual([60, 40, 20]);
  });

  it("pèse les prêts par leur encours, pas par leur nombre", () => {
    const dataset = makeDataset(
      [numeric("encours"), numeric("retard"), numeric("accorde")],
      [
        ["900 000", "0", "1 000 000"],
        ["100 000", "45", "200 000"],
      ]
    );
    const { total } = buildPortfolio(dataset, { ...used, granted: "accorde" }, null);
    expect(total.outstanding).toBe(1_000_000);
    expect(total.par).toEqual([10, 0, 0]);
    expect(total.averageGranted).toBe(600_000);
    expect(buildPortfolio(loansLate("29", "30", "181"), used, null).riskyLoans).toEqual([100, 100]);
  });

  it("garde dans l'encours, hors du PAR, un prêt au retard inconnu", () => {
    const { total } = buildPortfolio(loansLate("45", null, "?", "0"), used, null);
    expect(total.unknown).toEqual({ loans: 2, outstanding: 200 });
    expect(total.par[0]).toBe(25);
  });

  it("écarte les lignes sans encours positif et compte les retards invraisemblables", () => {
    const dataset = makeDataset(
      [numeric("encours"), numeric("retard")],
      [["100", "0"], ["0", "0"], ["-50", "60"], [null, "60"], ["100", "250000"]]
    );
    const { total, skipped, implausibleDelays } = buildPortfolio(dataset, used, null);
    expect(total.loans).toBe(2);
    expect(skipped).toEqual({ settled: 1, negative: 1, missing: 1 });
    expect(implausibleDelays).toBe(1);
  });

  it("ignore la ligne de total qui clôt un export, sans confondre avec un gros prêt", () => {
    const loans = Array.from({ length: 12 }, (_, i) => [String(1000 + i), i < 3 ? "60" : "0"]);
    const columns = [numeric("encours"), numeric("retard")];
    const without = buildPortfolio(makeDataset(columns, loans), used, null);
    const sum = String(without.total.outstanding);
    const withTotal = buildPortfolio(makeDataset(columns, [...loans, [sum, null]]), used, null);
    expect(withTotal.hasTotalRow).toBe(true);
    expect(withTotal.total).toEqual(without.total);

    const bigLoan = buildPortfolio(makeDataset(columns, [...loans, ["9000", "0"]]), used, null);
    expect(bigLoan.hasTotalRow).toBe(false);
    expect(bigLoan.total.loans).toBe(13);
  });

  it("ne divise pas par zéro sans prêt actif", () => {
    const { total } = buildPortfolio(makeDataset([numeric("encours"), numeric("retard")], []), used, null);
    expect(total).toMatchObject({ loans: 0, outstanding: 0, par: [0, 0, 0], averageGranted: null });
  });

  it("classe les groupes du plus risqué au moins risqué, sans perdre de prêt", () => {
    const dataset = makeDataset(
      [category("agence"), numeric("encours"), numeric("retard")],
      [["Dosso", "100", "0"], ["Agadez", "100", "60"], ["Zinder", "300", "0"], ["Zinder", "100", "60"], [null, "100", "0"]]
    );
    const { total, groups } = buildPortfolio(dataset, used, "agence");
    expect(groups.map((g) => [g.label, g.par[0]])).toEqual([
      ["Agadez", 100],
      ["Zinder", 25],
      ["Dosso", 0],
      ["(manquant)", 0],
    ]);
    expect(groups.reduce((sum, g) => sum + g.outstanding, 0)).toBe(total.outstanding);
  });

  it("garde l'ordre des cycles de prêt", () => {
    const dataset = makeDataset(
      [numeric("cycle"), numeric("encours"), numeric("retard")],
      [["10", "100", "90"], ["2", "100", "0"], ["1", "100", "60"]]
    );
    expect(buildPortfolio(dataset, used, "cycle").groups.map((g) => g.label)).toEqual(["1", "2", "10"]);
  });
});

describe("dimensions", () => {
  it("propose les colonnes à peu de valeurs, l'agence d'abord", () => {
    const rows = Array.from({ length: 60 }, (_, i) => [
      `P${i}`, i % 2 ? "F" : "M", `Caisse ${i % 3}`, `${i % 4}`, "01/01/2026", "XOF", "100", "0",
    ]);
    const dataset = makeDataset(
      [
        { name: "id", type: "text" }, category("sexe"), category("Caisse"), numeric("cycle"),
        { name: "date", type: "date" }, category("devise"), numeric("encours"), numeric("retard"),
      ],
      rows
    );
    const found = dimensions(dataset, used);
    expect(found.map((c) => c.name)).toEqual(["sexe", "Caisse", "cycle"]);
    expect(defaultDimension(found)).toBe("Caisse");
    expect(defaultDimension(found.slice(0, 1))).toBe("sexe");
    expect(defaultDimension([])).toBeNull();
  });
});

describe("standardDimensions", () => {
  const rows = Array.from({ length: 12 }, (_, i) => [...Array(5).fill(`v${i % 3}`), "100", "0"]);
  const found = (...names: string[]) =>
    standardDimensions(
      makeDataset([...names.map(category), numeric("encours"), numeric("retard")], rows),
      used
    );

  it("reconnaît les répartitions habituelles, dans l'ordre du rapport", () => {
    expect(found("Genre", "Type de crédit", "Chargé de prêt", "Village", "Point de service")).toEqual([
      { name: "Point de service", label: "agence" },
      { name: "Chargé de prêt", label: "agent de crédit" },
      { name: "Type de crédit", label: "type de prêt" },
      { name: "Genre", label: "sexe" },
    ]);
  });

  it("n'emploie un nom usuel qu'une fois, et se rabat sur la première répartition possible", () => {
    expect(found("agence", "code agence", "a", "b", "c")).toEqual([{ name: "agence", label: "agence" }]);
    expect(found("village", "a", "b", "c", "d")).toEqual([{ name: "village", label: "village" }]);
  });
});

describe("normes", () => {
  it("exige un PAR strictement inférieur à la norme", () => {
    expect([4.99, 5, 5.01].map((p) => meetsNorm(p, 0))).toEqual([true, false, false]);
  });

  it("n'affiche pas comme égal à la norme un PAR qui ne l'est pas", () => {
    const text = (par: number) => formatPar(par, 0).replace(/\s/g, " ");
    expect([6.73, 5, 4.98, 4.9996, 5.0004].map(text)).toEqual([
      "6,7 %", "5 %", "4,98 %", "4,99 %", "5,01 %",
    ]);
  });
});
