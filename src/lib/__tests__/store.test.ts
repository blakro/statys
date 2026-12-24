import { beforeEach, describe, expect, it } from "vitest";
import { ReportEntry } from "../report";
import { useSession } from "../store";

const section = (id: string, variables: string[]): ReportEntry => ({
  id,
  kind: "univariate-numeric",
  variables,
  title: `Section ${id}`,
  subtitle: "",
  interpretation: "",
  figures: [],
  tables: [],
  createdAt: 0,
});

const session = () => useSession.getState();
const importText = (text: string) =>
  session().importFile(new File([text], "test.csv", { type: "text/csv" }));

describe("session d'analyse", () => {
  beforeEach(() => session().reset());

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
