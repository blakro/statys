/**
 * Génération du rapport PDF : les graphiques deviennent des images, le serveur
 * assemble le document, le navigateur le télécharge.
 */

import { ApiError, fetchReportPdf, ReportPayload } from "./api";
import type { Dataset, ImportOptions } from "./dataset";
import { formatIsoDay } from "./detect";
import { figureToPng } from "./plotly";
import { printableTable, ReportEntry } from "./report";

/** Personnalisation saisie par l'utilisateur. */
export interface ReportForm {
  bankName: string;
  /** Data URI PNG ou JPEG. */
  logoDataUri: string;
  author: string;
  accentColor: string;
  location: string;
  /** Code ISO, ou « none ». Le FCFA est la monnaie de l'UEMOA. */
  currency: string;
  reportTitle: string;
  /** Date d'arrêté des données (aaaa-mm-jj), ou vide. */
  asOf: string;
  execNote: string;
}

export const DEFAULT_REPORT_FORM: ReportForm = {
  bankName: "",
  logoDataUri: "",
  author: "",
  accentColor: "#416cae",
  location: "",
  currency: "XOF",
  reportTitle: "",
  asOf: "",
  execNote: "",
};

export type ExportPhase =
  | { step: "idle" }
  | { step: "charts"; done: number; total: number }
  | { step: "assembling" }
  | { step: "done"; url: string; size: number; fileName: string }
  | { step: "error"; message: string };

export interface ReportSource {
  dataset: Dataset;
  importOptions: ImportOptions;
  entries: ReportEntry[];
  form: ReportForm;
  exporter: { userLabel: string; orgName: string };
}

/** Limite du serveur, à respecter avant de dessiner tous les graphiques. */
const MAX_SECTIONS = 40;
/** Vercel refuse les requêtes de plus de 4,5 Mo ; la marge couvre les en-têtes. */
const MAX_REQUEST_BYTES = 4_400_000;
/** Netteté des images, de la meilleure à celle d'un rapport très volumineux. */
const IMAGE_SCALES = [2, 1];

const DECIMAL_LABELS = { ",": "virgule décimale", ".": "point décimal" } as const;
/** Au-delà, on compte les colonnes lues autrement que les autres au lieu de les nommer. */
const MAX_NAMED_COLUMNS = 5;

/** Façon dont les nombres ont été lus, à préciser pour pouvoir refaire l'analyse. */
export function describeNumberReading({ columns }: Pick<Dataset, "columns">): string | null {
  const reading = { ",": [] as string[], ".": [] as string[] };
  for (const { name, type, numberFormat } of columns) {
    if (type === "numeric") reading[numberFormat.endsWith(",") ? "," : "."].push(name);
  }
  const usual = reading["."].length > reading[","].length ? "." : ",";
  const other = usual === "," ? "." : ",";
  if (reading[usual].length === 0) return null;
  const exceptions = reading[other];
  if (exceptions.length === 0) return DECIMAL_LABELS[usual];
  const named =
    exceptions.length > MAX_NAMED_COLUMNS
      ? `${exceptions.length} colonnes`
      : exceptions.map((name) => `« ${name} »`).join(", ");
  return `${DECIMAL_LABELS[usual]}, sauf ${named} (${DECIMAL_LABELS[other]})`;
}

function describeImport(dataset: Dataset, { decimalSeparator }: ImportOptions): string {
  const { delimiter, encoding, sheetName } = dataset.resolvedOptions;
  const reading = describeNumberReading(dataset);
  return [
    delimiter && `délimiteur « ${delimiter === "\t" ? "tabulation" : delimiter} »`,
    encoding,
    reading && (decimalSeparator === "auto" ? reading : `${reading} (choix de l'analyste)`),
    sheetName && `feuille « ${sheetName} »`,
  ]
    .filter(Boolean)
    .join(" — ");
}

async function buildPayload(
  { dataset, importOptions, entries, form, exporter }: ReportSource,
  scale: number,
  onProgress: (done: number) => void
): Promise<ReportPayload> {
  const sections: ReportPayload["sections"] = [];
  let done = 0;
  for (const entry of entries) {
    const images: { title: string; data_uri: string }[] = [];
    for (const figure of entry.figures) {
      images.push({ title: figure.title, data_uri: await figureToPng(figure, scale) });
      onProgress(++done);
    }
    sections.push({
      kind: entry.kind,
      title: entry.title,
      subtitle: entry.subtitle,
      interpretation: entry.interpretation,
      images,
      tables: entry.tables.map(printableTable),
      ...entry.synthesis,
    });
  }
  return {
    branding: {
      bank_name: form.bankName.trim() || exporter.orgName,
      report_title: form.reportTitle.trim(),
      author: form.author.trim(),
      accent_color: form.accentColor,
      currency: form.currency,
      logo_data_uri: form.logoDataUri,
    },
    context: {
      file_name: dataset.fileName,
      row_count: dataset.rows.length,
      column_count: dataset.columns.length,
      location: form.location.trim(),
      import_options: describeImport(dataset, importOptions),
      exec_note: form.execNote.trim(),
      generated_on: formatIsoDay(new Date()),
      as_of: form.asOf || null,
      exported_by: exporter.userLabel,
      organization: exporter.orgName,
    },
    sections,
  };
}

/** Produit le PDF ; `onPhase` suit l'avancement. Échoue avec un message destiné à l'utilisateur. */
export async function buildReport(
  source: ReportSource,
  onPhase: (phase: ExportPhase) => void
): Promise<Blob> {
  if (source.entries.length > MAX_SECTIONS) {
    throw new ApiError(
      `Un rapport accepte ${MAX_SECTIONS} sections au plus : décochez-en, ou générez-le en plusieurs fois.`,
      false
    );
  }
  const total = source.entries.reduce((sum, entry) => sum + entry.figures.length, 0);
  let size = 0;
  for (const scale of IMAGE_SCALES) {
    onPhase({ step: "charts", done: 0, total });
    const payload = await buildPayload(source, scale, (done) =>
      onPhase({ step: "charts", done, total })
    );
    const body = new Blob([JSON.stringify(payload)]);
    size = body.size;
    if (size > MAX_REQUEST_BYTES) continue;
    onPhase({ step: "assembling" });
    return fetchReportPdf(body);
  }
  const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1).replace(".", ",");
  throw new ApiError(
    `Ce rapport pèse ${megabytes(size)} Mo, au-delà des ${megabytes(MAX_REQUEST_BYTES)} Mo acceptés. ` +
      "Décochez des sections, ou générez-le en plusieurs fois.",
    false
  );
}

export function downloadFile(url: string, fileName: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
}
