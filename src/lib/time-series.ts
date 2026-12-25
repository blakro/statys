/**
 * Regroupement de dates en périodes, côté navigateur : seules des valeurs
 * agrégées par période sont ensuite envoyées au moteur.
 */

import { Dataset } from "./dataset";
import { convertCell } from "./detect";
import { formatDay } from "./format";
import { quantile } from "./numbers";

/** Du plus fin au plus large. */
export const PERIOD_UNITS = ["day", "week", "month", "quarter", "year"] as const;
export type PeriodUnit = (typeof PERIOD_UNITS)[number];

export const PERIOD_LABELS: Record<PeriodUnit, string> = {
  day: "Jour",
  week: "Semaine",
  month: "Mois",
  quarter: "Trimestre",
  year: "Année",
};

/** Dans une phrase : « 12 par mois ». */
export const PER_PERIOD: Record<PeriodUnit, string> = {
  day: "jour",
  week: "semaine",
  month: "mois",
  quarter: "trimestre",
  year: "an",
};

/** Au-delà, ni le graphique ni le tableau ne se lisent : il faut une période plus large. */
export const MAX_PERIODS = 400;

/**
 * Années retenues. Les logiciels de gestion notent « jamais » 31/12/9999 et
 * « inconnu » 01/01/1900 : une seule de ces dates étirerait l'axe sur des siècles.
 */
const FIRST_YEAR = 1901;
const LAST_YEAR = 2099;

export interface DateColumn {
  /** Alignées sur les lignes du fichier ; null = absente, illisible ou invraisemblable. */
  dates: (Date | null)[];
  known: number;
  missing: number;
  implausible: number;
  range: [Date, Date] | null;
}

export function dateColumn(dataset: Dataset, name: string): DateColumn {
  const index = dataset.columns.findIndex((c) => c.name === name);
  let missing = 0;
  let implausible = 0;
  let first: Date | null = null;
  let last: Date | null = null;
  const dates = dataset.rows.map((row) => {
    const date = convertCell(row[index] ?? null, "date");
    if (!(date instanceof Date)) {
      missing++;
      return null;
    }
    const year = date.getFullYear();
    if (year < FIRST_YEAR || year > LAST_YEAR) {
      implausible++;
      return null;
    }
    if (!first || date < first) first = date;
    if (!last || date > last) last = date;
    return date;
  });
  return {
    dates,
    known: dates.length - missing - implausible,
    missing,
    implausible,
    range: first && last ? [first, last] : null,
  };
}

/** Premier jour de la période qui contient `date`, à minuit heure locale. */
export function periodStart(date: Date, unit: PeriodUnit): Date {
  const [year, month, day] = [date.getFullYear(), date.getMonth(), date.getDate()];
  switch (unit) {
    case "day":
      return new Date(year, month, day);
    case "week": // du lundi au dimanche
      return new Date(year, month, day - ((date.getDay() + 6) % 7));
    case "month":
      return new Date(year, month, 1);
    case "quarter":
      return new Date(year, month - (month % 3), 1);
    case "year":
      return new Date(year, 0, 1);
  }
}

/** Par le calendrier et non par ajout d'heures : un changement d'heure décalerait les jours. */
function nextStart(start: Date, unit: PeriodUnit): Date {
  const [year, month, day] = [start.getFullYear(), start.getMonth(), start.getDate()];
  switch (unit) {
    case "day":
      return new Date(year, month, day + 1);
    case "week":
      return new Date(year, month, day + 7);
    case "month":
      return new Date(year, month + 1, 1);
    case "quarter":
      return new Date(year, month + 3, 1);
    case "year":
      return new Date(year + 1, 0, 1);
  }
}

const monthYear = new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric" });

function periodLabel(start: Date, unit: PeriodUnit): string {
  switch (unit) {
    case "day":
      return formatDay(start);
    case "week":
      return `sem. du ${formatDay(start)}`;
    case "month":
      return monthYear.format(start);
    case "quarter":
      return `T${start.getMonth() / 3 + 1} ${start.getFullYear()}`;
    case "year":
      return String(start.getFullYear());
  }
}

/** Périodes consécutives, y compris celles où rien ne s'est passé. */
export interface Timeline {
  unit: PeriodUnit;
  starts: Date[];
  labels: string[];
}

/** Découpages possibles entre deux dates, du plus fin au plus large. */
export function timelines([first, last]: [Date, Date], maxPeriods = MAX_PERIODS): Timeline[] {
  return PERIOD_UNITS.flatMap((unit) => {
    const starts: Date[] = [];
    let start = periodStart(first, unit);
    while (start <= last && starts.length <= maxPeriods) {
      starts.push(start);
      start = nextStart(start, unit);
    }
    if (starts.length < 2 || starts.length > maxPeriods) return [];
    return [{ unit, starts, labels: starts.map((s) => periodLabel(s, unit)) }];
  });
}

/** Découpage proposé d'emblée : le plus fin qui reste sous `target` périodes. */
export function defaultTimeline(options: Timeline[], target: number): Timeline | undefined {
  return options.find((t) => t.starts.length <= target) ?? options.at(-1);
}

/** Rang de la période de chaque date ; null pour une date absente. */
export function periodRanks(dates: (Date | null)[], { unit, starts }: Timeline): (number | null)[] {
  const ranks = new Map(starts.map((start, i) => [start.getTime(), i]));
  return dates.map((date) => (date ? (ranks.get(periodStart(date, unit).getTime()) ?? null) : null));
}

export interface PeriodSummary {
  count: number;
  sum: number;
  /** null quand la période n'a aucune valeur. */
  mean: number | null;
  median: number | null;
}

/**
 * Résume chaque période. Sans `values`, seul l'effectif a un sens ; avec, une
 * ligne ne compte que si la date et la valeur sont toutes deux connues.
 */
export function summarizePeriods(
  dates: (Date | null)[],
  timeline: Timeline,
  values?: (number | null)[]
): PeriodSummary[] {
  const groups: number[][] = timeline.starts.map(() => []);
  periodRanks(dates, timeline).forEach((rank, row) => {
    const value = values ? values[row] : 1;
    if (rank !== null && value !== null) groups[rank].push(value);
  });
  return groups.map((group) => {
    const sum = group.reduce((a, b) => a + b, 0);
    const empty = group.length === 0;
    return {
      count: group.length,
      sum,
      mean: empty ? null : sum / group.length,
      median: empty ? null : quantile(Float64Array.from(group).sort(), 0.5),
    };
  });
}

const DAY = 86_400_000;
/** Jours écoulés depuis 1970, indépendants du fuseau et des changements d'heure. */
const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;

/** Nombre de jours calendaires de `from` à `to`, négatif si `to` précède. */
export function daysBetween(from: Date, to: Date): number {
  return dayNumber(to) - dayNumber(from);
}

/**
 * Délai entre deux dates d'une même ligne, en jours. Le sens retenu est celui
 * qui donne le plus souvent un délai positif, quel que soit l'ordre de saisie.
 */
export function delays(
  a: (Date | null)[],
  b: (Date | null)[]
): { days: (number | null)[]; reversed: boolean; negative: number } {
  const days = a.map((from, i) => {
    const to = b[i];
    return from && to ? daysBetween(from, to) : null;
  });
  const count = (sign: number) => days.filter((d) => d !== null && Math.sign(d) === sign).length;
  const [before, after] = [count(-1), count(1)];
  const reversed = before > after;
  return {
    days: reversed ? days.map((d) => (d === null ? null : 0 - d)) : days,
    reversed,
    negative: Math.min(before, after),
  };
}

/**
 * Première et dernière périodes que les dates ne couvrent qu'en partie : leur
 * effectif et leur somme sont peut-être plus bas pour cette seule raison.
 */
export function partialPeriods([first, last]: [Date, Date], { unit, starts, labels }: Timeline): string[] {
  const lastStart = starts[starts.length - 1];
  const length = daysBetween(lastStart, nextStart(lastStart, unit));
  const uncovered = (days: number) => days / length > 0.2;
  return [
    ...(uncovered(daysBetween(starts[0], first))
      ? [`${labels[0]} (à partir du ${formatDay(first)})`]
      : []),
    ...(uncovered(length - 1 - daysBetween(lastStart, last))
      ? [`${labels[labels.length - 1]} (jusqu'au ${formatDay(last)})`]
      : []),
  ];
}
