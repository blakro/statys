/**
 * Volume envoyé au moteur statistique. Vercel refuse les requêtes de plus de
 * 4,5 Mo : au-delà du budget, les tests portent sur un échantillon représentatif
 * du fichier, et l'interface le signale.
 */

/** Taille maximale des valeurs d'une requête JSON, avec une marge pour l'enveloppe. */
export const MAX_BODY_CHARS = 4_000_000;

/** Effectif minimal conservé par groupe, pour qu'une modalité rare reste testable. */
const MIN_GROUP_SIZE = 50;

type Column = (number | null)[];

/** Lignes réellement analysées, quand ce ne sont pas toutes celles du fichier. */
export interface Sample {
  used: number;
  total: number;
}

/** Générateur à graine fixe (mulberry32) : la même analyse redonne toujours les mêmes chiffres. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Choisit `size` positions parmi `total` : une au hasard dans chaque tranche
 * égale. Couvre tout le fichier, sans se caler sur un éventuel cycle des lignes
 * (agence A, B, C, A, B, C…) comme le ferait un pas constant.
 */
export function stratifiedIndices(total: number, size: number): number[] {
  if (size >= total) return Array.from({ length: total }, (_, i) => i);
  const random = seededRandom(total);
  return Array.from({ length: size }, (_, i) => {
    const start = Math.floor((i * total) / size);
    const end = Math.floor(((i + 1) * total) / size);
    return start + Math.floor(random() * (end - start));
  });
}

const jsonSize = (columns: Column[]) =>
  columns.reduce((size, column) => size + JSON.stringify(column).length, 0);

/** Réduit des colonnes alignées aux mêmes lignes jusqu'à tenir dans le budget. */
export function fitColumns(
  columns: Column[],
  budget = MAX_BODY_CHARS
): { columns: Column[]; sample: Sample | null } {
  const total = columns[0]?.length ?? 0;
  let used = total;
  let kept = columns;
  for (let size = jsonSize(kept); size > budget; size = jsonSize(kept)) {
    // Marge de 2 % : la longueur des nombres varie d'un tirage à l'autre.
    used = Math.floor((used * budget * 0.98) / size);
    const indices = stratifiedIndices(total, used);
    kept = columns.map((column) => indices.map((i) => column[i]));
  }
  return { columns: kept, sample: used < total ? { used, total } : null };
}

/** Réduit chaque groupe en proportion, sans faire disparaître les modalités rares. */
export function fitGroups(
  groups: Record<string, number[]>,
  budget = MAX_BODY_CHARS
): { groups: Record<string, number[]>; sample: Sample | null } {
  const entries = Object.entries(groups);
  const total = entries.reduce((n, [, values]) => n + values.length, 0);
  const size = jsonSize(entries.map(([, values]) => values));
  if (size <= budget) return { groups, sample: null };

  const share = (budget * 0.95) / size;
  let used = 0;
  const kept = entries.map(([label, values]) => {
    const indices = stratifiedIndices(
      values.length,
      Math.max(MIN_GROUP_SIZE, Math.floor(values.length * share))
    );
    used += indices.length;
    return [label, indices.map((i) => values[i])] as const;
  });
  return { groups: Object.fromEntries(kept), sample: { used, total } };
}
