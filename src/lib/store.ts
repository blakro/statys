"use client";

/**
 * État global de la session d'analyse (Zustand).
 * Le fichier importé et le dataset restent en mémoire navigateur uniquement.
 */

import { create } from "zustand";
import { formatIsoDay } from "./detect";
import {
  ColumnMeta,
  ColumnType,
  Dataset,
  DEFAULT_IMPORT_OPTIONS,
  ImportOptions,
} from "./dataset";
import { parseFile, ParseError } from "./parse";
import { ApiError, clearApiCache } from "./api";
import { PortfolioColumns, resolveColumns } from "./portfolio";
import { standardReport } from "./portfolio-report";
import { ReportEntry, ReportSection } from "./report";
import {
  buildReport,
  DEFAULT_REPORT_FORM,
  downloadFile,
  ExportPhase,
  ReportForm,
  ReportSource,
} from "./report-export";

interface SessionState {
  dataset: Dataset | null;
  /** Buffer du fichier d'origine, conservé pour re-parser avec d'autres options. */
  fileBuffer: ArrayBuffer | null;
  importOptions: ImportOptions;
  importError: string | null;
  isParsing: boolean;

  /** Colonnes désignées à la main pour le suivi du portefeuille ; les autres se déduisent de leur nom. */
  portfolioColumns: Partial<PortfolioColumns>;
  /** Répartition choisie pour le portefeuille (agence, produit…). */
  portfolioDimension: string | null;

  /** Journal des analyses de la session (sections candidates du rapport PDF). */
  reportEntries: ReportEntry[];
  /** Sections retirées parce que la lecture des données a changé depuis leur calcul. */
  staleEntries: Pick<ReportEntry, "id" | "title">[];
  reportForm: ReportForm;
  /** Avancement du dernier export : il se poursuit quand on change d'onglet. */
  reportPhase: ExportPhase;

  importFile: (file: File) => Promise<void>;
  updateOptions: (options: Partial<ImportOptions>) => Promise<void>;
  setColumnType: (columnIndex: number, type: ColumnType) => void;
  /** Tranche la lecture des nombres ambigus d'une colonne (« 950.000 »). */
  setColumnDecimal: (columnIndex: number, decimal: "," | ".") => void;
  setPortfolioColumns: (changes: Partial<PortfolioColumns>) => void;
  setPortfolioDimension: (name: string) => void;
  addReportEntry: (section: ReportSection) => void;
  /** Place les sections du rapport type en tête, dans leur ordre ; les autres analyses suivent. */
  prepareStandardReport: () => void;
  removeReportEntry: (id: string) => void;
  /** Coche ou décoche une section, ou toutes si `id` est omis. */
  includeReportEntry: (included: boolean, id?: string) => void;
  /** Avance (−1) ou recule (+1) une section d'une place dans le rapport. */
  moveReportEntry: (id: string, offset: -1 | 1) => void;
  updateReportForm: (changes: Partial<ReportForm>) => void;
  generateReport: (exporter: ReportSource["exporter"]) => Promise<void>;
  reset: () => void;
}

/** Libère le dernier PDF, gardé en mémoire pour pouvoir le télécharger à nouveau. */
function releaseReport({ reportPhase }: Pick<SessionState, "reportPhase">) {
  if (reportPhase.step === "done") URL.revokeObjectURL(reportPhase.url);
}

const STANDARD_REPORT_TITLE = "Suivi du portefeuille de prêts";

/** Le portefeuille d'un nouveau fichier se lit d'après ses propres colonnes. */
const FRESH_PORTFOLIO = { portfolioColumns: {}, portfolioDimension: null };

/**
 * Rapport d'un nouveau fichier : l'identité de l'établissement reste valable, pas
 * le titre, la note ni la date d'arrêté, qui parlaient du fichier précédent.
 */
function freshReport(state: Pick<SessionState, "reportForm" | "reportPhase">) {
  releaseReport(state);
  return {
    reportEntries: [],
    staleEntries: [],
    reportForm: { ...state.reportForm, reportTitle: "", execNote: "", asOf: "" },
    reportPhase: { step: "idle" } as const,
  };
}

/** Retire du journal les sections calculées sur des valeurs qui ne sont plus celles de l'écran. */
function dropEntries(
  state: Pick<SessionState, "reportEntries" | "staleEntries">,
  isStale: (entry: ReportEntry) => boolean
): Pick<SessionState, "reportEntries" | "staleEntries"> {
  const dropped = state.reportEntries.filter(isStale);
  return {
    reportEntries: state.reportEntries.filter((e) => !isStale(e)),
    staleEntries: [...state.staleEntries, ...dropped.map(({ id, title }) => ({ id, title }))],
  };
}

/** Reporte les types choisis à la main sur les colonnes relues sous le même nom. */
function keepForcedTypes(previous: ColumnMeta[], next: ColumnMeta[]): ColumnMeta[] {
  const forced = new Map(
    previous.filter((c) => c.type !== c.detectedType).map((c) => [c.name, c.type])
  );
  return next.map((c) => ({ ...c, type: forced.get(c.name) ?? c.type }));
}

export const useSession = create<SessionState>((set, get) => ({
  dataset: null,
  fileBuffer: null,
  importOptions: DEFAULT_IMPORT_OPTIONS,
  importError: null,
  isParsing: false,
  ...FRESH_PORTFOLIO,
  reportEntries: [],
  staleEntries: [],
  reportForm: DEFAULT_REPORT_FORM,
  reportPhase: { step: "idle" },

  importFile: async (file: File) => {
    set({ isParsing: true, importError: null });
    clearApiCache();
    try {
      const buffer = await file.arrayBuffer();
      const options = { ...DEFAULT_IMPORT_OPTIONS };
      const dataset = await parseFile(file.name, buffer, options);
      set({
        dataset,
        fileBuffer: buffer,
        importOptions: options,
        isParsing: false,
        ...FRESH_PORTFOLIO,
        ...freshReport(get()),
      });
    } catch (e) {
      set({
        isParsing: false,
        dataset: null,
        fileBuffer: null,
        importError:
          e instanceof ParseError ? e.message : "Erreur inattendue lors de la lecture du fichier.",
      });
    }
  },

  updateOptions: async (partial: Partial<ImportOptions>) => {
    const { dataset, fileBuffer, importOptions } = get();
    if (!dataset || !fileBuffer) return;
    const options = { ...importOptions, ...partial };
    set({ isParsing: true, importError: null });
    clearApiCache();
    try {
      const reparsed = await parseFile(dataset.fileName, fileBuffer, options);
      const sameSheet = reparsed.resolvedOptions.sheetName === dataset.resolvedOptions.sheetName;
      const columns = sameSheet
        ? keepForcedTypes(get().dataset?.columns ?? [], reparsed.columns)
        : reparsed.columns;
      set({
        dataset: { ...reparsed, columns },
        importOptions: options,
        isParsing: false,
        ...dropEntries(get(), () => true),
      });
    } catch (e) {
      // Le jeu de données affiché reste celui de la lecture précédente : ses options aussi.
      set({
        isParsing: false,
        importError:
          e instanceof ParseError ? e.message : "Erreur inattendue lors de la relecture du fichier.",
      });
    }
  },

  setColumnType: (columnIndex: number, type: ColumnType) => {
    const { dataset } = get();
    if (!dataset) return;
    const columns = dataset.columns.map((col, i) =>
      i === columnIndex ? { ...col, type } : col
    );
    set({ dataset: { ...dataset, columns } });
  },

  setColumnDecimal: (columnIndex: number, decimal: "," | ".") => {
    const { dataset } = get();
    if (!dataset) return;
    const columns = dataset.columns.map((col, i): ColumnMeta =>
      i === columnIndex ? { ...col, numberFormat: `auto${decimal}` } : col
    );
    const { name } = dataset.columns[columnIndex];
    set({
      dataset: { ...dataset, columns },
      ...dropEntries(get(), (e) => e.variables.includes(name)),
    });
  },

  setPortfolioColumns: (changes: Partial<PortfolioColumns>) =>
    set({
      portfolioColumns: { ...get().portfolioColumns, ...changes },
      // Toutes les sections du portefeuille reposent sur ces colonnes, même celles d'une autre répartition.
      ...dropEntries(get(), (e) => e.kind === "portfolio" || e.kind === "synthesis"),
    }),

  setPortfolioDimension: (portfolioDimension: string) => set({ portfolioDimension }),

  addReportEntry: (section: ReportSection) => {
    const { reportEntries, staleEntries } = get();
    const index = reportEntries.findIndex((e) => e.id === section.id);
    const next = reportEntries.slice();
    // Re-visite d'une analyse : la section garde sa place, et reste décochée si elle l'était.
    if (index >= 0) next[index] = { ...section, included: reportEntries[index].included };
    else next.push({ ...section, included: true });
    set({ reportEntries: next, staleEntries: staleEntries.filter((e) => e.id !== section.id) });
  },

  prepareStandardReport: () => {
    const { dataset, portfolioColumns, reportEntries, staleEntries, reportForm } = get();
    const sections = dataset && standardReport(dataset, resolveColumns(dataset, portfolioColumns));
    if (!sections) return;
    const isStandard = ({ id }: { id: string }) => sections.some((s) => s.id === id);
    set({
      reportEntries: [
        ...sections.map((s) => ({ ...s, included: true })),
        ...reportEntries.filter((e) => !isStandard(e)),
      ],
      staleEntries: staleEntries.filter((e) => !isStandard(e)),
      reportForm: { ...reportForm, reportTitle: reportForm.reportTitle || STANDARD_REPORT_TITLE },
    });
  },

  removeReportEntry: (id: string) =>
    set({ reportEntries: get().reportEntries.filter((e) => e.id !== id) }),

  includeReportEntry: (included: boolean, id?: string) =>
    set({
      reportEntries: get().reportEntries.map((e) =>
        id === undefined || e.id === id ? { ...e, included } : e
      ),
    }),

  moveReportEntry: (id: string, offset: -1 | 1) => {
    const next = get().reportEntries.slice();
    const from = next.findIndex((e) => e.id === id);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= next.length) return;
    // La synthèse ouvre toujours le rapport.
    if (next[from].kind === "synthesis" || next[to].kind === "synthesis") return;
    [next[from], next[to]] = [next[to], next[from]];
    set({ reportEntries: next });
  },

  updateReportForm: (changes: Partial<ReportForm>) =>
    set({ reportForm: { ...get().reportForm, ...changes } }),

  generateReport: async (exporter: ReportSource["exporter"]) => {
    const { dataset, fileBuffer, importOptions, reportEntries, reportForm: form } = get();
    const entries = reportEntries.filter((e) => e.included);
    if (!dataset || entries.length === 0) return;
    releaseReport(get());
    // Si un autre fichier est importé entre-temps, son onglet Rapport n'a pas à suivre celui-ci.
    const setPhase = (reportPhase: ExportPhase) => {
      if (get().fileBuffer === fileBuffer) set({ reportPhase });
    };
    try {
      const pdf = await buildReport({ dataset, importOptions, entries, form, exporter }, setPhase);
      const fileName = `rapport-statys-${formatIsoDay(new Date())}.pdf`;
      const url = URL.createObjectURL(pdf);
      downloadFile(url, fileName);
      setPhase({ step: "done", url, size: pdf.size, fileName });
    } catch (e) {
      const message =
        e instanceof ApiError ? e.message : "Erreur inattendue pendant la génération.";
      setPhase({ step: "error", message });
    }
  },

  reset: () => {
    clearApiCache();
    set({
      dataset: null,
      fileBuffer: null,
      importOptions: DEFAULT_IMPORT_OPTIONS,
      importError: null,
      isParsing: false,
      ...FRESH_PORTFOLIO,
      ...freshReport(get()),
    });
  },
}));
