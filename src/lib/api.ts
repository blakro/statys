/**
 * Client du moteur statistique Python + cache de session.
 *
 * Chaque appel n'envoie que la tranche de données nécessaire (les valeurs de
 * la colonne analysée) ; les résultats sont mis en cache pour la durée de la
 * session afin de ne pas recalculer une analyse déjà exécutée.
 */

import { fitColumns, fitGroups, Sample } from "./sampling";

export interface NumericStats {
  n: number;
  central: {
    sum: number;
    mean: number;
    ci95: [number, number] | null;
    median: number;
    /** null si aucune valeur ne se répète. */
    mode: number | null;
    mode_count: number;
  };
  dispersion: {
    std: number;
    variance: number;
    iqr: number;
    range: number;
    cv: number | null;
  };
  position: {
    min: number;
    max: number;
    q1: number;
    q3: number;
    p10: number;
    p90: number;
    skewness: number | null;
    kurtosis: number | null;
  };
  /** Valeurs au-delà des moustaches de la boîte. */
  outliers: number;
}

export interface NormalityResult {
  test: string;
  reason: string;
  statistic: number;
  pvalue: number;
  alpha: number;
  normal: boolean;
}

export interface QqData {
  theoretical: number[];
  sample: number[];
  slope: number;
  intercept: number;
  r_squared: number;
}

export interface UnivariateNumericResult {
  stats: NumericStats;
  normality: NormalityResult | null;
  qq: QqData | null;
  interpretation: string;
  excluded: number;
}

/** Échec d'un appel au serveur, avec un message destiné à l'utilisateur. */
export class ApiError extends Error {
  constructor(
    message: string,
    /** Faux quand les données elles-mêmes sont en cause : recommencer ne changerait rien. */
    readonly retryable = true
  ) {
    super(message);
  }
}

/** Traduit une réponse en échec. Seuls les refus motivés du moteur (422) sont affichés tels quels. */
async function toApiError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
  const reason = typeof body?.detail === "string" ? body.detail : null;
  switch (res.status) {
    case 401:
      return new ApiError(
        "Votre session a expiré. Reconnectez-vous dans un autre onglet, puis réessayez ici : vos données y sont toujours."
      );
    case 403:
      return new ApiError(reason ?? "Votre rôle ne permet pas cette action.", false);
    case 413:
      return new ApiError("Il y a trop de données à envoyer en une fois.", false);
    case 422:
      return new ApiError(reason ?? "Le moteur statistique a refusé ces données.", false);
    default:
      return new ApiError(
        process.env.NODE_ENV === "development"
          ? `Le serveur a répondu ${res.status}. Vérifiez que l'API Python tourne (npm run dev).`
          : "Le moteur statistique ne répond pas. Réessayez dans quelques instants."
      );
  }
}

async function post(url: string, body: BodyInit, contentType: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": contentType }, body });
  } catch {
    throw new ApiError("Connexion au serveur impossible. Vérifiez votre réseau, puis réessayez.");
  }
  if (!res.ok) throw await toApiError(res);
  return res;
}

const cache = new Map<string, Promise<unknown>>();

/** Un même calcul n'est lancé qu'une fois ; un échec n'est pas retenu, pour pouvoir réessayer. */
function cached<T>(cacheKey: string, compute: () => Promise<T>): Promise<T> {
  const known = cache.get(cacheKey) as Promise<T> | undefined;
  if (known) return known;
  const result = compute();
  cache.set(cacheKey, result);
  result.catch(() => cache.delete(cacheKey));
  return result;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await post(url, JSON.stringify(body), "application/json");
  return (await res.json()) as T;
}

/** Résultat d'un calcul, avec l'échantillon utilisé si le fichier dépassait la limite d'envoi. */
export type Sampled<T> = T & { sample: Sample | null };

/**
 * Analyse univariée d'une variable quantitative. Les valeurs partent en binaire
 * (float64, NaN = manquante) : à 8 octets chacune, les 500 000 lignes d'un
 * fichier tiennent dans une requête et le résultat porte toujours sur toutes.
 */
export function fetchUnivariateNumeric(
  values: (number | null)[],
  cacheKey: string
): Promise<UnivariateNumericResult> {
  return cached(`numeric:${cacheKey}`, async () => {
    const bytes = Float64Array.from(values, (v) => v ?? NaN).buffer;
    const res = await post("/api/py/univariate/numeric", bytes, "application/octet-stream");
    return (await res.json()) as UnivariateNumericResult;
  });
}

// ---------------------------------------------------------------------------
// Analyse bivariée
// ---------------------------------------------------------------------------

export interface CorrelationEntry {
  r: number;
  pvalue: number;
  ci95: [number, number] | null;
}

export interface NumericNumericResult {
  n: number;
  excluded: number;
  pearson: CorrelationEntry;
  spearman: CorrelationEntry;
  kendall: CorrelationEntry;
  regression: { slope: number; intercept: number; r_squared: number };
  interpretation: string;
}

export interface GroupStat {
  label: string;
  n: number;
  mean: number;
  median: number;
  std: number;
  ci95: [number, number];
}

/** Résultat d'un test statistique. */
export interface TestOutcome {
  name: string;
  /** null : statistique infinie (rapport des cotes d'un tableau dont une case est vide). */
  statistic: number | null;
  pvalue: number;
  df: number[] | null;
}

export interface CategoricalNumericResult {
  groups: GroupStat[];
  dropped_groups: string[];
  assumptions: {
    normality: Record<
      string,
      { test: string | null; statistic: number | null; pvalue: number | null; normal: boolean }
    >;
    all_normal: boolean;
    homogeneity: {
      /** Statistique et p-value nulles si aucun groupe n'a de dispersion. */
      levene: { statistic: number | null; pvalue: number | null; homogeneous: boolean };
      bartlett: { statistic: number; pvalue: number; homogeneous: boolean } | null;
    };
    homogeneous: boolean;
  };
  decision: { n_groups: number; path: string[] };
  test: TestOutcome;
  effect_size: { name: string; value: number; magnitude: string };
  /** Au-delà de deux groupes, si le test global est significatif ; de la paire la plus nette à la moins nette. */
  posthoc: {
    method: string;
    /** Ce que compare `difference` : « moyenne » ou « médiane ». */
    measure: string;
    pairs: { a: string; b: string; difference: number; pvalue: number; significant: boolean }[];
  } | null;
  ks: { statistic: number; pvalue: number; different: boolean } | null;
  interpretation: string;
}

export interface CategoricalCategoricalResult {
  test: TestOutcome & {
    statistic_label: string;
    significant: boolean;
    /** Pourquoi ce test a remplacé le Khi-deux habituel. */
    reason: string | null;
  };
  expected: number[][];
  min_expected: number;
  cramer_v: number;
  cramer_v_magnitude: string;
  residuals: number[][];
  interpretation: string;
}

export interface CorrelationMatrixResult {
  variables: string[];
  method: string;
  /** null : corrélation non calculable (variable constante, moins de 3 paires complètes). */
  matrix: (number | null)[][];
  pvalues: (number | null)[][];
}

export function fetchNumericNumeric(
  x: (number | null)[],
  y: (number | null)[],
  cacheKey: string
): Promise<Sampled<NumericNumericResult>> {
  return cached(`nn:${cacheKey}`, async () => {
    const { columns, sample } = fitColumns([x, y]);
    const result = await postJson<NumericNumericResult>("/api/py/bivariate/numeric-numeric", {
      x: columns[0],
      y: columns[1],
    });
    return { ...result, sample };
  });
}

export function fetchCategoricalNumeric(
  groups: Record<string, number[]>,
  includeKs: boolean,
  cacheKey: string
): Promise<Sampled<CategoricalNumericResult>> {
  return cached(`cn:${cacheKey}:${includeKs}`, async () => {
    const fitted = fitGroups(groups);
    const result = await postJson<CategoricalNumericResult>(
      "/api/py/bivariate/categorical-numeric",
      { groups: fitted.groups, include_ks: includeKs }
    );
    return { ...result, sample: fitted.sample };
  });
}

export function fetchCategoricalCategorical(
  observed: number[][],
  rowLabels: string[],
  colLabels: string[],
  cacheKey: string
): Promise<CategoricalCategoricalResult> {
  return cached(`cc:${cacheKey}`, () =>
    postJson("/api/py/bivariate/categorical-categorical", {
      observed,
      row_labels: rowLabels,
      col_labels: colLabels,
    })
  );
}

export function fetchCorrelationMatrix(
  columns: Record<string, (number | null)[]>,
  method: string,
  cacheKey: string
): Promise<Sampled<CorrelationMatrixResult>> {
  return cached(`cm:${cacheKey}:${method}`, async () => {
    const names = Object.keys(columns);
    const fitted = fitColumns(Object.values(columns));
    const result = await postJson<CorrelationMatrixResult>("/api/py/bivariate/correlation-matrix", {
      columns: Object.fromEntries(names.map((name, i) => [name, fitted.columns[i]])),
      method,
    });
    return { ...result, sample: fitted.sample };
  });
}

// ---------------------------------------------------------------------------
// Évolution dans le temps
// ---------------------------------------------------------------------------

export interface TrendResult {
  /** null : trop peu de périodes, ou toutes égales. */
  test: {
    name: string;
    tau: number;
    pvalue: number;
    significant: boolean;
    /** Pente de Sen : variation médiane d'une période à la suivante. */
    slope: number;
    slope_ci95: [number, number];
    intercept: number;
  } | null;
  interpretation: string;
}

/** Tendance d'une grandeur déjà agrégée par période : aucune ligne du fichier n'est envoyée. */
export function fetchTrend(
  series: { measure: string; unit: string; periods: string[]; values: (number | null)[] },
  cacheKey: string
): Promise<TrendResult> {
  return cached(`trend:${cacheKey}`, () => postJson("/api/py/trend", series));
}

// ---------------------------------------------------------------------------
// Rapport PDF
// ---------------------------------------------------------------------------

export interface ReportPayload {
  branding: {
    bank_name: string;
    report_title: string;
    author: string;
    accent_color: string;
    /** Devise du rapport : "XOF" (FCFA) par défaut, "none" pour aucune. */
    currency: string;
    /** Logo de l'établissement (data URI PNG/JPEG), affiché en page de garde. */
    logo_data_uri: string;
  };
  context: {
    file_name: string;
    row_count: number;
    column_count: number;
    import_options: string;
    exec_note: string;
    /** Jour de l'export chez l'utilisateur (aaaa-mm-jj) : le serveur, à l'heure UTC, daterait de la veille. */
    generated_on: string;
    /** Date d'arrêté des données (aaaa-mm-jj), ou null si elle n'est pas précisée. */
    as_of: string | null;
    /** Lieu d'établissement (ex. Niamey), pour le bloc signature. */
    location: string;
    /** Identité affichée en annexe ; le journal d'audit y ajoute celle que le serveur a vérifiée. */
    exported_by: string;
    organization: string;
  };
  sections: {
    kind: string;
    title: string;
    subtitle: string;
    interpretation: string;
    images: { title: string; data_uri: string }[];
    tables: { title: string; columns: string[]; rows: (string | number)[][] }[];
    /** Page de synthèse seulement. */
    indicators?: { label: string; value: string; note: string; met: boolean | null }[];
    points?: string[];
    notes?: string[];
  }[];
}

/** Assemble le rapport PDF à partir d'un `ReportPayload` sérialisé (sans cache : chaque export compte). */
export async function fetchReportPdf(body: Blob): Promise<Blob> {
  const res = await post("/api/py/report/pdf", body, "application/json");
  return res.blob();
}

/** Vide le cache (à appeler quand un nouveau fichier est importé). */
export function clearApiCache() {
  cache.clear();
}
