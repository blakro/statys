"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { Dataset } from "@/lib/dataset";
import {
  buildPortfolio,
  defaultDimension,
  dimensions,
  PortfolioColumns,
  resolveColumns,
  standardDimensions,
} from "@/lib/portfolio";
import { useSession } from "@/lib/store";
import { WarningNotice } from "@/components/AnalysisParts";
import { NoDataset } from "@/components/NoDataset";
import { ColumnsCard } from "@/components/portfolio/ColumnsCard";
import { PortfolioBreakdown } from "@/components/portfolio/PortfolioBreakdown";
import { PortfolioSummary } from "@/components/portfolio/PortfolioSummary";

function PortfolioAnalysis({ dataset, used }: { dataset: Dataset; used: PortfolioColumns }) {
  const { outstanding, daysLate, granted } = used;
  const chosen = useSession((s) => s.portfolioDimension);
  const setPortfolioDimension = useSession((s) => s.setPortfolioDimension);
  const prepareStandardReport = useSession((s) => s.prepareStandardReport);

  const candidates = useMemo(() => dimensions(dataset, used), [dataset, used]);
  const dimension = candidates.some((c) => c.name === chosen) ? chosen : defaultDimension(candidates);
  const label = useMemo(
    () => standardDimensions(dataset, used).find((d) => d.name === dimension)?.label ?? dimension,
    [dataset, used, dimension]
  );
  const portfolio = useMemo(
    () =>
      outstanding && daysLate
        ? buildPortfolio(dataset, { outstanding, daysLate, granted }, dimension)
        : null,
    [dataset, outstanding, daysLate, granted, dimension]
  );
  const variables = useMemo(
    () => [outstanding, daysLate, granted].filter((name) => name !== null),
    [outstanding, daysLate, granted]
  );

  if (!portfolio) {
    return (
      <WarningNotice>
        Indiquez la colonne de l&apos;encours et celle des jours de retard pour calculer le PAR.
        Seules les colonnes numériques sont proposées : si l&apos;une d&apos;elles manque, corrigez
        son type dans l&apos;onglet Données.
      </WarningNotice>
    );
  }
  if (portfolio.total.loans === 0) {
    return (
      <WarningNotice>
        Aucun prêt actif : la colonne « {outstanding} » ne contient aucun montant positif.
      </WarningNotice>
    );
  }
  return (
    <>
      <PortfolioSummary portfolio={portfolio} variables={variables} />
      {dimension && label && (
        <PortfolioBreakdown
          portfolio={portfolio}
          name={dimension}
          label={label}
          variables={variables}
        >
          <label className="flex items-center gap-2 text-sm text-slate-700">
            Répartir par
            <select
              className="select"
              value={dimension}
              onChange={(e) => setPortfolioDimension(e.target.value)}
            >
              {candidates.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </PortfolioBreakdown>
      )}
      <div className="card flex flex-wrap items-center justify-between gap-3 border-navy-200 bg-navy-50 px-5 py-4">
        <div>
          <div className="text-sm font-semibold text-navy-900">Rapport type de portefeuille</div>
          <div className="text-xs text-navy-700">
            Une synthèse d&apos;une page pour la direction ou les bailleurs, puis le détail du
            risque.
          </div>
        </div>
        <Link href="/app/rapport" onClick={prepareStandardReport} className="btn-primary">
          Préparer le rapport type →
        </Link>
      </div>
    </>
  );
}

export default function PortefeuillePage() {
  const dataset = useSession((s) => s.dataset);
  const chosen = useSession((s) => s.portfolioColumns);
  const used = useMemo(() => dataset && resolveColumns(dataset, chosen), [dataset, chosen]);

  if (!dataset || !used) {
    return (
      <NoDataset title="Portefeuille de prêts">
        Importez la liste de vos prêts, une ligne par prêt, avec au moins l&apos;encours et le
        nombre de jours de retard.
      </NoDataset>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-navy-950">Portefeuille de prêts</h1>
        <p className="mt-1 text-sm text-slate-500">
          Portefeuille à risque (PAR) : encours des prêts en retard, rapporté à l&apos;encours
          total. Calculé dans votre navigateur et comparé aux normes de la BCEAO (instruction
          n° 020-12-2010).
        </p>
      </div>
      <ColumnsCard dataset={dataset} used={used} />
      <PortfolioAnalysis dataset={dataset} used={used} />
    </div>
  );
}
