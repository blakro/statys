"use client";

import { formatCount, formatPercent } from "@/lib/format";
import { computeQuality } from "@/lib/quality";
import { useSession } from "@/lib/store";

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card px-4 py-3">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-navy-950">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

/** Cartes de synthèse : dimensions, doublons, valeurs manquantes. */
export function QualitySummary() {
  const dataset = useSession((s) => s.dataset);
  if (!dataset) return null;
  const report = computeQuality(dataset);

  const missingPct =
    report.rowCount * report.columnCount > 0
      ? (report.totalMissing / (report.rowCount * report.columnCount)) * 100
      : 0;

  return (
    <section aria-label="Qualité des données" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Lignes" value={formatCount(report.rowCount)} />
      <StatCard label="Colonnes" value={formatCount(report.columnCount)} />
      <StatCard
        label="Lignes dupliquées"
        value={formatCount(report.duplicateRows)}
        hint={report.duplicateRows > 0 ? "À examiner avant analyse" : "Aucun doublon détecté"}
      />
      <StatCard
        label="Valeurs manquantes"
        value={formatCount(report.totalMissing)}
        hint={`${formatPercent(missingPct)} des cellules`}
      />
    </section>
  );
}
