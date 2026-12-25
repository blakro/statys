/**
 * Qualité d'un portefeuille de prêts : portefeuille à risque (PAR) et encours par
 * tranche de retard. Tout est calculé côté navigateur, aucune ligne n'est envoyée.
 */

import { ColumnMeta, Dataset, isMissing } from "./dataset";
import { categoricalLabel, numericColumn } from "./detect";
import { formatPercent } from "./format";
import { computeQuality } from "./quality";
import { MISSING_LABEL } from "./univariate-prep";

/**
 * Normes de la BCEAO pour le « portefeuille classé à risque », en % de l'encours
 * brut : le PAR doit rester strictement en dessous. Source : annexe de
 * l'instruction n° 020-12-2010, qui compte les 30e et 90e jours mais pas le 180e.
 */
export const PAR_LEVELS = [
  { label: "PAR 30", delay: "30 jours ou plus", norm: 5 },
  { label: "PAR 90", delay: "90 jours ou plus", norm: 3 },
  { label: "PAR 180", delay: "plus de 180 jours", norm: 2 },
] as const;

/** Tranches de retard. Le PAR 30 cumule les trois dernières, le PAR 90 les deux dernières. */
export const DELAY_BANDS = [
  "À jour",
  "Moins de 30 jours",
  "30 à 89 jours",
  "90 à 180 jours",
  "Plus de 180 jours",
] as const;
/** Première tranche comptée dans le PAR 30. */
export const FIRST_RISKY_BAND = 2;

/** Au-delà de dix ans, la colonne choisie contient sans doute autre chose que des jours. */
const MAX_PLAUSIBLE_DAYS = 3650;
/** Au-delà, une répartition ne se lit plus. */
const MAX_GROUPS = 40;
/** Nombre de prêts à partir duquel un encours égal à la somme des autres ne doit rien au hasard. */
const MIN_LOANS_BEFORE_TOTAL = 10;
/** Sous cet effectif, un seul impayé suffit à faire bondir le PAR d'un groupe. */
export const MIN_COMPARABLE_LOANS = 30;

export type PortfolioRole = "outstanding" | "daysLate" | "granted";
/** Colonne du fichier qui tient chaque rôle ; null = aucune. */
export type PortfolioColumns = Record<PortfolioRole, string | null>;

const plain = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Ce que les logiciels de microfinance écrivent en tête de ces colonnes. */
const ROLE_PATTERNS: Record<PortfolioRole, { match: RegExp; not: RegExp }> = {
  outstanding: {
    match: /\bencours\b|\bcrd\b|(capital|montant|solde|principal) restant|restant du|solde (du )?(pret|credit)/,
    not: /epargne|depot|impaye|retard|souffrance|provision|\bnb\b|nombre/,
  },
  daysLate: {
    match: /\b(jours?|jrs?|nbj|j)\b.*\b(retard|impayes?)\b|\b(retard|impayes?)\b.*\b(jours?|jrs?|j)\b/,
    not: /montant|fcfa|xof|capital|interet|penalite/,
  },
  granted: {
    match: /\b(montant|capital|pret|credit)\b.*\b(octroye|accorde|decaisse|debourse|initial|pret)\b/,
    not: /impaye|retard|restant|encours|date|\bnb\b|nombre/,
  },
};

const numericNames = (dataset: Dataset) =>
  dataset.columns.filter((c) => c.type === "numeric").map((c) => c.name);

/**
 * Colonnes à utiliser : celles que l'utilisateur a choisies, tant qu'elles
 * existent et sont numériques ; sinon celles que leur nom désigne.
 */
export function resolveColumns(
  dataset: Dataset,
  chosen: Partial<PortfolioColumns>
): PortfolioColumns {
  const available = numericNames(dataset);
  const isValid = (name: string | null | undefined) =>
    name === null || (name !== undefined && available.includes(name));
  const roles = Object.keys(ROLE_PATTERNS) as PortfolioRole[];
  const taken = new Set(roles.map((role) => chosen[role]).filter(Boolean));
  const resolve = (role: PortfolioRole): string | null => {
    const choice = chosen[role];
    if (choice !== undefined && isValid(choice)) return choice;
    const { match, not } = ROLE_PATTERNS[role];
    const guess = available.find((name) => {
      const text = plain(name);
      return !taken.has(name) && match.test(text) && !not.test(text);
    });
    if (guess) taken.add(guess);
    return guess ?? null;
  };
  return {
    outstanding: resolve("outstanding"),
    daysLate: resolve("daysLate"),
    granted: resolve("granted"),
  };
}

/** Colonnes selon lesquelles répartir le portefeuille : agence, agent, produit, sexe, cycle… */
export function dimensions(dataset: Dataset, used: PortfolioColumns): ColumnMeta[] {
  const taken = new Set(Object.values(used));
  const { columns } = computeQuality(dataset);
  return dataset.columns.filter(
    ({ name, type }, i) =>
      type !== "date" &&
      !taken.has(name) &&
      columns[i].distinct >= 2 &&
      columns[i].distinct <= MAX_GROUPS
  );
}

/** Répartitions qu'une institution de microfinance suit d'habitude, dans l'ordre du rapport type. */
const STANDARD_DIMENSIONS: { label: string; match: RegExp }[] = [
  { label: "agence", match: /\b(agence|caisse|guichet|succursale|antenne|point de service)s?\b/ },
  {
    label: "agent de crédit",
    match: /\b(agent|gestionnaire|conseiller|charge (de|du) (pret|credit|clientele|portefeuille))s?\b/,
  },
  { label: "produit", match: /\bproduits?\b/ },
  { label: "type de prêt", match: /\b(type|nature|categorie) (de |du |d )?(pret|credit)s?\b/ },
  { label: "sexe", match: /\b(sexe|genre)\b/ },
  { label: "cycle", match: /\bcycles?\b/ },
];

/** Colonnes tenant une répartition habituelle ; à défaut, la répartition proposée d'abord. */
export function standardDimensions(
  dataset: Dataset,
  used: PortfolioColumns
): { name: string; label: string }[] {
  const candidates = dimensions(dataset, used);
  const taken = new Set<string>();
  const found = STANDARD_DIMENSIONS.flatMap(({ label, match }) => {
    const column = candidates.find((c) => !taken.has(c.name) && match.test(plain(c.name)));
    if (!column) return [];
    taken.add(column.name);
    return [{ name: column.name, label }];
  });
  if (found.length > 0) return found;
  const fallback = defaultDimension(candidates);
  return fallback === null ? [] : [{ name: fallback, label: fallback }];
}

/** Répartition proposée d'abord : l'agence si une colonne en porte le nom. */
export function defaultDimension(candidates: ColumnMeta[]): string | null {
  const byAgency = candidates.find((c) => STANDARD_DIMENSIONS[0].match.test(plain(c.name)));
  return (byAgency ?? candidates.find((c) => c.type === "categorical") ?? candidates[0])?.name ?? null;
}

/** Prêts d'un groupe, ou du portefeuille entier. */
export interface Slice {
  label: string;
  /** Prêts actifs : ceux dont l'encours est positif. */
  loans: number;
  outstanding: number;
  /** Une entrée par tranche de `DELAY_BANDS`. */
  bands: { loans: number; outstanding: number }[];
  /** Prêts dont le retard n'est pas renseigné : dans l'encours, mais dans aucune tranche. */
  unknown: { loans: number; outstanding: number };
  /** PAR 30, 90 et 180, en % de l'encours brut. */
  par: number[];
  /** Montant moyen accordé ; null si la colonne manque ou est vide. */
  averageGranted: number | null;
}

export interface Portfolio {
  total: Slice;
  /** Par PAR 30 décroissant, ou dans l'ordre des valeurs si la répartition est numérique (cycle). */
  groups: Slice[];
  /** Encours de chaque prêt en retard de 30 jours ou plus, du plus gros au plus petit. */
  riskyLoans: number[];
  /** Lignes écartées, faute d'un encours positif. */
  skipped: { settled: number; negative: number; missing: number };
  /** Une ligne « TOTAL » du fichier a été écartée. */
  hasTotalRow: boolean;
  /** Prêts dont le retard dépasse dix ans. */
  implausibleDelays: number;
}

function bandOf(days: number): number {
  if (days <= 0) return 0;
  if (days < 30) return 1;
  if (days < 90) return 2;
  return days <= 180 ? 3 : 4;
}

class Accumulator {
  private bands = DELAY_BANDS.map(() => ({ loans: 0, outstanding: 0 }));
  private unknown = { loans: 0, outstanding: 0 };
  private granted = { sum: 0, count: 0 };

  add(outstanding: number, days: number | null, granted: number | null) {
    const band = days === null ? this.unknown : this.bands[bandOf(days)];
    band.loans++;
    band.outstanding += outstanding;
    if (granted !== null) {
      this.granted.sum += granted;
      this.granted.count++;
    }
  }

  slice(label: string): Slice {
    const { bands, unknown, granted } = this;
    const all = [...bands, unknown];
    const outstanding = all.reduce((sum, b) => sum + b.outstanding, 0);
    const from = (first: number) =>
      bands.slice(first).reduce((sum, b) => sum + b.outstanding, 0);
    return {
      label,
      loans: all.reduce((sum, b) => sum + b.loans, 0),
      outstanding,
      bands,
      unknown,
      par: PAR_LEVELS.map((_, i) =>
        outstanding > 0 ? (100 * from(FIRST_RISKY_BAND + i)) / outstanding : 0
      ),
      averageGranted: granted.count > 0 ? granted.sum / granted.count : null,
    };
  }
}

/**
 * Rang de la ligne « TOTAL » qui clôt beaucoup d'exports : son encours est la somme
 * de tous les autres. La compter doublerait l'encours et diviserait le PAR par deux.
 */
function findTotalRow(outstanding: (number | null)[]): number {
  let sum = 0;
  let loans = 0;
  let largest = -1;
  outstanding.forEach((amount, i) => {
    if (amount === null || amount <= 0) return;
    sum += amount;
    loans++;
    if (largest < 0 || amount > outstanding[largest]!) largest = i;
  });
  if (loans <= MIN_LOANS_BEFORE_TOTAL) return -1;
  const total = outstanding[largest]!;
  // Une unité près : le total d'un export est parfois arrondi.
  return Math.abs(sum - 2 * total) <= 1 ? largest : -1;
}

/** Calcule le PAR du portefeuille, et celui de chaque groupe si `dimension` est donnée. */
export function buildPortfolio(
  dataset: Dataset,
  used: { outstanding: string; daysLate: string; granted: string | null },
  dimension: string | null
): Portfolio {
  const indexOf = (name: string) => dataset.columns.findIndex((c) => c.name === name);
  const read = (name: string) =>
    numericColumn(dataset.rows, indexOf(name), dataset.columns[indexOf(name)].numberFormat);
  const outstanding = read(used.outstanding);
  const daysLate = read(used.daysLate);
  const granted = used.granted === null ? null : read(used.granted);
  const groupIndex = dimension === null ? -1 : indexOf(dimension);

  const total = new Accumulator();
  const groups = new Map<string, Accumulator>();
  const skipped = { settled: 0, negative: 0, missing: 0 };
  const riskyLoans: number[] = [];
  let implausibleDelays = 0;
  const totalRow = findTotalRow(outstanding);

  dataset.rows.forEach((row, i) => {
    if (i === totalRow) return;
    const amount = outstanding[i];
    if (amount === null) skipped.missing++;
    else if (amount === 0) skipped.settled++;
    else if (amount < 0) skipped.negative++;
    if (amount === null || amount <= 0) return;

    const days = daysLate[i];
    if (days !== null && days > MAX_PLAUSIBLE_DAYS) implausibleDelays++;
    if (days !== null && bandOf(days) >= FIRST_RISKY_BAND) riskyLoans.push(amount);
    total.add(amount, days, granted?.[i] ?? null);
    if (groupIndex < 0) return;
    const cell = row[groupIndex] ?? null;
    const label = cell === null || isMissing(cell) ? MISSING_LABEL : categoricalLabel(cell);
    let group = groups.get(label);
    if (!group) groups.set(label, (group = new Accumulator()));
    group.add(amount, days, granted?.[i] ?? null);
  });

  const isOrdered = groupIndex >= 0 && dataset.columns[groupIndex].type === "numeric";
  const compare = isOrdered
    ? (a: Slice, b: Slice) => a.label.localeCompare(b.label, "fr", { numeric: true })
    : (a: Slice, b: Slice) => b.par[0] - a.par[0] || b.outstanding - a.outstanding;
  return {
    total: total.slice("Ensemble"),
    groups: [...groups].map(([label, group]) => group.slice(label)).sort(compare),
    riskyLoans: riskyLoans.sort((a, b) => b - a),
    skipped,
    hasTotalRow: totalRow >= 0,
    implausibleDelays,
  };
}

/** Un PAR égal à la norme ne la respecte pas : l'instruction demande « moins de 5 % ». */
export const meetsNorm = (par: number, level: number) => par < PAR_LEVELS[level].norm;

const precise = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2 });

/** PAR avec assez de décimales pour qu'un 4,98 % ne s'affiche pas « 5 % », comme la norme. */
export function formatPar(par: number, level: number): string {
  const { norm } = PAR_LEVELS[level];
  if (par === norm || Math.round(par * 10) / 10 !== norm) return formatPercent(par);
  // Arrondi à l'opposé de la norme : 4,998 % s'écrit 4,99 %, et 5,002 % s'écrit 5,01 %.
  const away = par < norm ? Math.floor(par * 100) : Math.ceil(par * 100);
  return `${precise.format(away / 100)}\u00a0%`;
}
