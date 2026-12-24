"use client";

import { useState } from "react";
import Link from "next/link";
import { COLUMN_TYPE_LABELS, ColumnMeta, ColumnType, Dataset } from "@/lib/dataset";
import { useSession } from "@/lib/store";
import { SegmentedControl } from "@/components/AnalysisParts";
import { TimeSeries } from "@/components/TimeSeries";
import { NumericNumeric } from "@/components/bivariate/NumericNumeric";
import { CategoricalNumeric } from "@/components/bivariate/CategoricalNumeric";
import { CategoricalCategorical } from "@/components/bivariate/CategoricalCategorical";
import { CorrelationMatrix } from "@/components/bivariate/CorrelationMatrix";
import { DateCategorical, DateDelay } from "@/components/bivariate/DateCrossings";

const MODES = [
  ["pair", "Croisement de deux variables"],
  ["matrix", "Matrice de corrélation"],
] as const;
type Mode = (typeof MODES)[number][0];

/** Choisit l'analyse d'après le type des deux variables ; un texte se croise comme une modalité. */
function PairAnalysis({ dataset, x, y }: { dataset: Dataset; x: ColumnMeta; y: ColumnMeta }) {
  const pair = { dataset, xName: x.name, yName: y.name };
  const named = (...types: ColumnType[]) => [x, y].find((c) => types.includes(c.type))?.name;
  const date = named("date");
  const numeric = named("numeric");
  const categorical = named("categorical", "text");

  if (date && numeric) return <TimeSeries dataset={dataset} dateName={date} numericName={numeric} />;
  if (date && categorical) {
    return <DateCategorical dataset={dataset} dateName={date} categoricalName={categorical} />;
  }
  if (numeric && categorical) {
    return (
      <CategoricalNumeric dataset={dataset} categoricalName={categorical} numericName={numeric} />
    );
  }
  if (date) return <DateDelay {...pair} />;
  return numeric ? <NumericNumeric {...pair} /> : <CategoricalCategorical {...pair} />;
}

function Picker({
  label,
  columns,
  value,
  exclude,
  onChange,
}: {
  label: string;
  columns: ColumnMeta[];
  value: string | null;
  exclude: string | null;
  onChange: (name: string) => void;
}) {
  return (
    <label className="block w-full max-w-xs">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <select
        className="select w-full py-2.5"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="" disabled>
          Choisir une variable…
        </option>
        {columns
          .filter((c) => c.name !== exclude)
          .map((c) => (
            <option key={c.name} value={c.name}>
              {c.name} — {COLUMN_TYPE_LABELS[c.type]}
            </option>
          ))}
      </select>
    </label>
  );
}

export default function BivarieePage() {
  const dataset = useSession((s) => s.dataset);
  const [mode, setMode] = useState<Mode>("pair");
  const [xName, setXName] = useState<string | null>(null);
  const [yName, setYName] = useState<string | null>(null);

  if (!dataset) {
    return (
      <div className="card mx-auto max-w-2xl px-8 py-16 text-center">
        <h1 className="text-xl font-semibold tracking-tight text-navy-950">Analyse bivariée</h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
          Importez d&apos;abord un jeu de données pour croiser deux variables.
        </p>
        <Link href="/app/donnees" className="btn-primary mt-8">
          Importer un fichier
        </Link>
      </div>
    );
  }

  const xCol = xName ? dataset.columns.find((c) => c.name === xName) : undefined;
  const yCol = yName ? dataset.columns.find((c) => c.name === yName) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-navy-950">Analyse bivariée</h1>
          <p className="mt-1 text-sm text-slate-500">
            L&apos;analyse dépend du type des deux variables, et le test statistique des conditions
            vérifiées (normalité, homogénéité des variances, effectifs attendus).
          </p>
        </div>
        <SegmentedControl
          label="Type d'analyse"
          options={MODES}
          value={mode}
          onChange={setMode}
        />
      </div>

      {mode === "pair" ? (
        <>
          <div className="flex flex-wrap gap-4">
            <Picker
              label="Variable X"
              columns={dataset.columns}
              value={xName}
              exclude={yName}
              onChange={setXName}
            />
            <Picker
              label="Variable Y"
              columns={dataset.columns}
              value={yName}
              exclude={xName}
              onChange={setYName}
            />
          </div>
          {xCol && yCol && (
            <PairAnalysis key={`${xCol.name}|${yCol.name}`} dataset={dataset} x={xCol} y={yCol} />
          )}
        </>
      ) : (
        <CorrelationMatrix dataset={dataset} />
      )}
    </div>
  );
}
