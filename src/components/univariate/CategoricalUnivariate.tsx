"use client";

import { useMemo } from "react";
import { Dataset } from "@/lib/dataset";
import { barFigure, pieFigure } from "@/lib/figures";
import { formatCount, formatPercent, plural } from "@/lib/format";
import type { ReportTableSpec } from "@/lib/report";
import { chartShares, FrequencyTable, frequencyTable, MAX_BARS } from "@/lib/univariate-prep";
import { FigureCard, InterpretationCard, TableCard, useReportEntry } from "@/components/AnalysisParts";

/** Règle du brief : < 4 modalités → camembert ; ≥ 4 → barplot trié décroissant. */
const PIE_MAX_CATEGORIES = 4;
/** Une colonne de texte libre peut compter autant de modalités que de lignes. */
const MAX_ROWS_SHOWN = 200;

/** Aucune valeur ne se répète : un identifiant ou du texte libre, pas une répartition. */
const isUnique = ({ rows, modalities }: FrequencyTable) => modalities > 1 && rows[0].count === 1;

function describe(table: FrequencyTable): string {
  const { rows, modalities } = table;
  if (isUnique(table)) {
    return (
      `Chaque valeur n'apparaît qu'une fois (${plural(modalities, "valeur distincte", "valeurs distinctes")}) : ` +
      "cette colonne est sans doute un identifiant ou du texte libre, dont la répartition n'apprend rien."
    );
  }
  const [top] = rows;
  const missing = rows.find((r) => r.isMissing);
  const main =
    `« ${top.label} » est la modalité la plus fréquente ` +
    `(${plural(top.count, "observation")}, ${formatPercent(top.pct)} des lignes`;
  if (!missing) return `${main}).`;
  return (
    `${main}, ${formatPercent(top.validPct)} hors valeurs manquantes). ` +
    `Les valeurs manquantes représentent ${formatPercent(missing.pct)} des lignes.`
  );
}

function toTable({ rows, modalities, missing }: FrequencyTable): ReportTableSpec {
  // Part des lignes renseignées : n'apporte rien quand il n'y a pas de manquantes.
  const showValid = missing > 0;
  return {
    title: `Tableau de fréquences (${plural(modalities, "modalité")})`,
    columns: [
      "Modalité",
      "Effectif",
      "Fréquence",
      ...(showValid ? ["Hors manq."] : []),
      "Cumulée",
    ],
    rows: rows
      .slice(0, MAX_ROWS_SHOWN)
      .map((r) => [
        r.label,
        formatCount(r.count),
        formatPercent(r.pct),
        ...(showValid ? [formatPercent(r.validPct)] : []),
        formatPercent(r.cumulativePct),
      ]),
    totalRows: rows.length,
  };
}

/** Analyse univariée d'une variable qualitative — calcul entièrement côté navigateur. */
export function CategoricalUnivariate({
  dataset,
  columnName,
}: {
  dataset: Dataset;
  columnName: string;
}) {
  const frequencies = useMemo(() => frequencyTable(dataset, columnName), [dataset, columnName]);

  const section = useMemo(() => {
    if (frequencies.modalities === 0) return null;
    const shares = chartShares(frequencies);
    const barTitle =
      frequencies.modalities > MAX_BARS
        ? `Les ${MAX_BARS} modalités les plus fréquentes sur ${formatCount(frequencies.modalities)}`
        : "Répartition (barres, tri décroissant)";
    return {
      id: `uni-cat:${columnName}`,
      kind: "univariate-categorical" as const,
      variables: [columnName],
      title: `Analyse univariée — ${columnName}`,
      subtitle: `Variable qualitative — ${plural(frequencies.modalities, "modalité")}`,
      interpretation: describe(frequencies),
      figures: isUnique(frequencies)
        ? []
        : [shares.length < PIE_MAX_CATEGORIES ? pieFigure(shares) : barFigure(barTitle, shares)],
      tables: [toTable(frequencies)],
    };
  }, [frequencies, columnName]);
  useReportEntry(section);

  if (!section) {
    return <p className="text-sm text-slate-500">Aucune valeur dans cette colonne.</p>;
  }

  return (
    <div className="space-y-6">
      <InterpretationCard text={section.interpretation} />
      <div
        className={`grid items-start gap-6 ${section.figures.length > 0 ? "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : ""}`}
      >
        {section.figures.map((figure) => (
          <FigureCard
            key={figure.title}
            figure={figure}
            ariaLabel={`Répartition de ${columnName}`}
            className="h-96"
          />
        ))}
        <TableCard table={section.tables[0]} className="max-h-[30rem]" />
      </div>
    </div>
  );
}
