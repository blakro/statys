"use client";

import { formatCount, plural } from "@/lib/format";
import { canExportPdf } from "@/lib/roles";
import { useSession } from "@/lib/store";
import type { SessionIdentity } from "@/components/RoleProvider";

/** Lancement de l'export, son avancement et son résultat. */
export function ReportExportCard({ identity }: { identity: SessionIdentity }) {
  const { reportEntries, reportPhase: phase, generateReport } = useSession();
  const included = reportEntries.filter((e) => e.included).length;
  const allowed = canExportPdf(identity.role);
  const busy = phase.step === "charts" || phase.step === "assembling";

  return (
    <div className="card p-5">
      {!allowed && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Votre rôle « Lecteur seul » ne permet pas d&apos;exporter de rapport. Demandez à un
          administrateur de votre institution de vous passer « Analyste ».
        </p>
      )}
      <button
        type="button"
        onClick={() => generateReport(identity)}
        disabled={busy || included === 0 || !allowed}
        className="btn-primary w-full"
      >
        {phase.step === "charts"
          ? `Génération des graphiques (${phase.done}/${phase.total})…`
          : phase.step === "assembling"
            ? "Assemblage du PDF…"
            : `Générer le rapport PDF (${plural(included, "section")})`}
      </button>
      <p className="mt-2 text-xs text-slate-500">
        Vous pouvez changer d&apos;onglet pendant la génération : le téléchargement démarrera tout
        seul. Structure : page de garde, sommaire, synthèse ou résumé, une section par analyse,
        méthodologie, annexes.
      </p>
      {phase.step === "done" && (
        <p
          role="status"
          className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700"
        >
          Rapport généré ({formatCount(Math.ceil(phase.size / 1024))} Ko).{" "}
          <a href={phase.url} download={phase.fileName} className="font-medium underline">
            Télécharger à nouveau
          </a>
        </p>
      )}
      {phase.step === "error" && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {phase.message}
        </p>
      )}
    </div>
  );
}
