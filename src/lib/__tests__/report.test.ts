import { describe, expect, it } from "vitest";
import { printableTable } from "../report";

const row = (i: number, columns: number) => Array.from({ length: columns }, (_, j) => `${i}-${j}`);

describe("printableTable", () => {
  it("laisse intact un tableau qui tient sur la page", () => {
    const table = { title: "T", columns: ["a", "b"], rows: [row(0, 2)] };
    expect(printableTable(table)).toEqual(table);
  });

  it("annonce les lignes et les colonnes laissées de côté", () => {
    const table = {
      title: "Effectifs",
      columns: row(0, 21),
      rows: Array.from({ length: 200 }, (_, i) => row(i, 21)),
      totalRows: 5000,
    };
    const printed = printableTable(table);
    expect(printed.title).toBe(
      "Effectifs — 30 premières lignes sur 5\u00a0000, 12 premières colonnes sur 20"
    );
    expect(printed.rows).toHaveLength(30);
    expect(printed.columns).toHaveLength(13);
    expect(printed.rows.every((r) => r.length === 13)).toBe(true);
  });
});
