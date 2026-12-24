"use client";

import { useCallback, useMemo, useState } from "react";
import { analysisKey, Dataset } from "@/lib/dataset";
import { groupNumericByCategory, MAX_CROSS_MODALITIES } from "@/lib/bivariate-prep";
import { fetchCategoricalNumeric } from "@/lib/api";
import { groupedBoxFigure } from "@/lib/figures";
import {
  formatCoefficient,
  formatCount,
  formatInterval,
  formatNumber,
  formatP,
  formatPEquals,
  formatStatistic,
  plural,
} from "@/lib/format";
import { boxStats } from "@/lib/numbers";
import { useAnalysis } from "@/lib/use-analysis";
import { AnalysisSkeleton } from "@/components/Skeleton";
import {
  ConditionBadge,
  describeSample,
  ErrorNotice,
  FigureCard,
  InterpretationCard,
  SampleNotice,
  TableCard,
  TestResult,
  useReportEntry,
  WarningNotice,
} from "@/components/AnalysisParts";

/** Arbre de décision du brief. Sans normalité, l'homogénéité des variances n'intervient pas. */
const DECISION_TABLE = [
  { twoGroups: true, normal: true, homogeneous: true, test: "t de Student" },
  { twoGroups: true, normal: true, homogeneous: false, test: "t de Welch" },
  { twoGroups: true, normal: false, homogeneous: null, test: "Mann-Whitney" },
  { twoGroups: false, normal: true, homogeneous: true, test: "ANOVA à un facteur" },
  { twoGroups: false, normal: true, homogeneous: false, test: "ANOVA de Welch" },
  { twoGroups: false, normal: false, homogeneous: null, test: "Kruskal-Wallis" },
];

const yesNo = (value: boolean | null) => (value === null ? "—" : value ? "Oui" : "Non");

/** Qualitatif × quantitatif : arbre de décision, boxplots, tableau par groupe. */
export function CategoricalNumeric({
  dataset,
  categoricalName,
  numericName,
}: {
  dataset: Dataset;
  categoricalName: string;
  numericName: string;
}) {
  const [includeKs, setIncludeKs] = useState(false);
  const prep = useMemo(
    () => groupNumericByCategory(dataset, categoricalName, numericName),
    [dataset, categoricalName, numericName]
  );

  const run = useCallback(
    () =>
      fetchCategoricalNumeric(
        prep.groups,
        includeKs,
        analysisKey(dataset, categoricalName, numericName)
      ),
    [dataset, categoricalName, numericName, prep, includeKs]
  );
  const { result, failure, retry } = useAnalysis(prep.tooManyGroups ? null : run);

  const section = useMemo(() => {
    if (!result) return null;
    const { test, effect_size: effect, assumptions, sample, ks, posthoc } = result;
    const { levene } = assumptions.homogeneity;
    return {
      id: `cn:${categoricalName}|${numericName}`,
      kind: "bivariate-cn" as const,
      variables: [categoricalName, numericName],
      title: `${numericName} selon ${categoricalName}`,
      subtitle: [
        `Comparaison de ${result.decision.n_groups} groupes`,
        `chemin : ${result.decision.path.join(" → ")}`,
        ...(sample ? [`calculs sur un ${describeSample(sample)}`] : []),
      ].join(" — "),
      interpretation: result.interpretation,
      figures: [
        groupedBoxFigure(
          numericName,
          categoricalName,
          result.groups.map(({ label }) => ({ label, stats: boxStats(prep.groups[label]) }))
        ),
      ],
      tables: [
        {
          title: "Conditions vérifiées et test appliqué",
          columns: ["Étape", "Résultat"],
          rows: [
            [
              "Normalité par groupe",
              assumptions.all_normal
                ? "toutes les distributions sont compatibles avec la loi normale"
                : "au moins un groupe s'écarte de la loi normale",
            ],
            [
              "Homogénéité des variances (Levene)",
              `${formatPEquals(levene.pvalue)} — ${levene.homogeneous ? "homogènes" : "non homogènes"}`,
            ],
            [
              "Test appliqué",
              `${test.name} — ${formatStatistic("statistique", test)}, ${formatPEquals(test.pvalue)}`,
            ],
            [
              "Taille d'effet",
              `${effect.name} = ${formatCoefficient(effect.value)} (effet ${effect.magnitude})`,
            ],
            ...(ks
              ? [
                  [
                    "Kolmogorov-Smirnov (option)",
                    `D = ${formatCoefficient(ks.statistic)}, ${formatPEquals(ks.pvalue)}`,
                  ],
                ]
              : []),
            ...(result.dropped_groups.length > 0
              ? [["Modalités écartées (moins de 3 valeurs)", result.dropped_groups.join(", ")]]
              : []),
          ],
        },
        {
          title: "Statistiques par groupe",
          columns: ["Groupe", "n", "Moyenne", "IC 95 % (moyenne)", "Médiane", "Écart-type"],
          rows: result.groups.map((g) => [
            g.label,
            formatCount(g.n),
            formatNumber(g.mean),
            formatInterval(g.ci95),
            formatNumber(g.median),
            formatNumber(g.std),
          ]),
        },
        ...(posthoc
          ? [
              {
                title: `Comparaisons deux à deux (${posthoc.method})`,
                columns: [
                  "Groupe A",
                  "Groupe B",
                  `Écart de ${posthoc.measure} (A − B)`,
                  "p ajustée",
                  "Différence",
                ],
                rows: posthoc.pairs.map((pair) => [
                  pair.a,
                  pair.b,
                  formatNumber(pair.difference),
                  formatP(pair.pvalue),
                  pair.significant ? "significative" : "non significative",
                ]),
              },
            ]
          : []),
      ],
    };
  }, [result, categoricalName, numericName, prep]);
  useReportEntry(section);

  if (prep.tooManyGroups) {
    return (
      <WarningNotice>
        « {categoricalName} » compte plus de {MAX_CROSS_MODALITIES} modalités : la comparaison
        n&apos;aurait pas de sens statistique. Regroupez d&apos;abord les modalités rares.
      </WarningNotice>
    );
  }
  if (failure) return <ErrorNotice failure={failure} onRetry={retry} />;
  if (!result || !section) return <AnalysisSkeleton />;

  const { test, effect_size: effect, assumptions, decision, ks } = result;
  const { levene, bartlett } = assumptions.homogeneity;
  const twoGroups = decision.n_groups === 2;

  return (
    <div className="space-y-6">
      <SampleNotice sample={result.sample} />
      <InterpretationCard text={result.interpretation} />

      {result.dropped_groups.length > 0 && (
        <WarningNotice>
          Modalités écartées (moins de 3 valeurs) :{" "}
          {result.dropped_groups.map((g) => `« ${g} »`).join(", ")}.
        </WarningNotice>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <FigureCard
          figure={section.figures[0]}
          ariaLabel={`Boîtes à moustaches de ${numericName} par ${categoricalName}`}
          className="h-96"
        />

        <div className="card overflow-hidden">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-navy-950">Sélection automatique du test</h3>
            <p className="text-xs text-slate-500">Chemin suivi : {decision.path.join(" → ")}</p>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                {["Groupes", "Normalité", "Var. homogènes", "Test"].map((label) => (
                  <th key={label} scope="col" className="px-4 py-2 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {DECISION_TABLE.map((row) => {
                const applied =
                  row.twoGroups === twoGroups &&
                  row.normal === assumptions.all_normal &&
                  (row.homogeneous ?? assumptions.homogeneous) === assumptions.homogeneous;
                return (
                  <tr
                    key={row.test}
                    aria-current={applied || undefined}
                    className={applied ? "bg-navy-50 font-medium text-navy-900" : "text-slate-500"}
                  >
                    <td className="px-4 py-2">{row.twoGroups ? "2" : "> 2"}</td>
                    <td className="px-4 py-2">{yesNo(row.normal)}</td>
                    <td className="px-4 py-2">{yesNo(row.homogeneous)}</td>
                    <td className="px-4 py-2">
                      {row.test}
                      {applied && <span className="ml-2 text-navy-700">◀ appliqué</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <TableCard
          table={{
            title: "1. Normalité dans chaque groupe",
            columns: ["Groupe", "Test", "p-value", "Compatible"],
            rows: Object.entries(assumptions.normality).map(([label, n]) => [
              label,
              n.test ?? "valeurs identiques",
              formatP(n.pvalue),
              yesNo(n.normal),
            ]),
          }}
        />

        <div className="card space-y-3 p-4 text-sm">
          <h3 className="font-semibold text-navy-950">2. Homogénéité des variances</h3>
          <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
            <span>
              Levene (Brown-Forsythe) — statistique = {formatNumber(levene.statistic)},{" "}
              {formatPEquals(levene.pvalue)}
            </span>
            <ConditionBadge met={levene.homogeneous}>
              {levene.homogeneous ? "homogènes" : "non homogènes"}
            </ConditionBadge>
          </div>
          {bartlett && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-slate-600">
              <span>Bartlett (pour information) — {formatPEquals(bartlett.pvalue)}</span>
              <ConditionBadge met={bartlett.homogeneous}>
                {bartlett.homogeneous ? "homogènes" : "non homogènes"}
              </ConditionBadge>
            </div>
          )}

          <h3 className="pt-2 font-semibold text-navy-950">3. Résultat du test</h3>
          <TestResult
            name={test.name}
            statistic={formatStatistic("statistique", test)}
            pvalue={test.pvalue}
            effect={`${effect.name} = ${formatCoefficient(effect.value)}`}
            magnitude={effect.magnitude}
          />

          {twoGroups && (
            <label className="flex items-center gap-2 pt-1 text-slate-600">
              <input
                type="checkbox"
                checked={includeKs}
                onChange={(e) => setIncludeKs(e.target.checked)}
                className="accent-navy-700"
              />
              Test complémentaire de Kolmogorov-Smirnov (comparaison directe des deux distributions)
            </label>
          )}
          {ks && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-slate-600">
              Kolmogorov-Smirnov : D = {formatCoefficient(ks.statistic)}, {formatPEquals(ks.pvalue)} —{" "}
              {ks.different
                ? "les deux distributions diffèrent significativement."
                : "pas de différence significative entre les distributions."}
            </p>
          )}
        </div>
      </div>

      <TableCard
        table={section.tables[1]}
        note={
          prep.excluded > 0
            ? `${plural(prep.excluded, "ligne exclue", "lignes exclues")} (valeur manquante sur l'une des deux variables)`
            : undefined
        }
      />

      {section.tables[2] && (
        <TableCard
          table={section.tables[2]}
          note="Quels groupes diffèrent entre eux ? Les p-values tiennent compte du nombre de comparaisons."
        />
      )}
    </div>
  );
}
