/**
 * Modèle de données central de Statys.
 *
 * Le jeu de données importé vit exclusivement en mémoire côté navigateur
 * (aucun stockage serveur) : fermer l'onglet = ré-importer le fichier.
 */

/** Types de variables gérés par la plateforme. */
export type ColumnType = "numeric" | "categorical" | "date" | "text";

export const COLUMN_TYPE_LABELS: Record<ColumnType, string> = {
  numeric: "Numérique",
  categorical: "Catégorielle",
  date: "Date",
  text: "Texte",
};

/** Valeur brute d'une cellule telle que produite par le parseur (CSV = string, Excel = types natifs). */
export type RawCell = string | number | boolean | Date | null;

/**
 * Règle de lecture des nombres d'une colonne.
 *  - "," ou "." : séparateur décimal imposé par l'utilisateur, lecture stricte ;
 *  - "auto," ou "auto." : chaque cellule est lue d'après son écriture ; le
 *    signe indique le séparateur décimal retenu pour les cellules qui se
 *    lisent de deux façons (« 950.000 » vaut 950 000 ou 950).
 */
export type NumberFormat = "," | "." | "auto," | "auto.";

export interface ColumnMeta {
  name: string;
  /** Type inféré automatiquement à l'import. */
  detectedType: ColumnType;
  /** Type effectif : l'utilisateur peut forcer un type différent (ex. code 0/1 → catégorielle). */
  type: ColumnType;
  numberFormat: NumberFormat;
  /**
   * Exemple de cellule qui se lit de deux façons, quand rien dans la colonne ne
   * permet de trancher : la lecture retenue est alors signalée à l'utilisateur.
   */
  ambiguousExample?: string;
}

export type CsvDelimiter = "auto" | ";" | "," | "\t" | "|";
export type Encoding = "auto" | "utf-8" | "windows-1252";
export type DecimalSeparator = "auto" | "," | ".";

export interface ImportOptions {
  delimiter: CsvDelimiter;
  encoding: Encoding;
  decimalSeparator: DecimalSeparator;
  /** Feuille active pour les fichiers Excel. */
  sheetName?: string;
}

export const DEFAULT_IMPORT_OPTIONS: ImportOptions = {
  delimiter: "auto",
  encoding: "auto",
  decimalSeparator: "auto",
};

export type SourceFormat = "csv" | "excel";

export interface Dataset {
  /** Change à chaque lecture du fichier : identifie les résultats en cache. */
  id: number;
  fileName: string;
  sourceFormat: SourceFormat;
  columns: ColumnMeta[];
  /** Lignes brutes, indexées [ligne][colonne]. */
  rows: RawCell[][];
  /** Ce que la lecture a dû décider ou écarter, à montrer à l'utilisateur. */
  warnings: string[];
  /** Options effectivement utilisées lors du parsing (après auto-détection). */
  resolvedOptions: {
    delimiter: string | null;
    encoding: string | null;
    decimalSeparator: "," | ".";
    sheetName: string | null;
    sheetNames: string[];
  };
}

/** Identifie un calcul : lecture du fichier, variables et règle de lecture de chacune. */
export function analysisKey(dataset: Dataset, ...names: string[]): string {
  return JSON.stringify([
    dataset.id,
    ...names.map((name) => [name, dataset.columns.find((c) => c.name === name)?.numberFormat]),
  ]);
}

/** Jetons considérés comme valeur manquante (insensible à la casse). */
const MISSING_TOKENS = new Set([
  ...["", "na", "n/a", "null", "nan", "-", "nd", "n.d."],
  // Erreurs de calcul Excel, en anglais et en français, exportées telles quelles en CSV.
  ...["#n/a", "#n/d", "#div/0!", "#ref!", "#value!", "#valeur!", "#name?", "#nom?"],
  ...["#num!", "#nombre!", "#null!", "#nul!"],
]);

export function isMissing(value: RawCell): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return MISSING_TOKENS.has(value.trim().toLowerCase());
  if (typeof value === "number") return Number.isNaN(value);
  return false;
}
