/**
 * Plotly.js : chargement à la demande, locale française et mise en forme
 * commune aux graphiques de l'écran et à ceux du rapport PDF.
 */

import type { Layout, LayoutAxis } from "plotly.js";

/**
 * Trace Plotly non contrainte : les typings officiels omettent plusieurs
 * attributs valides (nbinsx, hole…), on garde donc un type ouvert côté appelants.
 */
export type Trace = Record<string, unknown>;

/** Graphique affiché à l'écran et repris tel quel dans le rapport PDF. */
export interface Figure {
  title: string;
  data: Trace[];
  layout: Partial<Layout>;
  /** Hauteur imposée par le contenu, en pixels ; à défaut, celle de l'emplacement. */
  height?: number;
  /** Largeur sous laquelle la figure défile plutôt que de devenir illisible, en pixels. */
  minWidth?: number;
  /** Hauteur dans le rapport quand le contenu en demande peu, en pixels pour 900 de large. */
  printHeight?: number;
}

type PlotlyModule = typeof import("plotly.js");

/** Le paquet « dist-min » ne contient que l'anglais. */
const FRENCH_LOCALE = {
  moduleType: "locale",
  name: "fr",
  dictionary: {
    "Download plot as a PNG": "Télécharger le graphique (PNG)",
    Zoom: "Zoomer sur une zone",
    Pan: "Déplacer",
    "Zoom in": "Zoom avant",
    "Zoom out": "Zoom arrière",
    "Reset axes": "Vue d'ensemble",
    Reset: "Vue d'ensemble",
    "Toggle show closest data on hover": "Afficher les valeurs au survol",
    "Taking snapshot - this may take a few seconds": "Création de l'image…",
    "Snapshot succeeded": "Image enregistrée",
    "Double-click to zoom back out": "Double-cliquez pour revenir à la vue d'ensemble",
    "Double-click on legend to isolate one trace":
      "Double-cliquez sur la légende pour isoler une série",
    "min:": "min. :",
    "max:": "max. :",
    "mean:": "moyenne :",
    "median:": "médiane :",
    "lower fence:": "moustache basse :",
    "upper fence:": "moustache haute :",
  },
  format: {
    days: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
    shortDays: ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."],
    months: [
      ...["janvier", "février", "mars", "avril", "mai", "juin"],
      ...["juillet", "août", "septembre", "octobre", "novembre", "décembre"],
    ],
    shortMonths: [
      ...["janv.", "févr.", "mars", "avr.", "mai", "juin"],
      ...["juil.", "août", "sept.", "oct.", "nov.", "déc."],
    ],
    date: "%d/%m/%Y",
    decimal: ",",
    thousands: " ",
    year: "%Y",
    month: "%b %Y",
    dayMonth: "%-d %b",
    dayMonthYear: "%-d %b %Y",
  },
};

let loading: Promise<PlotlyModule> | null = null;

/** Charge Plotly une seule fois, côté navigateur uniquement. */
export function loadPlotly(): Promise<PlotlyModule> {
  loading ??= import("plotly.js").then((module) => {
    // Paquet CommonJS : selon l'outil de build, l'API est sous `default`.
    const Plotly = (module as { default?: PlotlyModule }).default ?? module;
    (Plotly as unknown as { register: (m: unknown) => void }).register(FRENCH_LOCALE);
    return Plotly;
  });
  return loading;
}

const AXIS: Partial<LayoutAxis> = {
  automargin: true,
  // Montants en toutes lettres : « 20M » ou « 1.5B » se lisent mal en français.
  exponentformat: "none",
  separatethousands: true,
  gridcolor: "#e2e8f0",
  zerolinecolor: "#cbd5e1",
};

const BASE_LAYOUT: Partial<Layout> = {
  // Hors de la page (image téléchargée, rapport), la police du site n'est pas disponible.
  font: { family: "var(--font-geist-sans, Helvetica), Arial, sans-serif", size: 12, color: "#334155" },
  paper_bgcolor: "#ffffff",
  plot_bgcolor: "#ffffff",
  margin: { l: 56, r: 16, t: 8, b: 44 },
  separators: ", ", // virgule décimale, espace pour les milliers
  // Au-dessus du tracé : en dessous, la légende recouvrirait le titre de l'axe.
  legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom" },
  modebar: { bgcolor: "rgba(255,255,255,0.85)", color: "#94a3b8", activecolor: "#315493" },
};

/** Complète la mise en page propre à un graphique par celle de la plateforme. */
export function completeLayout(layout: Partial<Layout>): Partial<Layout> {
  return {
    ...BASE_LAYOUT,
    ...layout,
    margin: { ...BASE_LAYOUT.margin, ...layout.margin },
    legend: layout.legend ?? BASE_LAYOUT.legend,
    xaxis: { ...AXIS, ...layout.xaxis },
    yaxis: { ...AXIS, ...layout.yaxis },
  };
}

const EXPORT_WIDTH = 900;
const EXPORT_HEIGHT = 360;
/** Au-delà, les points d'un nuage se recouvrent à la taille d'impression. */
const MAX_EXPORT_POINTS = 5000;

/** Sous-échantillonnage régulier, qui garde le premier et le dernier élément. */
export function downsample<T>(values: readonly T[], max: number): T[] {
  if (values.length <= max) return values.slice();
  const step = (values.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => values[Math.round(i * step)]);
}

/** Remplace un nuage WebGL par des points vectoriels, en nombre raisonnable pour le PDF. */
function printableTrace(trace: Trace): Trace {
  if (trace.type !== "scattergl") return trace;
  const thin = (values: unknown) =>
    Array.isArray(values) ? downsample(values, MAX_EXPORT_POINTS) : values;
  return { ...trace, type: "scatter", x: thin(trace.x), y: thin(trace.y) };
}

/** Convertit un graphique en PNG (data URI) pour le rapport, sans l'afficher. */
export async function figureToPng(figure: Figure, scale: number): Promise<string> {
  const Plotly = await loadPlotly();
  const height = figure.printHeight ?? figure.height ?? EXPORT_HEIGHT;
  const size = { width: EXPORT_WIDTH, height };
  const layout = {
    ...completeLayout(figure.layout),
    ...size,
    font: { family: "Helvetica, Arial, sans-serif", size: 13, color: "#334155" },
  };
  return Plotly.toImage(
    { data: figure.data.map(printableTrace) as never, layout, config: { locale: "fr" } },
    { format: "png", ...size, scale }
  );
}
