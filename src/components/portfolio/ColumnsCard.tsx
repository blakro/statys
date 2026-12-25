"use client";

import type { Dataset } from "@/lib/dataset";
import type { PortfolioColumns, PortfolioRole } from "@/lib/portfolio";
import { useSession } from "@/lib/store";

const ROLES: { role: PortfolioRole; label: string; hint: string; optional?: boolean }[] = [
  {
    role: "outstanding",
    label: "Encours",
    hint: "Capital restant dû de chaque prêt, et non les seules échéances impayées.",
  },
  {
    role: "daysLate",
    label: "Jours de retard",
    hint: "Âge de la plus ancienne échéance impayée, 0 si le prêt est à jour.",
  },
  {
    role: "granted",
    label: "Montant accordé (facultatif)",
    hint: "Sert au calcul du prêt moyen.",
    optional: true,
  },
];

/** Dit quelles colonnes du fichier portent l'encours, le retard et le montant accordé. */
export function ColumnsCard({ dataset, used }: { dataset: Dataset; used: PortfolioColumns }) {
  const setPortfolioColumns = useSession((s) => s.setPortfolioColumns);
  const numeric = dataset.columns.filter((c) => c.type === "numeric");
  const takenByOther = (name: string, role: PortfolioRole) =>
    ROLES.some((other) => other.role !== role && used[other.role] === name);

  return (
    <fieldset className="card p-5">
      <legend className="sr-only">Colonnes du portefeuille</legend>
      <div className="grid gap-4 md:grid-cols-3">
        {ROLES.map(({ role, label, hint, optional }) => (
          <label key={role} className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
            <select
              className="select w-full py-2.5"
              value={used[role] ?? ""}
              onChange={(e) => setPortfolioColumns({ [role]: e.target.value || null })}
            >
              <option value="" disabled={!optional}>
                {optional ? "Aucune" : "Choisir une colonne…"}
              </option>
              {numeric
                .filter((c) => !takenByOther(c.name, role))
                .map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
            </select>
            <span className="mt-1 block text-xs text-slate-500">{hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
