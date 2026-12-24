/**
 * Lecture des fichiers importés (CSV, Excel) entièrement côté navigateur.
 *
 * Spécificités des exports français gérées :
 *  - délimiteur CSV point-virgule (auto-détecté, corrigeable manuellement) ;
 *  - encodage UTF-8 / Latin-1 (Windows-1252) détecté automatiquement ;
 *  - lignes de titre au-dessus de l'en-tête ;
 *  - écriture des nombres traitée à l'étape de typage (voir detect.ts).
 */

import Papa from "papaparse";
import type { CellObject, WorkSheet } from "xlsx";
import {
  ColumnMeta,
  Dataset,
  ImportOptions,
  NumberFormat,
  RawCell,
} from "./dataset";
import {
  categoricalLabel,
  collectDecimalEvidence,
  detectColumnType,
  localDate,
  majorityDecimal,
  parseDate,
  parseNumber,
  sampleColumn,
} from "./detect";

/** Nombre maximal de lignes chargées en mémoire pour l'aperçu et les analyses. */
export const MAX_ROWS = 500_000;

/** Lignes examinées pour repérer un titre au-dessus de l'en-tête. */
const HEADER_SCAN_ROWS = 50;

const numberFr = new Intl.NumberFormat("fr-FR");

export class ParseError extends Error {}

export function detectSourceFormat(fileName: string): "csv" | "excel" | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (["csv", "txt", "tsv"].includes(ext)) return "csv";
  if (["xlsx", "xls", "xlsm"].includes(ext)) return "excel";
  return null;
}

/**
 * Décode un buffer texte : essaie UTF-8 strict, bascule sur Windows-1252
 * (sur-ensemble usuel de Latin-1) si le contenu n'est pas de l'UTF-8 valide.
 * L'UTF-16 (« Texte Unicode » d'Excel) se reconnaît à sa marque d'ordre.
 */
export function decodeBuffer(
  buffer: ArrayBuffer,
  encoding: ImportOptions["encoding"]
): { text: string; encodingUsed: string } {
  if (encoding !== "auto") {
    return {
      text: new TextDecoder(encoding).decode(buffer),
      encodingUsed: encoding,
    };
  }
  const [b0, b1] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  const utf16 = b0 === 0xff && b1 === 0xfe ? "utf-16le" : b0 === 0xfe && b1 === 0xff ? "utf-16be" : null;
  if (utf16) return { text: new TextDecoder(utf16).decode(buffer), encodingUsed: utf16 };
  try {
    return {
      text: new TextDecoder("utf-8", { fatal: true }).decode(buffer),
      encodingUsed: "utf-8",
    };
  } catch {
    return {
      text: new TextDecoder("windows-1252").decode(buffer),
      encodingUsed: "windows-1252",
    };
  }
}

/** Contenu brut du fichier, avant toute interprétation de l'en-tête et des types. */
interface RawTable {
  cells: RawCell[][];
  delimiter: string | null;
  encoding: string | null;
  sheetName: string | null;
  sheetNames: string[];
}

function parseCsv(buffer: ArrayBuffer, options: ImportOptions): RawTable {
  const { text, encodingUsed } = decodeBuffer(buffer, options.encoding);
  const parse = (delimiter: string) =>
    Papa.parse<string[]>(text, {
      delimiter,
      delimitersToGuess: [";", ",", "\t", "|"],
      skipEmptyLines: "greedy",
    });

  let result = parse(options.delimiter === "auto" ? "" : options.delimiter);
  // Aucun délimiteur plausible : le fichier n'a qu'une colonne. Surtout pas de
  // repli sur la virgule, qui couperait « 1,5 » en deux.
  const singleColumn = result.errors.some((e) => e.type === "Delimiter");
  if (singleColumn) result = parse(";");

  return {
    cells: result.data,
    delimiter: singleColumn ? null : (result.meta.delimiter ?? null),
    encoding: encodingUsed,
    sheetName: null,
    sheetNames: [],
  };
}

/** Formats Excel de durée (« [h]:mm ») : ni une date ni une quantité dans une unité connue. */
const DURATION_FORMAT = /\[(?:h+|m+|s+)\]/i;

/**
 * Valeur d'une cellule Excel. Les dates y sont des nombres de jours : on les
 * convertit à partir de leur format d'affichage plutôt que de laisser SheetJS
 * produire des Date, décalées d'un jour dans les fuseaux à l'est de Greenwich.
 */
function readExcelCell(
  cell: CellObject | undefined,
  SSF: typeof import("xlsx").SSF,
  date1904: boolean
): RawCell {
  if (!cell || cell.t === "z" || cell.t === "e" || cell.v === undefined) return null;
  if (cell.t !== "n" || typeof cell.v !== "number") return cell.v;

  const format = typeof cell.z === "string" ? cell.z : "";
  // Code affiché avec ses zéros initiaux (format « 00000 »).
  if (/^0{2,}$/.test(format)) return String(cell.v).padStart(format.length, "0");
  if (!SSF.is_date(format)) return cell.v;
  // Heure seule ou durée : on garde le texte affiché.
  if (cell.v < 1 || DURATION_FORMAT.test(format)) return SSF.format(format, cell.v);

  const d = SSF.parse_date_code(cell.v, { date1904 });
  return d ? localDate(d.y, d.m, d.d, d.H, d.M, d.S) : null;
}

const isBlank = (v: RawCell | undefined) =>
  v === null || v === undefined || (typeof v === "string" && v.trim() === "");

async function parseExcel(buffer: ArrayBuffer, options: ImportOptions): Promise<RawTable> {
  // Chargée à la demande : SheetJS (~400 Ko) ne pèse pas sur le bundle initial.
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(buffer, {
    type: "array",
    cellDates: false,
    cellNF: true, // format d'affichage : distingue une date d'un nombre
    cellText: false,
    cellHTML: false,
  });
  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) throw new ParseError("Le classeur Excel ne contient aucune feuille.");

  const date1904 = Boolean(workbook.Workbook?.WBProps?.date1904);
  const readSheet = (sheet: WorkSheet): RawCell[][] => {
    if (!sheet["!ref"]) return [];
    const { s, e } = XLSX.utils.decode_range(sheet["!ref"]);
    const letters = Array.from({ length: e.c - s.c + 1 }, (_, i) => XLSX.utils.encode_col(s.c + i));
    const cells: RawCell[][] = [];
    for (let r = s.r; r <= e.r; r++) {
      const row = letters.map((col) =>
        readExcelCell(sheet[`${col}${r + 1}`] as CellObject | undefined, XLSX.SSF, date1904)
      );
      if (!row.every(isBlank)) cells.push(row);
    }
    return cells;
  };

  const chosen =
    options.sheetName && sheetNames.includes(options.sheetName) ? options.sheetName : null;
  // Sans choix de l'utilisateur, on saute les pages de garde et feuilles vides.
  for (const sheetName of chosen ? [chosen] : sheetNames) {
    const cells = readSheet(workbook.Sheets[sheetName]);
    if (cells.length > 1) return { cells, delimiter: null, encoding: null, sheetName, sheetNames };
  }
  throw new ParseError(
    chosen || sheetNames.length === 1
      ? `La feuille « ${chosen ?? sheetNames[0]} » ne contient aucune ligne de données.`
      : "Aucune feuille du classeur ne contient de tableau de données."
  );
}

/** Un en-tête ne contient que des libellés, ni nombre ni date. */
const looksLikeHeader = (row: RawCell[]) =>
  row.every(
    (v) => isBlank(v) || (typeof v === "string" && parseNumber(v) === null && parseDate(v) === null)
  );

/**
 * Nombre de lignes de titre au-dessus de l'en-tête (« Portefeuille au
 * 31/12/2024 »). Prudent : ne retient que des lignes presque vides en tête d'un
 * tableau d'au moins trois colonnes, suivies d'une ligne de libellés.
 */
function countTitleRows(cells: RawCell[][]): number {
  const filled = cells
    .slice(0, HEADER_SCAN_ROWS)
    .map((row) => row.reduce<number>((n, v) => n + (isBlank(v) ? 0 : 1), 0));
  const typical = filled.slice().sort((a, b) => a - b)[Math.floor(filled.length / 2)] ?? 0;
  const maxTitleCells = typical >= 5 ? 2 : typical >= 3 ? 1 : 0;
  const header = filled.findIndex((n) => n > maxTitleCells);
  // L'en-tête doit être suivi d'au moins une ligne de données.
  const found = header > 0 && header < filled.length - 1 && looksLikeHeader(cells[header]);
  return found ? header : 0;
}

/** Garantit des noms de colonnes non vides et uniques. */
function normalizeHeaders(headers: RawCell[]): string[] {
  const used = new Set<string>();
  // Les noms déjà présents dans le fichier sont prioritaires sur ceux qu'on invente.
  const original = headers.map((h) => (h === null ? "" : categoricalLabel(h)));
  return original.map((label, i) => {
    const base = label || `Colonne ${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name) || (name !== base && original.includes(name)); n++) {
      name = `${base} (${n})`;
    }
    used.add(name);
    return name;
  });
}

/** Sépare l'en-tête des lignes de données et aligne ces dernières sur les colonnes. */
function buildTable(cells: RawCell[][]): {
  headers: string[];
  rows: RawCell[][];
  warnings: string[];
} {
  const warnings: string[] = [];

  const titleRows = countTitleRows(cells);
  if (titleRows > 0) {
    const title = categoricalLabel(cells[0].find((v) => !isBlank(v)) ?? "");
    warnings.push(
      titleRows === 1
        ? `La première ligne (« ${title} ») a été prise pour un titre et ignorée.`
        : `Les ${titleRows} premières lignes (« ${title} »…) ont été prises pour un titre et ignorées.`
    );
  }

  const header = cells[titleRows];
  const available = cells.length - titleRows - 1;
  const rows = cells.slice(titleRows + 1, titleRows + 1 + MAX_ROWS);
  if (available > MAX_ROWS) {
    warnings.push(
      `Fichier tronqué : seules les ${numberFr.format(MAX_ROWS)} premières lignes sur ` +
        `${numberFr.format(available)} sont chargées et analysées.`
    );
  }

  // Une ligne plus longue que l'en-tête contient des valeurs : on ajoute des colonnes au lieu de les perdre.
  let width = header.length;
  let overflowing = 0;
  for (const row of rows) {
    let last = row.length;
    while (last > header.length && isBlank(row[last - 1])) last--;
    if (last > header.length) {
      overflowing++;
      width = Math.max(width, last);
    }
  }
  if (overflowing > 0) {
    const first = `Colonne ${header.length + 1}`;
    warnings.push(
      `${numberFr.format(overflowing)} ligne${overflowing > 1 ? "s comptent" : " compte"} plus de valeurs que ` +
        `l'en-tête : elles sont conservées à partir de « ${first} ». Vérifiez le délimiteur du fichier.`
    );
  }

  // Un délimiteur en fin de ligne crée une colonne sans nom ni valeur : on l'écarte.
  const kept: number[] = [];
  for (let c = 0; c < width; c++) {
    if (!isBlank(header[c]) || rows.some((row) => !isBlank(row[c]))) kept.push(c);
  }

  // Nommage avant sélection : « Colonne 7 » désigne bien la 7e colonne du fichier.
  const names = normalizeHeaders(Array.from({ length: width }, (_, c) => header[c] ?? null));
  const intact = kept.length === width;
  return {
    headers: kept.map((c) => names[c]),
    rows: rows.map((row) =>
      intact && row.length === width ? row : kept.map((c) => row[c] ?? null)
    ),
    warnings,
  };
}

/** Détermine le type et la règle de lecture des nombres de chaque colonne. */
function buildColumns(
  headers: string[],
  rows: RawCell[][],
  delimiter: string | null,
  forced: ImportOptions["decimalSeparator"]
): { columns: ColumnMeta[]; fileDecimal: "," | "." } {
  const samples = headers.map((_, i) => sampleColumn(rows, i));
  const evidence = samples.map(collectDecimalEvidence);
  // Une colonne sans preuve suit les autres ; à défaut, un fichier délimité par
  // des virgules est anglo-saxon et tout autre est réputé français.
  const fileDecimal =
    forced !== "auto"
      ? forced
      : majorityDecimal(
          {
            comma: evidence.reduce((n, e) => n + e.comma, 0),
            dot: evidence.reduce((n, e) => n + e.dot, 0),
          },
          delimiter === "," ? "." : ","
        );

  const columns = headers.map((name, i): ColumnMeta => {
    const { comma, dot, ambiguousExample } = evidence[i];
    const numberFormat: NumberFormat =
      forced !== "auto" ? forced : `auto${majorityDecimal(evidence[i], fileDecimal)}`;
    const detectedType = detectColumnType(samples[i], numberFormat);
    const proven = comma > 0 !== dot > 0;
    return {
      name,
      detectedType,
      type: detectedType,
      numberFormat,
      ...(forced === "auto" && ambiguousExample !== null && !proven ? { ambiguousExample } : {}),
    };
  });
  return { columns, fileDecimal };
}

let lastDatasetId = 0;

/**
 * Parse un fichier complet en Dataset. Le buffer d'origine est conservé par
 * l'appelant pour permettre un re-parsing avec d'autres options (délimiteur,
 * encodage, feuille) sans re-sélectionner le fichier.
 */
export async function parseFile(
  fileName: string,
  buffer: ArrayBuffer,
  options: ImportOptions
): Promise<Dataset> {
  const format = detectSourceFormat(fileName);
  if (!format) {
    throw new ParseError(
      "Format non pris en charge. Formats acceptés : CSV (.csv, .txt, .tsv) et Excel (.xlsx, .xls)."
    );
  }

  const raw = format === "csv" ? parseCsv(buffer, options) : await parseExcel(buffer, options);
  if (raw.cells.length === 0) throw new ParseError("Le fichier est vide.");

  const { headers, rows, warnings } = buildTable(raw.cells);
  if (rows.length === 0) {
    throw new ParseError("Le fichier ne contient que des noms de colonnes, aucune ligne de données.");
  }
  const { columns, fileDecimal } = buildColumns(
    headers,
    rows,
    raw.delimiter,
    options.decimalSeparator
  );

  return {
    id: ++lastDatasetId,
    fileName,
    sourceFormat: format,
    columns,
    rows,
    warnings,
    resolvedOptions: {
      delimiter: raw.delimiter,
      encoding: raw.encoding,
      decimalSeparator: fileDecimal,
      sheetName: raw.sheetName,
      sheetNames: raw.sheetNames,
    },
  };
}
