"use client";

import { ColumnMeta } from "@/lib/dataset";
import { parseNumber } from "@/lib/detect";
import { useSession } from "@/lib/store";

const numberFr = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });

function read(example: string, decimal: "," | "."): string {
  const v = parseNumber(example, decimal);
  return v === null ? example : numberFr.format(v);
}

/** « 950.000 » se lit 950 000 ou 950 : montre la lecture retenue et permet de l'inverser. */
function AmbiguousNumberNotice({ column, index }: { column: ColumnMeta; index: number }) {
  const setColumnDecimal = useSession((s) => s.setColumnDecimal);
  const example = column.ambiguousExample!;
  const current = column.numberFormat === "auto." ? "." : ",";
  const other = current === "," ? "." : ",";
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
      <span>
        <strong className="font-semibold">{column.name}</strong> : « {example} » est lu{" "}
        <strong className="font-semibold tabular-nums">{read(example, current)}</strong>. Rien dans
        la colonne ne permet d&apos;en être sûr, vérifiez avant d&apos;analyser.
      </span>
      <button
        type="button"
        onClick={() => setColumnDecimal(index, other)}
        className="btn-ghost shrink-0 px-3 py-1.5"
        aria-label={`Lire « ${example} » comme ${read(example, other)} dans la colonne ${column.name}`}
      >
        Lire {read(example, other)}
      </button>
    </li>
  );
}

/** Ce que la lecture du fichier a dû décider ou écarter, à vérifier avant d'analyser. */
export function ImportNotices() {
  const dataset = useSession((s) => s.dataset);
  if (!dataset) return null;

  const ambiguous = dataset.columns
    .map((column, index) => ({ column, index }))
    .filter(({ column }) => column.type === "numeric" && column.ambiguousExample);
  if (ambiguous.length === 0 && dataset.warnings.length === 0) return null;

  return (
    <section
      aria-label="Points à vérifier dans le fichier"
      className="rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-900"
    >
      <h2 className="border-b border-amber-200 px-4 py-2.5 font-semibold">À vérifier</h2>
      <ul className="divide-y divide-amber-200">
        {ambiguous.map(({ column, index }) => (
          <AmbiguousNumberNotice key={column.name} column={column} index={index} />
        ))}
        {dataset.warnings.map((warning) => (
          <li key={warning} className="px-4 py-3">
            {warning}
          </li>
        ))}
      </ul>
    </section>
  );
}
