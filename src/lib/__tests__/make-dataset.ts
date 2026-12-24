import { ColumnMeta, Dataset } from "../dataset";

type ColumnSpec = string | (Pick<ColumnMeta, "name"> & Partial<ColumnMeta>);

/** Jeu de données minimal : colonnes texte lues à la française, sauf précision contraire. */
export function makeDataset(columns: ColumnSpec[], rows: Dataset["rows"]): Dataset {
  return {
    id: 1,
    fileName: "test.csv",
    sourceFormat: "csv",
    columns: columns.map((spec) => ({
      detectedType: "text",
      type: "text",
      numberFormat: "auto,",
      ...(typeof spec === "string" ? { name: spec } : spec),
    })),
    rows,
    warnings: [],
    resolvedOptions: {
      delimiter: ";",
      encoding: "utf-8",
      decimalSeparator: ",",
      sheetName: null,
      sheetNames: [],
    },
  };
}
