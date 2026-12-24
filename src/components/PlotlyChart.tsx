"use client";

/**
 * Affichage d'un graphique. Plotly est chargé côté client uniquement (jamais
 * dans le rendu serveur) ; le composant ne se redessine que si la figure change.
 */

import { memo, useMemo } from "react";
import dynamic from "next/dynamic";
import createPlotlyComponent from "react-plotly.js/factory";
import type { Config, Data } from "plotly.js";
import { completeLayout, Figure, loadPlotly } from "@/lib/plotly";

const Plot = dynamic(async () => createPlotlyComponent((await loadPlotly()) as never), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-slate-500">
      Chargement du graphique…
    </div>
  ),
});

const CONFIG: Partial<Config> = {
  displaylogo: false,
  // Les données ne partent vers aucun service tiers : bouton « Plotly Cloud » exclu.
  showSendToCloud: false,
  responsive: true,
  locale: "fr",
  modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"],
};

const FULL_SIZE = { width: "100%", height: "100%" };

export const PlotlyChart = memo(function PlotlyChart({
  figure,
  ariaLabel,
}: {
  figure: Figure;
  ariaLabel: string;
}) {
  const layout = useMemo(() => ({ ...completeLayout(figure.layout), autosize: true }), [figure]);
  const config = useMemo<Partial<Config>>(
    () => ({
      ...CONFIG,
      toImageButtonOptions: { filename: ariaLabel.replace(/[\\/:*?"<>|]/g, "-"), scale: 2 },
    }),
    [ariaLabel]
  );
  return (
    <div role="img" aria-label={ariaLabel} className="h-full w-full">
      <Plot
        data={figure.data as Data[]}
        layout={layout}
        config={config}
        useResizeHandler
        className="h-full w-full"
        style={FULL_SIZE}
      />
    </div>
  );
});
