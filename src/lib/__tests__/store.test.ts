import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import { ReportSection } from "../report";
import * as reportExport from "../report-export";
import { useSession } from "../store";

const section = (id: string, variables: string[] = []): ReportSection => ({
  id,
  kind: "univariate-numeric",
  variables,
  title: `Section ${id}`,
  subtitle: "",
  interpretation: "",
  figures: [],
  tables: [],
});

const session = () => useSession.getState();
const importText = (text: string) =>
  session().importFile(new File([text], "test.csv", { type: "text/csv" }));

beforeEach(() => session().reset());

describe("session d'analyse", () => {
  it("retire du rapport les sections dont la lecture des nombres a changé", async () => {
    await importText("agence;montant;encours\nA;950.000;120.500\nB;120.500;950.000");
    session().addReportEntry(section("montant", ["montant"]));
    session().addReportEntry(section("croisement", ["encours", "montant"]));
    session().addReportEntry(section("encours", ["encours"]));

    session().setColumnDecimal(1, ".");

    expect(session().dataset?.columns[1].numberFormat).toBe("auto.");
    expect(session().reportEntries.map((e) => e.id)).toEqual(["encours"]);
    expect(session().staleEntries.map((e) => e.id)).toEqual(["montant", "croisement"]);

    // L'analyse refaite revient au rapport et n'est plus annoncée comme retirée.
    session().addReportEntry(section("montant", ["montant"]));
    expect(session().staleEntries.map((e) => e.id)).toEqual(["croisement"]);
  });

  it("garde les types choisis à la main quand le fichier est relu", async () => {
    await importText("code;montant\n1;950.000\n0;120.500");
    session().setColumnType(0, "categorical");
    session().addReportEntry(section("montant", ["montant"]));

    await session().updateOptions({ decimalSeparator: "." });

    expect(session().dataset?.columns[0].type).toBe("categorical");
    expect(session().reportEntries).toEqual([]);
    expect(session().staleEntries).toHaveLength(1);
  });

  it("garde le jeu de données affiché quand la relecture échoue", async () => {
    await importText("a;b\n1;2");
    const before = session().dataset;
    useSession.setState({ fileBuffer: new ArrayBuffer(0) });

    await session().updateOptions({ delimiter: "," });

    expect(session().dataset).toBe(before);
    expect(session().importOptions.delimiter).toBe("auto");
    expect(session().importError).toContain("vide");
  });
});

describe("colonnes du portefeuille", () => {
  const portfolio = (id: string): ReportSection => ({ ...section(id), kind: "portfolio" });

  it("retire du rapport toutes les sections du portefeuille quand une colonne change", async () => {
    await importText("agence;encours;solde;retard\nA;100;90;0\nB;200;180;45");
    session().addReportEntry(portfolio("portfolio"));
    session().addReportEntry(portfolio("portfolio:agence"));
    session().addReportEntry(section("encours", ["encours"]));

    session().setPortfolioColumns({ outstanding: "solde" });

    expect(session().portfolioColumns).toEqual({ outstanding: "solde" });
    expect(session().reportEntries.map((e) => e.id)).toEqual(["encours"]);
    expect(session().staleEntries).toHaveLength(2);
  });

  it("place le rapport type en tête et garde les autres analyses à la suite", async () => {
    const lines = Array.from({ length: 8 }, (_, i) => `${i % 2 ? "Dosso" : "Zinder"};${100 + i};${i * 10}`);
    await importText(["agence;encours;jours_retard", ...lines].join("\n"));
    session().addReportEntry(section("moyenne", ["encours"]));
    session().prepareStandardReport();

    const ids = () => session().reportEntries.map((e) => e.id);
    expect(ids()).toEqual(["synthesis", "portfolio", "portfolio:agence", "moyenne"]);
    expect(session().reportForm.reportTitle).toBe("Suivi du portefeuille de prêts");

    // Rien ne passe devant la synthèse, qui ne bouge pas non plus.
    session().moveReportEntry("portfolio", -1);
    session().moveReportEntry("synthesis", 1);
    expect(ids()[0]).toBe("synthesis");

    // Refaire le rapport type remet une section décochée ou retirée, sans doublon.
    session().includeReportEntry(false, "portfolio");
    session().removeReportEntry("portfolio:agence");
    session().updateReportForm({ reportTitle: "Mon titre" });
    session().prepareStandardReport();
    expect(ids()).toEqual(["synthesis", "portfolio", "portfolio:agence", "moyenne"]);
    expect(session().reportEntries.every((e) => e.included)).toBe(true);
    expect(session().reportForm.reportTitle).toBe("Mon titre");

    // Changer de colonne périme aussi la synthèse.
    session().setPortfolioColumns({ granted: null });
    expect(ids()).toEqual(["moyenne"]);
  });

  it("ne prépare rien sans encours ni retard", async () => {
    await importText("agence;montant\nA;100\nB;200");
    session().prepareStandardReport();
    expect(session().reportEntries).toEqual([]);
  });

  it("oublie les colonnes choisies quand un autre fichier est importé", async () => {
    await importText("agence;encours\nA;100\nB;200");
    session().setPortfolioColumns({ daysLate: "encours" });
    session().setPortfolioDimension("agence");

    await importText("caisse;encours\nA;100\nB;200");

    expect(session().portfolioColumns).toEqual({});
    expect(session().portfolioDimension).toBeNull();
  });
});

describe("sections du rapport", () => {
  const state = () => session().reportEntries.map((e) => `${e.included ? "+" : "-"}${e.id}`);

  it("inclut chaque nouvelle analyse, et laisse décochée une section écartée puis revue", () => {
    for (const id of ["a", "b"]) session().addReportEntry(section(id));
    session().includeReportEntry(false, "a");
    session().addReportEntry({ ...section("a"), title: "Section a, mise à jour" });
    session().addReportEntry(section("c"));
    expect(state()).toEqual(["-a", "+b", "+c"]);
    expect(session().reportEntries[0].title).toBe("Section a, mise à jour");
  });

  it("coche ou décoche tout, et change l'ordre sans sortir de la liste", () => {
    for (const id of ["a", "b", "c"]) session().addReportEntry(section(id));
    session().includeReportEntry(false);
    expect(state()).toEqual(["-a", "-b", "-c"]);
    session().moveReportEntry("c", -1);
    session().moveReportEntry("a", -1);
    session().moveReportEntry("b", 1);
    expect(state()).toEqual(["-a", "-c", "-b"]);
  });
});

describe("export du rapport", () => {
  const exporter = { userLabel: "analyste", orgName: "" };
  let finish: (pdf: Blob) => void;
  let fail: (error: Error) => void;

  beforeEach(() => {
    vi.spyOn(reportExport, "downloadFile").mockImplementation(() => {});
    vi.spyOn(reportExport, "buildReport").mockImplementation((_, onPhase) => {
      onPhase({ step: "assembling" });
      return new Promise((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("n'envoie que les sections cochées et suit l'avancement", async () => {
    await importText("a;b\n1;2");
    for (const id of ["a", "b"]) session().addReportEntry(section(id));
    session().includeReportEntry(false, "a");

    const done = session().generateReport(exporter);
    expect(session().reportPhase).toEqual({ step: "assembling" });
    const [{ entries }] = vi.mocked(reportExport.buildReport).mock.calls[0];
    expect(entries.map((e) => e.id)).toEqual(["b"]);

    finish(new Blob(["%PDF"]));
    await done;
    expect(session().reportPhase).toMatchObject({ step: "done", size: 4 });
    expect(reportExport.downloadFile).toHaveBeenCalledOnce();
  });

  it("montre le motif d'un échec", async () => {
    await importText("a;b\n1;2");
    session().addReportEntry(section("a"));
    const done = session().generateReport(exporter);
    fail(new ApiError("Trop volumineux.", false));
    await done;
    expect(session().reportPhase).toEqual({ step: "error", message: "Trop volumineux." });
  });

  it("repart à neuf pour un autre fichier, en gardant l'identité de l'établissement", async () => {
    await importText("a;b\n1;2");
    session().addReportEntry(section("a"));
    session().updateReportForm({ bankName: "Banque", reportTitle: "T1", execNote: "Note" });
    const done = session().generateReport(exporter);

    await importText("a;b\n3;4");
    finish(new Blob(["%PDF"]));
    await done;

    // Le PDF demandé est bien téléchargé, mais l'écran du nouveau fichier n'en parle pas.
    expect(reportExport.downloadFile).toHaveBeenCalledOnce();
    expect(session()).toMatchObject({ reportEntries: [], reportPhase: { step: "idle" } });
    expect(session().reportForm).toMatchObject({ bankName: "Banque", reportTitle: "", execNote: "" });
  });
});
