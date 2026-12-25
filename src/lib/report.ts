"use client";

/**
 * Journal des analyses de la session, alimenté au fil de l'eau par les
 * onglets d'analyse : chaque analyse effectuée devient une section
 * exportable du rapport PDF (graphique + tableau + interprétation).
 *
 * Les figures sont les mêmes spécifications Plotly que celles affichées à
 * l'écran, converties en PNG au moment de la génération.
 */

import { formatCount } from "./format";
import type { Figure } from "./plotly";

export type ReportKind =
  | "synthesis"
  | "portfolio"
  | "univariate-numeric"
  | "univariate-categorical"
  | "time-series"
  | "bivariate-nn"
  | "bivariate-cn"
  | "bivariate-cc"
  | "correlation-matrix";

export const REPORT_KIND_LABELS: Record<ReportKind, string> = {
  synthesis: "Une page, en ouverture",
  portfolio: "Portefeuille de prêts",
  "univariate-numeric": "Univariée — quantitative",
  "univariate-categorical": "Univariée — qualitative",
  "time-series": "Évolution dans le temps",
  "bivariate-nn": "Bivariée — corrélation",
  "bivariate-cn": "Bivariée — comparaison de groupes",
  "bivariate-cc": "Bivariée — tableau croisé",
  "correlation-matrix": "Matrice de corrélation",
};

/** Tableau affiché à l'écran et repris dans le rapport : libellé, puis valeurs déjà mises en forme. */
export interface ReportTableSpec {
  title: string;
  columns: string[];
  rows: string[][];
  /** Nombre réel de lignes, quand `rows` n'en contient que les premières. */
  totalRows?: number;
}

/** Au-delà, un tableau ne tiendrait plus sur la page. Trois années de mois y tiennent. */
const MAX_PDF_ROWS = 36;
const MAX_PDF_COLUMNS = 13;

/** Raccourcit un tableau pour le PDF ; son titre dit ce qui n'y figure pas. */
export function printableTable(table: ReportTableSpec): Omit<ReportTableSpec, "totalRows"> {
  const { title, columns, rows, totalRows = rows.length } = table;
  const cuts = [
    totalRows > MAX_PDF_ROWS
      ? `${MAX_PDF_ROWS} premières lignes sur ${formatCount(totalRows)}`
      : null,
    columns.length > MAX_PDF_COLUMNS
      ? `${MAX_PDF_COLUMNS - 1} premières colonnes sur ${columns.length - 1}`
      : null,
  ].filter(Boolean);
  return {
    title: cuts.length > 0 ? `${title} — ${cuts.join(", ")}` : title,
    columns: columns.slice(0, MAX_PDF_COLUMNS),
    rows: rows.slice(0, MAX_PDF_ROWS).map((row) => row.slice(0, MAX_PDF_COLUMNS)),
  };
}

/** Contenu propre à la page de synthèse, qui ouvre le rapport. */
export interface Synthesis {
  /** Chiffres clés ; `met` dit si la norme est respectée, null quand il n'y en a pas. */
  indicators: { label: string; value: string; note: string; met: boolean | null }[];
  points: string[];
  /** Réserves sur les données, à lire avant de citer un chiffre. */
  notes: string[];
}

export interface ReportEntry {
  /** Identifiant stable (type + variables) : re-visiter une analyse la remplace. */
  id: string;
  kind: ReportKind;
  /** Variables analysées : la section est retirée si la lecture de l'une d'elles change. */
  variables: string[];
  title: string;
  subtitle: string;
  interpretation: string;
  figures: Figure[];
  tables: ReportTableSpec[];
  /** Pour la section « synthesis » seulement. */
  synthesis?: Synthesis;
  /** Faux quand l'utilisateur a décoché la section. */
  included: boolean;
}

/** Section telle que la décrit un écran d'analyse. */
export type ReportSection = Omit<ReportEntry, "included">;
