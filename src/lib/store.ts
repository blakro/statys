"use client";

/**
 * État global de la session d'analyse (Zustand).
 * Le fichier importé et le dataset restent en mémoire navigateur uniquement.
 */

import { create } from "zustand";
import {
  ColumnMeta,
  ColumnType,
  Dataset,
  DEFAULT_IMPORT_OPTIONS,
  ImportOptions,
} from "./dataset";
import { parseFile, ParseError } from "./parse";
import { clearApiCache } from "./api";
import { ReportEntry } from "./report";

interface SessionState {
  dataset: Dataset | null;
  /** Buffer du fichier d'origine, conservé pour re-parser avec d'autres options. */
  fileBuffer: ArrayBuffer | null;
  importOptions: ImportOptions;
  importError: string | null;
  isParsing: boolean;

  /** Journal des analyses de la session (sections candidates du rapport PDF). */
  reportEntries: ReportEntry[];
  /** Sections retirées parce que la lecture des données a changé depuis leur calcul. */
  staleEntries: Pick<ReportEntry, "id" | "title">[];

  importFile: (file: File) => Promise<void>;
  updateOptions: (options: Partial<ImportOptions>) => Promise<void>;
  setColumnType: (columnIndex: number, type: ColumnType) => void;
  /** Tranche la lecture des nombres ambigus d'une colonne (« 950.000 »). */
  setColumnDecimal: (columnIndex: number, decimal: "," | ".") => void;
  addReportEntry: (entry: ReportEntry) => void;
  removeReportEntry: (id: string) => void;
  reset: () => void;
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
  reportEntries: [],
  staleEntries: [],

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
        reportEntries: [],
        staleEntries: [],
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

  addReportEntry: (entry: ReportEntry) => {
    const { reportEntries, staleEntries } = get();
    const index = reportEntries.findIndex((e) => e.id === entry.id);
    const next = reportEntries.slice();
    // Re-visite d'une analyse : remplace la section, conserve sa position.
    if (index >= 0) next[index] = { ...entry, createdAt: reportEntries[index].createdAt };
    else next.push(entry);
    set({ reportEntries: next, staleEntries: staleEntries.filter((e) => e.id !== entry.id) });
  },

  removeReportEntry: (id: string) =>
    set({ reportEntries: get().reportEntries.filter((e) => e.id !== id) }),

  reset: () => {
    clearApiCache();
    set({
      dataset: null,
      fileBuffer: null,
      importOptions: DEFAULT_IMPORT_OPTIONS,
      importError: null,
      isParsing: false,
      reportEntries: [],
      staleEntries: [],
    });
  },
}));
