/**
 * Sections du rapport consacrées au portefeuille, et rapport type : une synthèse
 * d'une page pour la direction ou les bailleurs, puis le détail du risque.
 */

import type { Dataset } from "./dataset";
import { delayFigure, riskFigure, shorten } from "./figures";
import { formatCount, formatPercent, plural } from "./format";
import type { Figure } from "./plotly";
import {
  buildPortfolio,
  DELAY_BANDS,
  FIRST_RISKY_BAND,
  formatPar,
  meetsNorm,
  MIN_COMPARABLE_LOANS,
  PAR_LEVELS,
  Portfolio,
  PortfolioColumns,
  Slice,
  standardDimensions,
} from "./portfolio";
import type { ReportSection } from "./report";
import { MISSING_LABEL } from "./univariate-prep";

const share = (part: number, whole: number) => formatPercent((100 * part) / whole);
const sumFrom = ({ bands }: Slice, first: number) =>
  bands.slice(first).reduce((sum, b) => sum + b.outstanding, 0);
/** Encours des prêts en retard de 30 jours ou plus. */
const atRisk = (slice: Slice) => sumFrom(slice, FIRST_RISKY_BAND);
const levelsWhere = (met: boolean, { par }: Slice) =>
  PAR_LEVELS.map((level, i) => ({ ...level, i })).filter(({ i }) => meetsNorm(par[i], i) === met);
const listed = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;

// ---------------------------------------------------------------------------
// Qualité du portefeuille entier
// ---------------------------------------------------------------------------

export function describeQuality({ total }: Portfolio): string {
  const intro =
    `Le portefeuille compte ${plural(total.loans, "prêt actif", "prêts actifs")} ` +
    `pour un encours de ${formatCount(total.outstanding)}. `;
  if (total.par[0] === 0) {
    return `${intro}Aucun prêt n'a 30 jours de retard ou plus : le PAR 30 est nul.`;
  }
  const levels = PAR_LEVELS.map(
    ({ label, norm }, i) =>
      `${label} ${i === 0 ? "est " : ""}de ${formatPar(total.par[i], i)} (norme : moins de ${formatPercent(norm)})`
  );
  const broken = levelsWhere(false, total).map((l) => l.label);
  const verdict =
    broken.length === 0
      ? "Les trois normes de la BCEAO sont respectées."
      : broken.length === PAR_LEVELS.length
        ? "Aucune des trois normes de la BCEAO n'est respectée."
        : `La norme de la BCEAO est dépassée pour le ${broken.join(" et le ")}.`;
  return `${intro}Le ${levels.join(", le ")}. ${verdict}`;
}

/** Lignes ignorées et retards douteux : ce qu'il faut savoir avant de citer un PAR. */
export function notices({ total, skipped, hasTotalRow, implausibleDelays }: Portfolio): string[] {
  const { unknown } = total;
  return [
    ...(unknown.loans > 0
      ? [
          `${plural(unknown.loans, "prêt n'a", "prêts n'ont")} pas de retard renseigné ` +
            `(${share(unknown.outstanding, total.outstanding)} de l'encours). ` +
            "Ils comptent dans l'encours mais pas dans le PAR : s'ils ne sont pas tous à jour, le PAR réel est plus élevé.",
        ]
      : []),
    ...(hasTotalRow
      ? ["Une ligne de total est ignorée : son encours est la somme de tous les autres."]
      : []),
    ...(skipped.missing > 0
      ? [
          `${plural(skipped.missing, "ligne est ignorée", "lignes sont ignorées")}, faute d'un encours lisible.`,
        ]
      : []),
    ...(skipped.negative > 0
      ? [
          `${plural(skipped.negative, "ligne est ignorée", "lignes sont ignorées")}, car leur encours est négatif.`,
        ]
      : []),
    ...(implausibleDelays > 0
      ? [
          `${plural(implausibleDelays, "prêt affiche", "prêts affichent")} plus de dix ans de retard : ` +
            "vérifiez que la colonne choisie contient bien des jours, et non un montant.",
        ]
      : []),
  ];
}

export function describeCounts({ total, skipped }: Portfolio): string {
  return [
    plural(total.loans, "prêt actif", "prêts actifs"),
    ...(skipped.settled > 0
      ? [plural(skipped.settled, "prêt soldé ignoré", "prêts soldés ignorés")]
      : []),
  ].join(", ");
}

const delayChart = ({ bands, outstanding }: Slice) =>
  delayFigure(
    DELAY_BANDS.map((label, i) => ({
      label,
      share: (100 * bands[i].outstanding) / outstanding,
    })).slice(1)
  );

/** Encours, PAR face aux normes et encours par ancienneté du retard. */
export function qualitySection(portfolio: Portfolio, variables: string[]): ReportSection {
  const { total } = portfolio;
  const bandRow = (label: string, band: { loans: number; outstanding: number }) => [
    label,
    formatCount(band.loans),
    formatCount(band.outstanding),
    share(band.outstanding, total.outstanding),
  ];
  return {
    id: "portfolio",
    kind: "portfolio",
    variables,
    title: "Qualité du portefeuille de prêts",
    // De quoi refaire le calcul : le rapport ne dit pas ailleurs quelles colonnes ont servi.
    subtitle: `${describeCounts(portfolio)} — colonnes utilisées : ${variables.join(", ")}`,
    interpretation: [describeQuality(portfolio), ...notices(portfolio)].join(" "),
    figures: [delayChart(total)],
    tables: [
      {
        title: "Indicateurs",
        columns: ["Indicateur", "Valeur", "Norme BCEAO"],
        rows: [
          ["Prêts actifs", formatCount(total.loans), "—"],
          ["Encours brut", formatCount(total.outstanding), "—"],
          ...(total.averageGranted === null
            ? []
            : [["Prêt moyen (montant accordé)", formatCount(total.averageGranted), "—"]]),
          ...PAR_LEVELS.map(({ label, delay, norm }, i) => [
            `${label} (${delay})`,
            formatPar(total.par[i], i),
            `<\u00a0${formatPercent(norm)}`,
          ]),
        ],
      },
      {
        title: "Encours par ancienneté du retard",
        columns: ["Retard", "Prêts", "Encours", "Part de l'encours"],
        rows: [
          ...DELAY_BANDS.map((label, i) => bandRow(label, total.bands[i])),
          ...(total.unknown.loans > 0 ? [bandRow("Non renseigné", total.unknown)] : []),
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Répartition du risque
// ---------------------------------------------------------------------------

/** Groupes assez grands pour être comparés, du PAR 30 le plus élevé au plus bas. */
const comparableGroups = ({ groups }: Portfolio) =>
  groups
    .filter((g) => g.label !== MISSING_LABEL && g.loans >= MIN_COMPARABLE_LOANS)
    .sort((a, b) => b.par[0] - a.par[0]);

function describeBreakdown(portfolio: Portfolio): string {
  const { total, groups } = portfolio;
  if (atRisk(total) === 0) return "Aucun prêt n'a 30 jours de retard ou plus.";
  const comparable = comparableGroups(portfolio);
  const small = groups.filter((g) => g.label !== MISSING_LABEL).length - comparable.length;
  const setAside =
    small > 0
      ? ` ${plural(small, "groupe de moins", "groupes de moins")} de ${MIN_COMPARABLE_LOANS} prêts actifs ` +
        `${small > 1 ? "sont laissés" : "est laissé"} de côté : un seul impayé y change beaucoup le PAR.`
      : "";
  if (comparable.length < 2) return `Trop peu de prêts par groupe pour les comparer.${setAside}`;

  const worst = comparable[0];
  const best = comparable[comparable.length - 1];
  const above = comparable.filter((g) => !meetsNorm(g.par[0], 0)).length;
  const counted =
    above === 0
      ? "Aucun groupe comparé n'atteint"
      : above === comparable.length
        ? "Tous les groupes comparés atteignent ou dépassent"
        : `${above} des ${comparable.length} groupes comparés ${above > 1 ? "atteignent ou dépassent" : "atteint ou dépasse"}`;
  const scope = small > 0 ? `Parmi les groupes d'au moins ${MIN_COMPARABLE_LOANS} prêts, ` : "";
  return (
    `${scope}« ${worst.label} » a le PAR 30 le plus élevé (${formatPar(worst.par[0], 0)}) ` +
    `et « ${best.label} » le plus bas (${formatPar(best.par[0], 0)}). ` +
    `« ${worst.label} » porte ${share(atRisk(worst), atRisk(total))} de l'encours à risque ` +
    `pour ${share(worst.outstanding, total.outstanding)} de l'encours total. ` +
    `${counted} ` +
    `${formatPercent(PAR_LEVELS[0].norm)}, la norme fixée pour l'institution entière.${setAside}`
  );
}

const RISKY_BANDS = DELAY_BANDS.slice(FIRST_RISKY_BAND);

const riskChart = (title: string, groups: Slice[]) =>
  riskFigure(
    title,
    groups.map((g) => ({
      label: g.label,
      shares: RISKY_BANDS.map(
        (_, i) => (100 * g.bands[FIRST_RISKY_BAND + i].outstanding) / g.outstanding
      ),
      // Un PAR élevé sur quelques prêts ne se lit pas comme les autres.
      total:
        formatPar(g.par[0], 0) +
        (g.loans < MIN_COMPARABLE_LOANS ? ` (${plural(g.loans, "prêt")})` : ""),
    })),
    RISKY_BANDS,
    PAR_LEVELS[0].norm
  );

/** PAR de chaque agence, agent, produit… ; `label` nomme la répartition en toutes lettres. */
export function breakdownSection(
  portfolio: Portfolio,
  { name, label }: { name: string; label: string },
  variables: string[]
): ReportSection {
  const { total, groups } = portfolio;
  const showAverage = total.averageGranted !== null;
  const row = (slice: Slice) => [
    slice.label,
    formatCount(slice.loans),
    formatCount(slice.outstanding),
    ...slice.par.map(formatPar),
    atRisk(total) > 0 ? share(atRisk(slice), atRisk(total)) : "—",
    ...(showAverage
      ? [slice.averageGranted === null ? "—" : formatCount(slice.averageGranted)]
      : []),
  ];
  return {
    id: `portfolio:${name}`,
    kind: "portfolio",
    variables: [...variables, name],
    title: `Portefeuille à risque par ${label}`,
    subtitle:
      `${plural(groups.length, "groupe")} — ${plural(total.loans, "prêt actif", "prêts actifs")}` +
      (label === name ? "" : ` — colonne ${name}`),
    interpretation: describeBreakdown(portfolio),
    figures: [riskChart(`PAR 30 par ${label}, selon l'ancienneté du retard`, groups)],
    tables: [
      {
        title: `Détail par ${label}`,
        columns: [
          label,
          "Prêts",
          "Encours",
          ...PAR_LEVELS.map((l) => l.label),
          "Part du risque",
          ...(showAverage ? ["Prêt moyen"] : []),
        ],
        // Le total d'abord : le rapport n'imprime que les premières lignes d'un long tableau.
        rows: [row(total), ...groups.map(row)],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Synthèse d'une page
// ---------------------------------------------------------------------------

/** Plus gros prêts à risque dont la synthèse donne le poids. */
const LARGEST_RISKS = 10;
/** Au-delà, le graphique ne laisserait plus tenir la synthèse sur une page. */
const MAX_SYNTHESIS_BARS = 8;

const WOMEN = /^(f|fem|femmes?|feminin|female)$/;
const plainLabel = (label: string) =>
  label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function headline(total: Slice): string {
  if (atRisk(total) === 0) {
    return "Aucun prêt n'a 30 jours de retard ou plus : les trois normes de la BCEAO sont respectées.";
  }
  const value = (l: { label: string; i: number; norm: number }) =>
    `le ${l.label} (${formatPar(total.par[l.i], l.i)}, au lieu de moins de ${formatPercent(l.norm)})`;
  const broken = levelsWhere(false, total);
  const met = levelsWhere(true, total);
  if (broken.length === 0) {
    return (
      `Les trois normes de la BCEAO sont respectées : le PAR 30 est de ${formatPar(total.par[0], 0)}, ` +
      `pour une norme de moins de ${formatPercent(PAR_LEVELS[0].norm)}.`
    );
  }
  const kept = met.length > 0 ? ` Elle est respectée pour ${listed(met.map((l) => `le ${l.label}`))}.` : "";
  return `La norme de la BCEAO est dépassée pour ${listed(broken.map(value))}.${kept}`;
}

/** Ce que la direction peut en tirer : chemin vers la norme, prêts qui pèsent, retards à venir, clientèle. */
function pointsToWatch({ total, riskyLoans }: Portfolio, bySex: Portfolio | null): string[] {
  const points: string[] = [];
  const excess = levelsWhere(false, total).map(({ i, delay, norm }) => ({
    delay,
    amount: Math.floor(sumFrom(total, FIRST_RISKY_BAND + i) - (norm / 100) * total.outstanding),
  }));
  if (excess.length > 0) {
    points.push(
      "À encours total constant, revenir sous la norme demande de régulariser plus de " +
        listed(excess.map(({ delay, amount }) => `${formatCount(amount)} d'encours en retard de ${delay}`)) +
        "."
    );
  } else if (total.outstanding > 0) {
    const { norm } = PAR_LEVELS[0];
    const margin = Math.ceil((norm / 100) * total.outstanding - atRisk(total));
    points.push(
      `Le PAR 30 atteindrait ${formatPercent(norm)} si ${formatCount(margin)} d'encours de plus ` +
        "prenaient 30 jours de retard."
    );
  }
  if (riskyLoans.length > LARGEST_RISKS) {
    const largest = riskyLoans.slice(0, LARGEST_RISKS).reduce((a, b) => a + b, 0);
    points.push(
      `Sur ${formatCount(riskyLoans.length)} prêts en retard de 30 jours ou plus, les ${LARGEST_RISKS} plus gros ` +
        `portent ${share(largest, atRisk(total))} de l'encours à risque.`
    );
  } else if (riskyLoans.length > 0) {
    points.push(`Tout l'encours à risque tient à ${plural(riskyLoans.length, "prêt")}.`);
  }
  const early = total.bands[FIRST_RISKY_BAND - 1];
  if (early.loans > 0) {
    const several = early.loans > 1;
    points.push(
      `${plural(early.loans, "prêt a", "prêts ont")} moins de 30 jours de retard ` +
        `(${share(early.outstanding, total.outstanding)} de l'encours). ` +
        `${several ? "S'ils n'étaient pas régularisés" : "S'il n'était pas régularisé"}, le PAR 30 passerait à ` +
        `${share(atRisk(total) + early.outstanding, total.outstanding)}.`
    );
  }
  const known = bySex?.groups.filter((g) => g.label !== MISSING_LABEL) ?? [];
  const women = known.find((g) => WOMEN.test(plainLabel(g.label)));
  if (women) {
    const all = (value: (g: Slice) => number) => known.reduce((sum, g) => sum + value(g), 0);
    points.push(
      `Les femmes détiennent ${share(women.loans, all((g) => g.loans))} des prêts actifs ` +
        `et ${share(women.outstanding, all((g) => g.outstanding))} de l'encours.`
    );
  }
  return points;
}

/** Page d'ouverture du rapport type : tout ce qu'il faut lire si l'on n'en lit qu'une. */
export function synthesisSection(
  portfolio: Portfolio,
  breakdowns: { name: string; label: string; portfolio: Portfolio }[],
  variables: string[]
): ReportSection {
  const { total } = portfolio;
  const comparable = breakdowns
    .map((b) => ({ ...b, groups: comparableGroups(b.portfolio) }))
    .filter((b) => b.groups.length >= 2);
  const hasRisk = atRisk(total) > 0;

  let figure: Figure = delayChart(total);
  if (hasRisk && comparable.length > 0) {
    const { label, groups } = comparable[0];
    const shown = groups.slice(0, MAX_SYNTHESIS_BARS);
    const cut = groups.length > shown.length ? ` — les ${shown.length} plus élevés sur ${groups.length}` : "";
    figure = riskChart(`PAR 30 par ${label}, selon l'ancienneté du retard${cut}`, shown);
    figure.printHeight = shown.length * 24 + 110;
  } else {
    figure.printHeight = 240;
  }

  return {
    id: "synthesis",
    kind: "synthesis",
    variables: [...variables, ...breakdowns.map((b) => b.name)],
    title: "Synthèse",
    subtitle: describeCounts(portfolio),
    interpretation: headline(total),
    synthesis: {
      indicators: [
        {
          label: "Encours brut",
          value: formatCount(total.outstanding),
          note: plural(total.loans, "prêt actif", "prêts actifs"),
          met: null,
        },
        ...(total.averageGranted === null
          ? []
          : [
              {
                label: "Prêt moyen",
                value: formatCount(total.averageGranted),
                note: "montant accordé",
                met: null,
              },
            ]),
        ...PAR_LEVELS.map(({ label, norm }, i) => ({
          label,
          value: formatPar(total.par[i], i),
          note: `norme : <\u00a0${formatPercent(norm)}`,
          met: meetsNorm(total.par[i], i),
        })),
      ],
      points: pointsToWatch(
        portfolio,
        breakdowns.find((b) => b.label === "sexe")?.portfolio ?? null
      ),
      notes: notices(portfolio),
    },
    figures: [figure],
    tables:
      hasRisk && comparable.length > 0
        ? [
            {
              title: `Où le risque est le plus élevé, parmi les groupes d'au moins ${MIN_COMPARABLE_LOANS} prêts actifs`,
              columns: ["Répartition", "Groupe", "PAR 30", "Part du risque", "Part de l'encours"],
              rows: comparable.map(({ label, groups: [worst] }) => [
                label[0].toUpperCase() + label.slice(1),
                shorten(worst.label),
                formatPar(worst.par[0], 0),
                share(atRisk(worst), atRisk(total)),
                share(worst.outstanding, total.outstanding),
              ]),
            },
          ]
        : [],
  };
}

/**
 * Rapport type : synthèse, qualité du portefeuille, puis risque par agence, agent,
 * produit… Null si l'encours ou le retard manque, ou sans aucun prêt actif.
 */
export function standardReport(
  dataset: Dataset,
  { outstanding, daysLate, granted }: PortfolioColumns
): ReportSection[] | null {
  if (!outstanding || !daysLate) return null;
  const used = { outstanding, daysLate, granted };
  const portfolio = buildPortfolio(dataset, used, null);
  if (portfolio.total.loans === 0) return null;
  const variables = [outstanding, daysLate, granted].filter((name) => name !== null);
  const breakdowns = standardDimensions(dataset, used).map(({ name, label }) => ({
    name,
    label,
    portfolio: buildPortfolio(dataset, used, name),
  }));
  return [
    synthesisSection(portfolio, breakdowns, variables),
    qualitySection(portfolio, variables),
    ...breakdowns.map((b) => breakdownSection(b.portfolio, b, variables)),
  ];
}
