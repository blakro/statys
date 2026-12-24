"use client";

/** Éléments communs aux écrans d'analyse univariée et bivariée. */

import { useEffect } from "react";
import { formatCount, formatPEquals, nonBreaking, plural } from "@/lib/format";
import type { Figure } from "@/lib/plotly";
import type { ReportSection, ReportTableSpec } from "@/lib/report";
import type { Sample } from "@/lib/sampling";
import { useSession } from "@/lib/store";
import type { AnalysisFailure } from "@/lib/use-analysis";
import { PlotlyChart } from "@/components/PlotlyChart";

/** Ajoute l'analyse affichée au rapport, ou met à jour sa section. `section` doit être mémorisé. */
export function useReportEntry(section: ReportSection | null) {
  const addReportEntry = useSession((s) => s.addReportEntry);
  useEffect(() => {
    if (section) addReportEntry(section);
  }, [section, addReportEntry]);
}

/** Carte d'un graphique ; `children` accueille ses réglages. */
export function FigureCard({
  figure,
  ariaLabel,
  className = "h-72",
  children,
}: {
  figure: Figure;
  ariaLabel: string;
  /** Hauteur de l'emplacement, sauf si la figure impose la sienne. */
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="card p-4">
      <h3 className="mb-2 text-sm font-semibold text-navy-950">{figure.title}</h3>
      {children}
      <div className={figure.minWidth ? "overflow-x-auto" : undefined}>
        <div
          className={figure.height ? undefined : className}
          style={{ height: figure.height, minWidth: figure.minWidth }}
        >
          <PlotlyChart figure={figure} ariaLabel={ariaLabel} />
        </div>
      </div>
    </div>
  );
}

/** Carte d'un tableau : libellés à gauche, valeurs à droite. */
export function TableCard({
  table,
  note,
  className = "max-h-96",
}: {
  table: ReportTableSpec;
  note?: string;
  /** Hauteur au-delà de laquelle le tableau défile. */
  className?: string;
}) {
  const hidden = (table.totalRows ?? 0) - table.rows.length;
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-slate-200 px-4 py-3">
        <h3 className="text-sm font-semibold text-navy-950">{table.title}</h3>
        {note && <p className="text-xs text-slate-500">{note}</p>}
      </div>
      <div className={`${className} overflow-auto`}>
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              {table.columns.map((label, i) => (
                <th
                  key={i}
                  scope="col"
                  className={`px-3 py-2 font-medium ${i > 0 ? "text-right" : ""}`}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {table.rows.map(([label, ...values], i) => (
              <tr key={i}>
                <th
                  scope="row"
                  title={label}
                  className="max-w-[180px] truncate px-3 py-2 text-left font-medium text-navy-950"
                >
                  {label}
                </th>
                {values.map((value, j) => (
                  <td key={j} className="px-3 py-2 text-right tabular-nums text-slate-700">
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden > 0 && (
        <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
          … et {plural(hidden, "autre ligne", "autres lignes")}.
        </p>
      )}
    </div>
  );
}

/** Résultat d'un test : statistique, p-value et taille d'effet. */
export function TestResult({
  name,
  reason,
  statistic,
  pvalue,
  effect,
  magnitude,
}: {
  name: string;
  /** Pourquoi ce test a remplacé le test habituel. */
  reason?: string | null;
  statistic: string;
  pvalue: number;
  effect: string;
  magnitude: string;
}) {
  return (
    <div className="rounded-lg border border-navy-200 bg-navy-50 px-4 py-3 text-sm text-navy-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-navy-900">{name}</span>
        <span className="badge bg-white text-navy-700">
          {pvalue <= 0.05 ? "Significatif à 5 %" : "Non significatif à 5 %"}
        </span>
      </div>
      {reason && <p className="mt-0.5 text-xs text-navy-700">Bascule automatique : {reason}</p>}
      <p className="mt-1 tabular-nums">
        {statistic} — <span className="font-semibold">{formatPEquals(pvalue)}</span>
      </p>
      <p className="mt-1 tabular-nums">
        {effect} <span className="badge ml-1 bg-white text-navy-700">effet {magnitude}</span>
      </p>
    </div>
  );
}

/** Verdict d'une vérification préalable (normalité, homogénéité…). */
export function ConditionBadge({ met, children }: { met: boolean; children: React.ReactNode }) {
  return (
    <span
      className={`badge ${met ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
    >
      {children}
    </span>
  );
}

export function InterpretationCard({ text }: { text: string }) {
  return (
    <div className="card border-l-4 border-l-navy-600 p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
        Interprétation
      </div>
      <p className="mt-1 text-sm text-slate-700">{nonBreaking(text)}</p>
    </div>
  );
}

export function WarningNotice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">{children}</p>
  );
}

/** Mention reprise à l'écran et dans le rapport quand le calcul ne porte pas sur tout le fichier. */
export function describeSample({ used, total }: Sample): string {
  return `échantillon de ${formatCount(used)} lignes tirées au hasard sur ${formatCount(total)}`;
}

export function SampleNotice({ sample }: { sample: Sample | null }) {
  if (!sample) return null;
  return (
    <WarningNotice>
      Fichier volumineux : les statistiques et les tests portent sur un {describeSample(sample)},
      réparties sur tout le fichier.
    </WarningNotice>
  );
}

export function ErrorNotice({ failure, onRetry }: { failure: AnalysisFailure; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
    >
      <p>{failure.message}</p>
      {failure.retryable && onRetry && (
        <button type="button" onClick={onRetry} className="btn-ghost px-3 py-1.5">
          Réessayer
        </button>
      )}
    </div>
  );
}

/** Choix exclusif entre quelques présentations d'un même résultat. */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg border border-slate-200 p-0.5 text-xs">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`rounded-md px-2.5 py-1 ${value === key ? "bg-navy-800 text-white" : "text-slate-600 hover:bg-slate-50"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
