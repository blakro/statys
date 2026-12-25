import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_IMPORT_OPTIONS } from "../dataset";
import { parseFile } from "../parse";
import { resolveColumns } from "../portfolio";
import { standardReport } from "../portfolio-report";
import type { ReportSection } from "../report";
import { makeDataset } from "./make-dataset";

const numeric = (name: string) => ({ name, type: "numeric" as const });
const category = (name: string) => ({ name, type: "categorical" as const });
/** Espaces insécables ramenées à des espaces, pour des attentes lisibles. */
const plain = (text: string) => text.replace(/\s/g, " ");

const report = (dataset: Parameters<typeof standardReport>[0]) =>
  standardReport(dataset, resolveColumns(dataset, {}));
const synthesisOf = (sections: ReportSection[] | null) => {
  const { interpretation, synthesis, tables, figures } = sections![0];
  return {
    headline: plain(interpretation),
    points: synthesis!.points.map(plain),
    notes: synthesis!.notes.map(plain),
    indicators: synthesis!.indicators,
    tables,
    figure: figures[0],
  };
};

/** Prêts d'encours 100 : autant par agence que `delays` compte de retards. */
const portfolio = (byAgency: Record<string, (string | null)[]>) =>
  makeDataset(
    [category("agence"), numeric("encours"), numeric("jours_retard")],
    Object.entries(byAgency).flatMap(([agency, delays]) => delays.map((d) => [agency, "100", d]))
  );
const delays = (late: number, total: number, days = "45") =>
  Array.from({ length: total }, (_, i) => (i < late ? days : "0"));

describe("standardReport", () => {
  it("résume le jeu de démonstration avec des chiffres recalculés à part", async () => {
    const file = readFileSync(join(__dirname, "../../../public/demo/portefeuille-microcredit-demo.csv"));
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const sections = report(await parseFile("demo.csv", buffer, { ...DEFAULT_IMPORT_OPTIONS }));

    expect(sections!.map((s) => s.title)).toEqual([
      "Synthèse",
      "Qualité du portefeuille de prêts",
      ...["agence", "agent de crédit", "produit", "type de prêt", "sexe", "cycle"].map(
        (label) => `Portefeuille à risque par ${label}`
      ),
    ]);
    const { headline, points, notes, indicators, tables } = synthesisOf(sections);
    expect(headline).toBe(
      "La norme de la BCEAO est dépassée pour le PAR 30 (6,7 %, au lieu de moins de 5 %). " +
        "Elle est respectée pour le PAR 90 et le PAR 180."
    );
    expect(indicators.map((i) => [i.label, plain(i.value), i.met])).toEqual([
      ["Encours brut", "188 476 000", null],
      ["Prêt moyen", "521 213", null],
      ["PAR 30", "6,7 %", false],
      ["PAR 90", "2,6 %", true],
      ["PAR 180", "1 %", true],
    ]);
    expect(points).toEqual([
      "À encours total constant, revenir sous la norme demande de régulariser plus de 3 255 700 d'encours en retard de 30 jours ou plus.",
      "Sur 46 prêts en retard de 30 jours ou plus, les 10 plus gros portent 49,9 % de l'encours à risque.",
      "38 prêts ont moins de 30 jours de retard (6,5 % de l'encours). S'ils n'étaient pas régularisés, le PAR 30 passerait à 13,2 %.",
      "Les femmes détiennent 63,9 % des prêts actifs et 61,4 % de l'encours.",
    ]);
    expect(notes).toEqual([]);
    expect(tables[0].rows.map((row) => row.map(plain))).toEqual([
      ["Agence", "Agadez", "13,8 %", "17,5 %", "8,5 %"],
      ["Agent de crédit", "AC-08", "11,5 %", "13,3 %", "7,8 %"],
      ["Produit", "Embouche", "20,2 %", "30,4 %", "10,1 %"],
      ["Type de prêt", "Groupe solidaire", "9,9 %", "23,8 %", "16,1 %"],
      ["Sexe", "M", "13,3 %", "76,2 %", "38,6 %"],
      ["Cycle", "3", "10,8 %", "27,2 %", "17 %"],
    ]);
  });

  it("dit la marge restante quand les normes sont respectées", () => {
    const { headline, points } = synthesisOf(report(portfolio({ A: delays(1, 50), B: delays(1, 50) })));
    expect(headline).toBe(
      "Les trois normes de la BCEAO sont respectées : le PAR 30 est de 2 %, pour une norme de moins de 5 %."
    );
    expect(points).toEqual([
      "Le PAR 30 atteindrait 5 % si 300 d'encours de plus prenaient 30 jours de retard.",
      "Tout l'encours à risque tient à 2 prêts.",
    ]);
  });

  it("chiffre l'effort de chaque norme dépassée", () => {
    const { headline, points, indicators } = synthesisOf(
      report(portfolio({ A: delays(5, 50, "200"), B: delays(5, 50, "200") }))
    );
    expect(headline).toBe(
      "La norme de la BCEAO est dépassée pour le PAR 30 (10 %, au lieu de moins de 5 %), " +
        "le PAR 90 (10 %, au lieu de moins de 3 %) et le PAR 180 (10 %, au lieu de moins de 2 %)."
    );
    expect(points[0]).toBe(
      "À encours total constant, revenir sous la norme demande de régulariser plus de " +
        "500 d'encours en retard de 30 jours ou plus, 700 d'encours en retard de 90 jours ou plus " +
        "et 800 d'encours en retard de plus de 180 jours."
    );
    expect(indicators.slice(-3).map((i) => i.met)).toEqual([false, false, false]);
  });

  it("montre l'ancienneté des retards quand aucun groupe n'est comparable", () => {
    const few = synthesisOf(report(portfolio({ A: delays(2, 10), B: delays(0, 10) })));
    expect(few.tables).toEqual([]);
    expect(few.figure.title).toBe("Encours en retard, en % de l'encours total");

    const healthy = synthesisOf(report(portfolio({ A: delays(0, 40), B: delays(0, 40) })));
    expect(healthy.headline).toContain("Aucun prêt n'a 30 jours de retard ou plus");
    expect(healthy.tables).toEqual([]);
  });

  it("limite le graphique aux huit groupes les plus risqués", () => {
    const agencies = Object.fromEntries([..."ABCDEFGHIJ"].map((name, i) => [name, delays(i, 30)]));
    const { figure } = synthesisOf(report(portfolio(agencies)));
    expect(figure.title).toContain("les 8 plus élevés sur 10");
    expect((figure.data[0] as { y: string[] }).y).toEqual([..."JIHGFEDC"]);
  });

  it("met en garde quand des retards sont inconnus", () => {
    const { notes } = synthesisOf(report(portfolio({ A: [...delays(1, 30), null], B: delays(1, 30) })));
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("1 prêt n'a pas de retard renseigné (1,6 % de l'encours)");
  });

  it("ne produit rien sans prêt actif ou sans colonne de retard", () => {
    expect(report(makeDataset([numeric("encours"), numeric("jours_retard")], [["0", "0"]]))).toBeNull();
    expect(report(makeDataset([numeric("encours")], [["100"]]))).toBeNull();
  });
});
