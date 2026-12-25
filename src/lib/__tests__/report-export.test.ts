import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../api";
import { DEFAULT_IMPORT_OPTIONS } from "../dataset";
import * as plotly from "../plotly";
import {
  buildReport,
  DEFAULT_REPORT_FORM,
  describeNumberReading,
  ExportPhase,
  ReportSource,
} from "../report-export";
import { makeDataset } from "./make-dataset";

const numeric = (name: string, numberFormat: "auto," | "auto." | "," | ".") => ({
  name,
  numberFormat,
  type: "numeric" as const,
});

describe("describeNumberReading", () => {
  const read = (...columns: Parameters<typeof makeDataset>[0]) =>
    describeNumberReading(makeDataset(columns, []));

  it("dit comment les nombres ont été lus, et les colonnes qui font exception", () => {
    expect(read(numeric("a", "auto,"), numeric("b", ","))).toBe("virgule décimale");
    expect(read(numeric("a", "auto,"), numeric("b", "auto,"), numeric("taux", "auto."))).toBe(
      "virgule décimale, sauf « taux » (point décimal)"
    );
    expect(read(numeric("a", "."), numeric("b", "."), numeric("c", "auto,"))).toBe(
      "point décimal, sauf « c » (virgule décimale)"
    );
  });

  it("ne dit rien sans variable quantitative, et compte les exceptions trop nombreuses", () => {
    expect(read("agence")).toBeNull();
    const many = [..."abcdefg"].map((name) => numeric(name, "auto,"));
    const others = [..."uvwxyz"].map((name) => numeric(name, "auto."));
    expect(read(...many, ...others)).toBe("virgule décimale, sauf 6 colonnes (point décimal)");
  });
});

describe("buildReport", () => {
  const figure = { title: "Histogramme", data: [], layout: {} };
  const entry = {
    id: "a",
    kind: "univariate-numeric" as const,
    variables: [],
    title: "A",
    subtitle: "",
    interpretation: "",
    figures: [figure, figure],
    tables: [],
    included: true,
  };
  const source: ReportSource = {
    dataset: makeDataset([numeric("montant", "auto,")], [["1"], ["2"]]),
    importOptions: DEFAULT_IMPORT_OPTIONS,
    entries: [entry],
    form: { ...DEFAULT_REPORT_FORM, bankName: "  Banque  " },
    exporter: { userLabel: "analyste", orgName: "Organisation" },
  };
  const pdf = new Blob(["%PDF"]);

  /** Images de `size` octets à la netteté 1, quatre fois plus lourdes à la netteté 2. */
  function imagesOf(size: number) {
    vi.spyOn(plotly, "figureToPng").mockImplementation((_, scale) =>
      Promise.resolve("x".repeat(size * scale ** 2))
    );
  }
  beforeEach(() => void vi.spyOn(api, "fetchReportPdf").mockResolvedValue(pdf));
  afterEach(() => vi.restoreAllMocks());

  it("envoie des images nettes et dit où en est la génération", async () => {
    imagesOf(10);
    const phases: ExportPhase[] = [];
    await expect(buildReport(source, (p) => phases.push(p))).resolves.toBe(pdf);
    expect(phases).toEqual([
      { step: "charts", done: 0, total: 2 },
      { step: "charts", done: 1, total: 2 },
      { step: "charts", done: 2, total: 2 },
      { step: "assembling" },
    ]);
    const payload = JSON.parse(await vi.mocked(api.fetchReportPdf).mock.calls[0][0].text());
    expect(payload.branding).toMatchObject({ bank_name: "Banque", currency: "XOF" });
    expect(payload.context.import_options).toBe("délimiteur « ; » — utf-8 — virgule décimale");
    expect(payload.sections[0].images[0].data_uri).toHaveLength(40);
  });

  it("transmet la synthèse et la date d'arrêté", async () => {
    imagesOf(10);
    const synthesis = {
      indicators: [{ label: "PAR 30", value: "6,7 %", note: "norme : < 5 %", met: false }],
      points: ["Un point"],
      notes: [],
    };
    const entries = [{ ...entry, kind: "synthesis" as const, synthesis }, entry];
    const form = { ...source.form, asOf: "2026-11-30" };
    await buildReport({ ...source, entries, form }, () => {});
    await buildReport(source, () => {});
    const [first, second] = await Promise.all(
      vi.mocked(api.fetchReportPdf).mock.calls.map(async ([body]) => JSON.parse(await body.text()))
    );
    expect(first.sections[0]).toMatchObject({ kind: "synthesis", ...synthesis });
    expect(first.sections[1]).not.toHaveProperty("points");
    expect(first.context.as_of).toBe("2026-11-30");
    expect(second.context.as_of).toBeNull();
  });

  it("signale en annexe une décimale imposée par l'analyste", async () => {
    imagesOf(10);
    const importOptions = { ...DEFAULT_IMPORT_OPTIONS, decimalSeparator: "," as const };
    await buildReport({ ...source, importOptions }, () => {});
    const payload = JSON.parse(await vi.mocked(api.fetchReportPdf).mock.calls[0][0].text());
    expect(payload.context.import_options).toContain("virgule décimale (choix de l'analyste)");
  });

  it("allège les images d'un rapport trop lourd pour une seule requête", async () => {
    imagesOf(1_000_000);
    await buildReport(source, () => {});
    expect(plotly.figureToPng).toHaveBeenLastCalledWith(figure, 1);
    expect(vi.mocked(api.fetchReportPdf).mock.calls[0][0].size).toBeLessThan(4_400_000);
  });

  it("refuse un rapport trop long avant d'en dessiner les graphiques", async () => {
    imagesOf(10);
    const entries = Array.from({ length: 41 }, () => entry);
    await expect(buildReport({ ...source, entries }, () => {})).rejects.toThrow(
      "Un rapport accepte 40 sections au plus"
    );
    expect(plotly.figureToPng).not.toHaveBeenCalled();
  });

  it("explique quoi faire quand même des images légères ne passent pas", async () => {
    imagesOf(3_000_000);
    await expect(buildReport(source, () => {})).rejects.toThrow(
      "Ce rapport pèse 6,0 Mo, au-delà des 4,4 Mo acceptés. Décochez des sections"
    );
    expect(api.fetchReportPdf).not.toHaveBeenCalled();
  });
});
