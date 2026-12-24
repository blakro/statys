/**
 * Graphiques des analyses. Chaque fonction décrit un graphique une seule fois :
 * la même spécification sert à l'écran et au rapport PDF.
 */

import type { LayoutAxis } from "plotly.js";
import { formatCoefficient, formatCount, formatNumber, formatPEquals } from "./format";
import { BoxStats } from "./numbers";
import { downsample, Figure } from "./plotly";

/** Une seule grandeur représentée : une seule teinte, celle de la marque. */
const MAIN = "#315493";
/** Droite ajustée, repère : se détache de la teinte principale. */
const ACCENT = "#b45309";
/** Valeurs manquantes et modalités regroupées. */
const MUTED = "#cbd5e1";
const SURFACE = "#ffffff";
/** Texte posé sur une case claire. */
const INK = "#0f1c2e";

/**
 * Teintes des séries. Ordre fixe, contrôlé pour les daltoniens (deux teintes
 * voisines restent distinctes) : ne pas le modifier, ni recycler les couleurs.
 */
const SERIES = ["#315493", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"];

/** Points isolés dessinés au plus sur une boîte à moustaches. */
const MAX_OUTLIERS_SHOWN = 2000;

/** Longueur au-delà de laquelle un libellé écraserait le tracé. */
const MAX_LABEL_LENGTH = 28;
/** Largeur d'une ligne de libellé sous une barre ou une boîte. */
const MAX_LINE_LENGTH = 12;
/** Au-delà, le titre d'un axe vertical dépasserait du plus petit des graphiques. */
const MAX_VERTICAL_TITLE = 34;

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;
const shorten = (label: string) => cut(label, MAX_LABEL_LENGTH);
/** Titre d'un axe vertical portant le nom d'une variable. */
const verticalTitle = (name: string) => ({ text: cut(name, MAX_VERTICAL_TITLE) });

/** Coupe un libellé en deux lignes au plus : il tient sous sa barre sans être incliné. */
function wrap(label: string): string {
  const words = shorten(label).split(" ");
  let first = words.shift() ?? "";
  while (words.length > 0 && first.length + 1 + words[0].length <= MAX_LINE_LENGTH) {
    first += ` ${words.shift()}`;
  }
  return words.length > 0 ? `${first}<br>${words.join(" ")}` : first;
}

/**
 * Axe de modalités. Le type est imposé : sinon « 2023 » ou « 0 / 1 » seraient
 * placés comme des nombres. Seul l'affichage des libellés longs est abrégé.
 */
function categoryAxis(labels: string[], display: (label: string) => string): Partial<LayoutAxis> {
  return {
    type: "category",
    automargin: true,
    showgrid: false,
    tickmode: "array",
    tickvals: labels,
    ticktext: labels.map(display),
    // Graduations invisibles : elles écartent les libellés du tracé.
    ticks: "outside",
    ticklen: 5,
    tickcolor: "transparent",
  };
}

/** Axe horizontal de modalités, titré à distance du plus long libellé. */
const horizontalCategories = (title: string, labels: string[]): Partial<LayoutAxis> => ({
  ...categoryAxis(labels, wrap),
  title: { text: title, standoff: 8 },
});

export function histogramFigure(name: string, values: number[], bins: number): Figure {
  return {
    title: "Histogramme",
    data: [
      {
        type: "histogram",
        x: values,
        nbinsx: bins,
        marker: { color: MAIN, line: { width: 1, color: SURFACE } },
      },
    ],
    layout: {
      xaxis: { title: { text: name } },
      yaxis: { title: { text: "Effectif" } },
      bargap: 0.02,
    },
  };
}

/** Boîte tracée d'après des quartiles déjà calculés : légère, et identique au tableau. */
function boxTrace(stats: BoxStats, axis: "x" | "y", label: string) {
  return {
    type: "box",
    name: label,
    orientation: axis === "x" ? "h" : "v",
    [axis === "x" ? "y" : "x"]: [label],
    [axis]: [downsample(stats.outliers, MAX_OUTLIERS_SHOWN)],
    q1: [stats.q1],
    median: [stats.median],
    q3: [stats.q3],
    lowerfence: [stats.lowerFence],
    upperfence: [stats.upperFence],
    mean: [stats.mean],
    boxmean: true,
    boxpoints: "all",
    pointpos: 0,
    jitter: 0,
    marker: { color: MAIN, size: 5, opacity: 0.6 },
    line: { color: MAIN },
  };
}

export function boxFigure(name: string, stats: BoxStats): Figure {
  return {
    title: "Boîte à moustaches",
    data: [boxTrace(stats, "x", name)],
    layout: {
      showlegend: false,
      xaxis: { title: { text: name } },
      yaxis: { type: "category", showticklabels: false },
    },
    printHeight: 220,
  };
}

export function groupedBoxFigure(
  numericName: string,
  categoricalName: string,
  groups: { label: string; stats: BoxStats }[]
): Figure {
  return {
    title: `${numericName} par modalité de ${categoricalName}`,
    data: groups.map(({ label, stats }) => boxTrace(stats, "y", label)),
    layout: {
      showlegend: false,
      xaxis: horizontalCategories(
        categoricalName,
        groups.map((g) => g.label)
      ),
      yaxis: { title: verticalTitle(numericName) },
    },
  };
}

/**
 * Points observés et droite ajustée, de x minimal à x maximal. Les deux tracés
 * sont en WebGL : une droite en SVG passerait sous le nuage.
 */
function scatterWithLine(
  points: { x: number[]; y: number[]; name: string },
  line: { slope: number; intercept: number; name: string; range: [number, number] }
) {
  const { slope, intercept, range } = line;
  return [
    {
      type: "scattergl",
      mode: "markers",
      x: points.x,
      y: points.y,
      name: points.name,
      marker: { size: 5, opacity: 0.55, color: MAIN },
    },
    {
      type: "scattergl",
      mode: "lines",
      x: range,
      y: range.map((x) => slope * x + intercept),
      name: line.name,
      line: { color: ACCENT, width: 2 },
    },
  ];
}

export function qqFigure(
  qq: { theoretical: number[]; sample: number[]; slope: number; intercept: number },
  lineName: string
): Figure {
  const { theoretical } = qq;
  return {
    title: "QQ-plot (comparaison à la loi normale)",
    data: scatterWithLine(
      { x: theoretical, y: qq.sample, name: "Quantiles observés" },
      { ...qq, name: lineName, range: [theoretical[0], theoretical[theoretical.length - 1]] }
    ),
    layout: {
      xaxis: { title: { text: "Quantiles théoriques (loi normale)" } },
      yaxis: { title: { text: "Quantiles observés" } },
    },
  };
}

export function regressionFigure(
  xName: string,
  yName: string,
  points: { x: number[]; y: number[] },
  regression: { slope: number; intercept: number },
  range: [number, number],
  lineName: string
): Figure {
  return {
    title: "Nuage de points et droite de régression",
    data: scatterWithLine(
      { ...points, name: "Observations" },
      { ...regression, name: lineName, range }
    ),
    layout: { xaxis: { title: { text: xName } }, yaxis: { title: verticalTitle(yName) } },
  };
}

/** Valeurs dans l'ordre du fichier : fait ressortir une rupture ou une dérive. */
export function sequenceFigure(name: string, values: number[]): Figure {
  return {
    title: "Valeurs dans l'ordre du fichier",
    data: [
      {
        type: "scattergl",
        mode: "markers",
        y: values,
        name,
        marker: { size: 4, opacity: 0.55, color: MAIN },
      },
    ],
    layout: {
      xaxis: { title: { text: "Rang de la ligne" } },
      yaxis: { title: verticalTitle(name) },
    },
  };
}

/** Une période nommée toutes les 1, 2, 3… : au plus une douzaine, pour qu'elles restent lisibles. */
const TICK_STEPS = [1, 2, 3, 4, 6, 12, 24, 52];
const MAX_TICKS = 12;

/**
 * Évolution par période : barres pour ce qui se cumule (effectif, somme), points
 * reliés pour une moyenne ou une médiane, avec une rupture aux périodes sans valeur.
 */
export function timeFigure({
  title,
  dateName,
  measure,
  periods,
  values,
  additive,
  trend,
}: {
  title: string;
  dateName: string;
  measure: string;
  /** Libellés de périodes consécutives. */
  periods: string[];
  values: (number | null)[];
  additive: boolean;
  trend: { slope: number; intercept: number; name: string } | null;
}): Figure {
  const step = TICK_STEPS.find((s) => periods.length / s <= MAX_TICKS) ?? periods.length;
  return {
    title,
    data: [
      {
        x: periods,
        y: values,
        name: measure,
        ...(additive
          ? { type: "bar", marker: { color: MAIN } }
          : {
              type: "scatter",
              mode: "lines+markers",
              line: { color: MAIN, width: 2 },
              marker: { color: MAIN, size: 7 },
            }),
        customdata: values.map(formatNumber),
        hovertemplate: "%{x} : %{customdata}<extra></extra>",
      },
      ...(trend
        ? [
            {
              x: periods,
              y: periods.map((_, i) => trend.intercept + trend.slope * i),
              type: "scatter",
              mode: "lines",
              name: trend.name,
              line: { color: ACCENT, width: 2 },
              hoverinfo: "skip",
            },
          ]
        : []),
    ],
    layout: {
      xaxis: horizontalCategories(
        dateName,
        periods.filter((_, i) => i % step === 0)
      ),
      yaxis: { title: verticalTitle(measure) },
      bargap: 0.15,
    },
  };
}

export interface Share {
  label: string;
  count: number;
  /** Valeurs manquantes, en gris. */
  muted?: boolean;
}

export function pieFigure(shares: Share[]): Figure {
  return {
    title: "Répartition (camembert)",
    data: [
      {
        type: "pie",
        labels: shares.map((s) => s.label),
        values: shares.map((s) => s.count),
        textinfo: "label+percent",
        hole: 0.35,
        sort: false,
        direction: "clockwise",
        marker: {
          colors: shares.map((s, i) => (s.muted ? MUTED : SERIES[i])),
          line: { color: SURFACE, width: 2 },
        },
      },
    ],
    // Chaque part porte déjà son nom : une légende le répéterait.
    layout: { showlegend: false, margin: { l: 24, r: 24, t: 24, b: 24 } },
  };
}

export function barFigure(title: string, shares: Share[]): Figure {
  return {
    title,
    // Chaque barre garde la place d'écrire son libellé.
    height: Math.max(384, shares.length * 24 + 72),
    data: [
      {
        type: "bar",
        orientation: "h",
        x: shares.map((s) => s.count),
        y: shares.map((s) => s.label),
        marker: { color: shares.map((s) => (s.muted ? MUTED : MAIN)) },
      },
    ],
    layout: {
      xaxis: { title: { text: "Effectif" } },
      yaxis: {
        ...categoryAxis(
          shares.map((s) => s.label),
          shorten
        ),
        autorange: "reversed",
      },
      bargap: 0.35,
    },
  };
}

export type CrossMode = "stack" | "share" | "group";

/** Croisement de deux variables qualitatives : une couleur par modalité en colonne. */
export function crossFigure(
  xName: string,
  yName: string,
  table: { rowLabels: string[]; colLabels: string[]; observed: number[][] },
  mode: CrossMode
): Figure {
  const { rowLabels, colLabels, observed } = table;
  // Une couleur de plus que la palette ne se distinguerait plus : le reste est regroupé.
  const own = colLabels.length <= SERIES.length ? colLabels.length : SERIES.length - 1;
  const series = colLabels.slice(0, own).map((name, j) => ({
    name,
    color: SERIES[j],
    counts: observed.map((row) => row[j]),
  }));
  if (own < colLabels.length) {
    series.push({
      name: `Autres (${formatCount(colLabels.length - own)} modalités)`,
      color: MUTED,
      counts: observed.map((row) => row.slice(own).reduce((a, b) => a + b, 0)),
    });
  }

  const share = mode === "share";
  const totals = observed.map((row) => row.reduce((a, b) => a + b, 0));
  return {
    title: share ? `Part de chaque ${yName} selon ${xName}` : "Répartition croisée",
    data: series.map((s) => ({
      type: "bar",
      name: s.name,
      x: rowLabels,
      y: share ? s.counts.map((n, i) => (100 * n) / totals[i]) : s.counts,
      marker: { color: s.color, line: { color: SURFACE, width: 1 } },
      ...(share ? { hovertemplate: "%{x} : %{y:.1f} %" } : {}),
    })),
    layout: {
      barmode: mode === "group" ? "group" : "stack",
      showlegend: true,
      legend: {
        orientation: "h",
        x: 0,
        y: 1.02,
        yanchor: "bottom",
        // Même ordre que le tableau : Plotly inverse sinon la légende des barres empilées.
        traceorder: "normal",
        title: { text: yName },
      },
      xaxis: horizontalCategories(xName, rowLabels),
      yaxis: share
        ? { title: { text: "Part (%)" }, range: [0, 100], ticksuffix: " %" }
        : { title: { text: "Effectif" } },
    },
  };
}

/** Matrice de corrélation : deux teintes opposées et un milieu neutre autour de zéro. */
/** Le plus lisible sur la case. Plotly écrirait en gris, presque invisible vers r = 0,6. */
const coefficientColor = (r: number | null) =>
  r !== null && (r > 0.61 || r < -0.87) ? SURFACE : INK;

export function correlationFigure(
  title: string,
  {
    variables,
    matrix,
    pvalues,
  }: { variables: string[]; matrix: (number | null)[][]; pvalues: (number | null)[][] }
): Figure {
  const labels = matrix.map((row) => row.map((r) => formatCoefficient(r, 2)));
  const edge = variables.length - 0.5;
  return {
    title,
    data: [
      {
        type: "heatmap",
        x: variables,
        y: variables,
        z: matrix,
        zmin: -1,
        zmax: 1,
        xgap: 2,
        ygap: 2,
        colorscale: [
          [0, "#b45309"],
          [0.5, "#f6f7f9"],
          [1, "#233354"],
        ],
        colorbar: { title: { text: "r" } },
        text: labels,
        customdata: pvalues.map((row, i) => row.map((p, j) => (i === j ? "" : formatPEquals(p)))),
        hovertemplate: "%{y} × %{x}<br>r = %{text}<br>%{customdata}<extra></extra>",
        hoverongaps: false,
      },
      {
        type: "scatter",
        mode: "text",
        x: variables.flatMap(() => variables),
        y: variables.flatMap((name) => variables.map(() => name)),
        text: labels.flat(),
        textfont: { color: matrix.flat().map(coefficientColor), size: 12 },
        hoverinfo: "skip",
        showlegend: false,
      },
    ],
    layout: {
      xaxis: { ...categoryAxis(variables, wrap), range: [-0.5, edge] },
      yaxis: { ...categoryAxis(variables, shorten), range: [edge, -0.5] },
      margin: { l: 8, r: 8, t: 8, b: 8 },
    },
    // Libellés et échelle, puis de quoi écrire « -0,62 » dans chaque case.
    minWidth: 220 + 44 * variables.length,
    height: Math.max(480, 120 + 26 * variables.length),
    printHeight: Math.max(360, 100 + 30 * variables.length),
  };
}
