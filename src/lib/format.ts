/** Mise en forme française des nombres, partagée par l'écran et le rapport PDF. */

const count = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const amount = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const measure = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 4 });
const tiny = new Intl.NumberFormat("fr-FR", { maximumSignificantDigits: 3 });
const percent = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const pvalue = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });
const exact = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 6 });
const day = new Intl.DateTimeFormat("fr-FR");

/** Intl sépare les milliers d'une espace fine, presque invisible ici, et arrondit −0,00001 à « -0 ». */
const tidy = (s: string) => (s === "-0" ? "0" : s.replace(/\u202f/g, "\u00a0"));

type Maybe = number | null | undefined;
const isNumber = (v: Maybe): v is number => typeof v === "number" && Number.isFinite(v);

/** Effectif : 12 345. */
export function formatCount(n: number): string {
  return tidy(count.format(n));
}

/** Valeur d'une cellule du fichier, restituée sans arrondi visible. */
export function formatExact(v: number): string {
  return tidy(exact.format(v));
}

/** Mesure, avec une précision adaptée à sa grandeur : 1 234 567,89 ou 12,3457 ou 0,0000123. */
export function formatNumber(v: Maybe): string {
  if (!isNumber(v)) return "—";
  const size = Math.abs(v);
  const format = size >= 1000 ? amount : size >= 0.001 || size === 0 ? measure : tiny;
  return tidy(format.format(v));
}

/** Coefficient sans unité (r, R², V de Cramér…) : 4 décimales, ou 2 dans une case de matrice. */
export function formatCoefficient(v: Maybe, digits: 2 | 4 = 4): string {
  return isNumber(v) ? tidy((digits === 2 ? amount : measure).format(v)) : "—";
}

/** Part exprimée de 0 à 100 : 12,5 %. Une part infime n'est pas présentée comme nulle. */
export function formatPercent(v: Maybe): string {
  if (!isNumber(v)) return "—";
  if (v > 0 && v < 0.05) return "<\u00a00,1\u00a0%";
  return `${percent.format(v)}\u00a0%`;
}

/** p-value seule, pour une cellule de tableau. */
export function formatP(p: Maybe): string {
  if (!isNumber(p)) return "—";
  if (p < 0.001) return "<\u00a00,001";
  // Près du seuil de 5 %, trois décimales ne disent plus de quel côté on se trouve.
  return (p > 0.0495 && p < 0.0505 ? measure : pvalue).format(p);
}

/** p-value dans une phrase : « p = 0,032 » ou « p < 0,001 ». */
export function formatPEquals(p: Maybe): string {
  const text = formatP(p);
  return text.startsWith("<") ? `p\u00a0${text}` : `p\u00a0=\u00a0${text}`;
}

/** Intervalle de confiance : [1,2 ; 3,4]. */
export function formatInterval(bounds: readonly [Maybe, Maybe] | null | undefined): string {
  return bounds ? `[${formatNumber(bounds[0])}\u00a0; ${formatNumber(bounds[1])}]` : "—";
}

/** Statistique d'un test et ses degrés de liberté : « F = 5,1, ddl = 2 ; 117 ». */
export function formatStatistic(
  label: string,
  { statistic, df }: { statistic: number | null; df: number[] | null }
): string {
  const value = statistic === null ? "infini" : formatNumber(statistic);
  return `${label} = ${value}${df ? `, ddl = ${df.map(formatNumber).join("\u00a0; ")}` : ""}`;
}

/** Jour : 31/12/2024. */
export function formatDay(d: Date): string {
  return day.format(d);
}

/** « 1 ligne », « 12 lignes » — le pluriel français commence à 2. */
export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatCount(n)} ${n >= 2 ? pluralForm : singular}`;
}

/** Espaces insécables : ni guillemet, ni deux-points, ni « = » seuls au bout d'une ligne. */
export function nonBreaking(text: string): string {
  return text
    .replace(/« /g, "«\u00a0")
    .replace(/ (?=[»:;!?])/g, "\u00a0")
    .replace(/ ([=<]) /g, "\u00a0$1\u00a0");
}
