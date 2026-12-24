/**
 * Détection automatique du type des colonnes et conversion des valeurs,
 * avec prise en charge des formats français (virgule décimale, séparateurs
 * de milliers en espace ou en point, dates jj/mm/aaaa).
 */

import { ColumnType, NumberFormat, RawCell, isMissing } from "./dataset";

/** Taille maximale de l'échantillon utilisé pour inférer le type d'une colonne. */
export const SAMPLE_SIZE = 2000;
/** Part minimale de valeurs conformes pour retenir un type (numérique ou date). */
const TYPE_THRESHOLD = 0.95;
/** Part de valeurs « 00123 » à partir de laquelle une colonne est un code, pas une quantité. */
const CODE_THRESHOLD = 0.05;
/** Au-delà de ce nombre de modalités distinctes, une colonne texte n'est plus "catégorielle". */
const MAX_CATEGORICAL_CARDINALITY = 50;
/** Ratio distinct/valeurs au-delà duquel on considère la colonne comme texte libre. */
const MAX_CATEGORICAL_RATIO = 0.6;

// Espace fine insécable ( ) et insécable ( ) : fréquents dans les exports français.
const SPACE_CHARS = /[\s\u00a0\u202f]/g;
// « 12,5 % », « 950 000 FCFA », « 1 250,00 € » : l'unité ne change pas la valeur.
const UNIT_SUFFIX = /(%|FCFA|CFA|XOF|EUR|€|USD|\$)$/i;
const SAME_CURRENCY: Record<string, string> = { "€": "EUR", $: "USD", FCFA: "XOF", CFA: "XOF" };

// Nombre "français" : 1 234,56 — virgule décimale, milliers en espace ou point.
const FR_NUMBER = /^[+-]?\d{1,3}(\.\d{3})*(,\d+)?$|^[+-]?\d+(,\d+)?$/;
// Nombre "anglo-saxon" : 1,234.56 — point décimal, milliers en virgule.
const EN_NUMBER = /^[+-]?\d{1,3}(,\d{3})*(\.\d+)?$|^[+-]?\d+(\.\d+)?$/;
// Notation scientifique (le séparateur décimal peut être , ou .).
const SCI_NUMBER = /^[+-]?\d+([.,]\d+)?[eE][+-]?\d+$/;
// Un seul séparateur suivi d'exactement trois chiffres : décimale ou milliers ?
const AMBIGUOUS_NUMBER = /^[+-]?[1-9]\d{0,2}[.,]\d{3}$/;
// Identifiant plutôt que quantité : zéro initial, ou plus de chiffres qu'un nombre n'en retient.
const CODE_LIKE = /^(?:0\d+|\d{16,})$/;

const ISO_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const FR_DATE =
  /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

/** Normalise une chaîne numérique potentielle : espaces (milliers), unité, signe moins typographique. */
function normalizeNumericString(s: string): string {
  return s.replace(SPACE_CHARS, "").replace(UNIT_SUFFIX, "").replace(/^\u2212/, "-");
}

/** Devise écrite après un montant, sous un nom unique (« 950 000 FCFA » → XOF). */
function currencyOf(raw: string): string | null {
  const unit = UNIT_SUFFIX.exec(raw.replace(SPACE_CHARS, ""))?.[1].toUpperCase();
  if (!unit || unit === "%") return null;
  return SAME_CURRENCY[unit] ?? unit;
}

/**
 * Séparateur décimal que l'écriture d'un nombre prouve à elle seule, ou null
 * si elle ne prouve rien (pas de séparateur, écriture ambiguë, non numérique).
 */
function provenDecimal(s: string): "," | "." | null {
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma < 0 && lastDot < 0) return null;
  if (AMBIGUOUS_NUMBER.test(s)) return null;
  // Les deux séparateurs : le dernier est le décimal.
  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? "," : ".";
    return (decimal === "," ? FR_NUMBER : EN_NUMBER).test(s) ? decimal : null;
  }
  // Un séparateur répété ne peut être que celui des milliers (1.250.000).
  if (lastDot >= 0) return EN_NUMBER.test(s) ? "." : FR_NUMBER.test(s) ? "," : null;
  return FR_NUMBER.test(s) ? "," : EN_NUMBER.test(s) ? "." : null;
}

/**
 * Convertit une chaîne en nombre selon la règle de lecture de sa colonne.
 * Sans règle (« auto »), une écriture ambiguë est lue à la française : le point
 * sépare les milliers, la virgule les décimales.
 */
export function parseNumber(raw: string, format: NumberFormat | "auto" = "auto"): number | null {
  const s = normalizeNumericString(raw);
  if (s === "") return null;

  if (SCI_NUMBER.test(s)) return Number(s.replace(",", "."));

  const decimal =
    format === "," || format === "." ? format : (provenDecimal(s) ?? (format === "auto." ? "." : ","));

  if (decimal === ",") {
    if (!FR_NUMBER.test(s)) return null;
    return Number(s.replace(/\./g, "").replace(",", "."));
  }
  if (!EN_NUMBER.test(s)) return null;
  return Number(s.replace(/,/g, ""));
}

/** Ce que les écritures d'un ensemble de cellules disent du séparateur décimal. */
export interface DecimalEvidence {
  /** Cellules qui prouvent une virgule décimale (« 7,5 », « 1.250.000 »). */
  comma: number;
  /** Cellules qui prouvent un point décimal (« 7.5 », « 1,250,000 »). */
  dot: number;
  /** Première cellule qui se lit de deux façons (« 950.000 »). */
  ambiguousExample: string | null;
}

export function collectDecimalEvidence(sample: RawCell[]): DecimalEvidence {
  const evidence: DecimalEvidence = { comma: 0, dot: 0, ambiguousExample: null };
  for (const v of sample) {
    if (typeof v !== "string" || isMissing(v)) continue;
    const s = normalizeNumericString(v);
    const decimal = provenDecimal(s);
    if (decimal === ",") evidence.comma++;
    else if (decimal === ".") evidence.dot++;
    else if (evidence.ambiguousExample === null && AMBIGUOUS_NUMBER.test(s)) {
      evidence.ambiguousExample = v.trim();
    }
  }
  return evidence;
}

/** Séparateur décimal majoritairement prouvé, ou `fallback` s'il n'y a ni preuve ni majorité. */
export function majorityDecimal(
  evidence: Pick<DecimalEvidence, "comma" | "dot">,
  fallback: "," | "."
): "," | "." {
  if (evidence.comma === evidence.dot) return fallback;
  return evidence.comma > evidence.dot ? "," : ".";
}

/**
 * Date locale, ou null si elle n'existe pas (31/02) — le constructeur Date la
 * « corrigerait » en silence. Toujours en heure locale : lue en UTC, une date
 * sans heure change de jour dès que le fuseau s'écarte de Greenwich.
 */
export function localDate(
  year: number,
  month: number,
  day: number,
  hours = 0,
  minutes = 0,
  seconds = 0
): Date | null {
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  const d = new Date(year, month - 1, day, hours, minutes, seconds);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

/** Années sur deux chiffres : même convention qu'Excel (00-29 → 2000, 30-99 → 1900). */
function fullYear(raw: string): number {
  const year = Number(raw);
  if (raw.length === 4) return year;
  return year < 30 ? 2000 + year : 1900 + year;
}

/** Convertit une chaîne en Date (ISO ou jj/mm/aaaa). Retourne null si non reconnue. */
export function parseDate(raw: string): Date | null {
  const s = raw.trim();
  const iso = ISO_DATE.exec(s);
  if (iso) {
    const [, y, m, d, hh, mm, ss] = iso;
    return localDate(+y, +m, +d, +(hh ?? 0), +(mm ?? 0), +(ss ?? 0));
  }
  const fr = FR_DATE.exec(s);
  if (fr) {
    const [, d, m, y, hh, mm, ss] = fr;
    return localDate(fullYear(y), +m, +d, +(hh ?? 0), +(mm ?? 0), +(ss ?? 0));
  }
  return null;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Jour local au format aaaa-mm-jj (toISOString donnerait le jour UTC). */
export function formatIsoDay(d: Date): string {
  return `${String(d.getFullYear()).padStart(4, "0")}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Libellé d'une valeur traitée comme modalité. */
export function categoricalLabel(value: Exclude<RawCell, null>): string {
  if (value instanceof Date) return formatIsoDay(value);
  if (typeof value === "boolean") return value ? "Vrai" : "Faux";
  return String(value).trim();
}

/**
 * Échantillon de valeurs non manquantes d'une colonne, réparti sur tout le
 * fichier : les premières lignes d'un export trié n'en sont pas représentatives.
 */
export function sampleColumn(rows: RawCell[][], colIndex: number, size = SAMPLE_SIZE): RawCell[] {
  const sample: RawCell[] = [];
  const stride = Math.max(1, Math.floor(rows.length / size));
  for (let offset = 0; offset < stride; offset++) {
    for (let r = offset; r < rows.length; r += stride) {
      const v = rows[r][colIndex] ?? null;
      if (isMissing(v)) continue;
      sample.push(v);
      if (sample.length >= size) return sample;
    }
  }
  return sample;
}

/**
 * Infère le type d'une colonne à partir d'un échantillon de valeurs non manquantes.
 */
export function detectColumnType(
  values: RawCell[],
  format: NumberFormat | "auto" = "auto"
): ColumnType {
  const sample: RawCell[] = [];
  for (const v of values) {
    if (!isMissing(v)) {
      sample.push(v);
      if (sample.length >= SAMPLE_SIZE) break;
    }
  }
  if (sample.length === 0) return "text";

  let numeric = 0;
  let dates = 0;
  let codes = 0;
  const currencies = new Set<string>();
  const distinct = new Set<string>();

  for (const v of sample) {
    if (typeof v === "number") numeric++;
    else if (v instanceof Date) dates++;
    else if (typeof v === "string") {
      if (parseNumber(v, format) !== null) {
        numeric++;
        const currency = currencyOf(v);
        if (currency) currencies.add(currency);
      } else if (parseDate(v) !== null) dates++;
      if (CODE_LIKE.test(v.replace(SPACE_CHARS, ""))) codes++;
    }
    distinct.add(String(v).trim());
  }

  // Codes agence, numéros de compte ou de téléphone : en faire la moyenne n'a pas de sens,
  // et les lire comme des nombres perd leurs zéros initiaux.
  const isCode = codes / sample.length >= CODE_THRESHOLD;
  // Des euros et des francs CFA ne s'additionnent pas.
  const mixesCurrencies = currencies.size > 1;
  if (!isCode && !mixesCurrencies && numeric / sample.length >= TYPE_THRESHOLD) return "numeric";
  if (dates / sample.length >= TYPE_THRESHOLD) return "date";

  const ratio = distinct.size / sample.length;
  if (distinct.size <= MAX_CATEGORICAL_CARDINALITY || ratio <= MAX_CATEGORICAL_RATIO) {
    return "categorical";
  }
  return "text";
}

/**
 * Convertit une cellule brute selon le type effectif de sa colonne.
 * - numeric → number | null
 * - date → Date | null
 * - categorical / text → string | null (les nombres sont restitués tels quels en libellé)
 */
export function convertCell(
  value: RawCell,
  type: ColumnType,
  format: NumberFormat | "auto" = "auto"
): number | string | Date | null {
  if (value === null || isMissing(value)) return null;
  switch (type) {
    case "numeric": {
      if (typeof value === "number") return value;
      if (typeof value === "boolean") return value ? 1 : 0;
      if (value instanceof Date) return null;
      return parseNumber(value, format);
    }
    case "date": {
      if (value instanceof Date) return value;
      if (typeof value === "string") return parseDate(value);
      return null;
    }
    default:
      return categoricalLabel(value);
  }
}

/** Valeurs quantitatives d'une colonne entière ; null = manquante ou illisible. */
export function numericColumn(
  rows: RawCell[][],
  colIndex: number,
  format: NumberFormat
): (number | null)[] {
  return rows.map((row) => {
    const v = convertCell(row[colIndex] ?? null, "numeric", format);
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  });
}
