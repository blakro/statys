"use client";

import { useMemo } from "react";
import { delayFigure } from "@/lib/figures";
import { formatCount, formatPercent, plural } from "@/lib/format";
import { DELAY_BANDS, formatPar, meetsNorm, PAR_LEVELS, Portfolio } from "@/lib/portfolio";
import {
  ConditionBadge,
  FigureCard,
  InterpretationCard,
  TableCard,
  useReportEntry,
  WarningNotice,
} from "@/components/AnalysisParts";

function describe({ total }: Portfolio): string {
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
  const broken = PAR_LEVELS.filter((_, i) => !meetsNorm(total.par[i], i)).map((l) => l.label);
  const verdict =
    broken.length === 0
      ? "Les trois normes de la BCEAO sont respectées."
      : broken.length === PAR_LEVELS.length
        ? "Aucune des trois normes de la BCEAO n'est respectée."
        : `La norme de la BCEAO est dépassée pour le ${broken.join(" et le ")}.`;
  return `${intro}Le ${levels.join(", le ")}. ${verdict}`;
}

/** Lignes ignorées et retards douteux : ce que l'utilisateur doit savoir avant de citer un PAR. */
function notices({ total, skipped, hasTotalRow, implausibleDelays }: Portfolio): string[] {
  const { unknown } = total;
  return [
    ...(unknown.loans > 0
      ? [
          `${plural(unknown.loans, "prêt n'a", "prêts n'ont")} pas de retard renseigné ` +
            `(${formatPercent((100 * unknown.outstanding) / total.outstanding)} de l'encours). ` +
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

function Tile({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <div className="card p-4">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight text-navy-950">{value}</dd>
      <dd className="mt-2 text-xs text-slate-500">{children}</dd>
    </div>
  );
}

/** Encours, PAR 30, 90 et 180 face aux normes, et répartition par ancienneté du retard. */
export function PortfolioSummary({
  portfolio,
  variables,
}: {
  portfolio: Portfolio;
  /** Colonnes dont dépend le calcul ; tableau mémorisé. */
  variables: string[];
}) {
  const { total, skipped } = portfolio;
  const counts = [
    plural(total.loans, "prêt actif", "prêts actifs"),
    ...(skipped.settled > 0
      ? [plural(skipped.settled, "prêt soldé ignoré", "prêts soldés ignorés")]
      : []),
  ].join(", ");

  const section = useMemo(() => {
    const share = (amount: number) => (100 * amount) / total.outstanding;
    const bandRow = (label: string, band: { loans: number; outstanding: number }) => [
      label,
      formatCount(band.loans),
      formatCount(band.outstanding),
      formatPercent(share(band.outstanding)),
    ];
    return {
      id: "portfolio",
      kind: "portfolio" as const,
      variables,
      title: "Qualité du portefeuille de prêts",
      // De quoi refaire le calcul : le rapport ne dit pas ailleurs quelles colonnes ont servi.
      subtitle: `${counts} — colonnes utilisées : ${variables.join(", ")}`,
      interpretation: [describe(portfolio), ...notices(portfolio)].join(" "),
      figures: [
        delayFigure(
          DELAY_BANDS.map((label, i) => ({ label, share: share(total.bands[i].outstanding) })).slice(1)
        ),
      ],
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
  }, [portfolio, total, counts, variables]);
  useReportEntry(section);

  return (
    <div className="space-y-6">
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Encours brut" value={formatCount(total.outstanding)}>
          {counts}
          {total.averageGranted !== null &&
            `, prêt moyen de ${formatCount(total.averageGranted)}`}
        </Tile>
        {PAR_LEVELS.map(({ label, delay, norm }, i) => {
          const met = meetsNorm(total.par[i], i);
          return (
            <Tile key={label} label={`${label} — ${delay}`} value={formatPar(total.par[i], i)}>
              <ConditionBadge met={met}>
                {met ? "✓ Norme respectée" : "▲ Norme dépassée"} : moins de {formatPercent(norm)}
              </ConditionBadge>
            </Tile>
          );
        })}
      </dl>
      {notices(portfolio).map((text) => (
        <WarningNotice key={text}>{text}</WarningNotice>
      ))}
      <InterpretationCard text={describe(portfolio)} />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <FigureCard
          figure={section.figures[0]}
          ariaLabel="Part de l'encours par tranche de retard"
          className="h-80"
        />
        <TableCard table={section.tables[1]} />
      </div>
    </div>
  );
}
