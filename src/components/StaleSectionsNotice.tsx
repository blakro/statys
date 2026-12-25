"use client";

import { nonBreaking } from "@/lib/format";
import { useSession } from "@/lib/store";

/** Sections retirées du rapport parce que les données lues ont changé depuis leur calcul. */
export function StaleSectionsNotice() {
  const staleEntries = useSession((s) => s.staleEntries);
  if (staleEntries.length === 0) return null;
  const several = staleEntries.length > 1;
  return (
    <p role="status" className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
      La lecture du fichier ou le choix des colonnes a changé : {several ? "ces sections ont été retirées" : "cette section a été retirée"}{" "}
      du rapport, car {several ? "leurs" : "ses"} chiffres n&apos;étaient plus à jour :{" "}
      {staleEntries.map((e) => nonBreaking(`« ${e.title} »`)).join(", ")}. Relancez{" "}
      {several ? "ces analyses" : "cette analyse"} pour {several ? "les" : "la"} remettre au rapport.
    </p>
  );
}
