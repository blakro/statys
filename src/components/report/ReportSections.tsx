"use client";

import Link from "next/link";
import { flushSync } from "react-dom";
import { COLUMN_TYPE_LABELS, ColumnType, Dataset } from "@/lib/dataset";
import { plural } from "@/lib/format";
import { REPORT_KIND_LABELS } from "@/lib/report";
import { useSession } from "@/lib/store";

function describeDataset({ fileName, rows, columns }: Dataset): string {
  const types = (Object.keys(COLUMN_TYPE_LABELS) as ColumnType[]).flatMap((type) => {
    const count = columns.filter((c) => c.type === type).length;
    return count > 0 ? [plural(count, COLUMN_TYPE_LABELS[type].toLowerCase())] : [];
  });
  return `Jeu de données : ${fileName} — ${plural(rows.length, "ligne")}, ${types.join(", ")}`;
}

/** Sections du rapport : lesquelles garder, et dans quel ordre. */
export function ReportSections({ dataset }: { dataset: Dataset }) {
  const { reportEntries, includeReportEntry, moveReportEntry, removeReportEntry } = useSession();
  const included = reportEntries.filter((e) => e.included).length;

  /** Le navigateur retire le focus d'un élément déplacé : on le lui rend. */
  function move(button: HTMLButtonElement, id: string, offset: -1 | 1) {
    flushSync(() => moveReportEntry(id, offset));
    button.focus();
  }

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-navy-950">
            Sections du rapport ({included} / {reportEntries.length})
          </h2>
          <p className="text-xs text-slate-500">{describeDataset(dataset)}</p>
        </div>
        {reportEntries.length > 1 && (
          <button
            type="button"
            onClick={() => includeReportEntry(included === 0)}
            className="text-xs font-medium text-navy-700 underline"
          >
            {included === 0 ? "Tout cocher" : "Tout décocher"}
          </button>
        )}
      </div>
      {reportEntries.length === 0 ? (
        <div className="px-6 py-12 text-center text-sm text-slate-500">
          Aucune analyse effectuée pour l&apos;instant.{" "}
          <Link href="/app/portefeuille" className="font-medium text-navy-700 underline">
            Ouvrez le portefeuille
          </Link>
          , ou lancez une analyse{" "}
          <Link href="/app/univariee" className="font-medium text-navy-700 underline">
            univariée
          </Link>{" "}
          ou{" "}
          <Link href="/app/bivariee" className="font-medium text-navy-700 underline">
            bivariée
          </Link>
          : elle apparaîtra ici automatiquement.
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {reportEntries.map(({ id, title, subtitle, kind, included }, i) => (
            <li key={id} className="flex items-start gap-3 px-4 py-3">
              <input
                type="checkbox"
                id={`sec-${id}`}
                checked={included}
                onChange={(e) => includeReportEntry(e.target.checked, id)}
                className="mt-1 accent-navy-700"
              />
              <label
                htmlFor={`sec-${id}`}
                className={`min-w-0 flex-1 cursor-pointer ${included ? "" : "opacity-60"}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-navy-950">{title}</span>
                  <span className="badge bg-navy-50 text-navy-700">{REPORT_KIND_LABELS[kind]}</span>
                </div>
                {subtitle && <div className="truncate text-xs text-slate-500">{subtitle}</div>}
              </label>
              <div className="flex items-center gap-1 text-slate-500">
                {(kind === "synthesis"
                  ? [] // Elle ouvre toujours le rapport.
                  : ([
                      [-1, "↑", "Monter", i === 0 || reportEntries[i - 1].kind === "synthesis"],
                      [1, "↓", "Descendre", i === reportEntries.length - 1],
                    ] as const)
                ).map(([offset, arrow, action, atEnd]) => (
                  // Pas « disabled » : arrivé au bout de la liste, le bouton perdrait le focus.
                  <button
                    key={action}
                    type="button"
                    aria-disabled={atEnd}
                    onClick={(e) => move(e.currentTarget, id, offset)}
                    className="rounded px-1.5 py-0.5 text-sm hover:bg-slate-100 aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:bg-transparent"
                    aria-label={`${action} ${title}`}
                    title={action}
                  >
                    {arrow}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => removeReportEntry(id)}
                  className="ml-1 text-xs hover:text-red-600"
                  aria-label={`Retirer ${title}`}
                >
                  Retirer
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
