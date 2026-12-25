"use client";

import { useSession } from "@/lib/store";
import { NoDataset } from "@/components/NoDataset";
import { useIdentity } from "@/components/RoleProvider";
import { StaleSectionsNotice } from "@/components/StaleSectionsNotice";
import { ReportExportCard } from "@/components/report/ReportExportCard";
import { ReportFormCard } from "@/components/report/ReportFormCard";
import { ReportSections } from "@/components/report/ReportSections";
import { StandardReportCard } from "@/components/report/StandardReportCard";

export default function RapportPage() {
  const dataset = useSession((s) => s.dataset);
  const identity = useIdentity();

  if (!dataset) {
    return (
      <NoDataset title="Rapport PDF">
        Importez un jeu de données puis effectuez des analyses : chacune deviendra une section du
        rapport.
      </NoDataset>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-navy-950">Rapport PDF</h1>
        <p className="mt-1 text-sm text-slate-500">
          Chaque analyse effectuée dans les onglets 2 à 4 devient une section. Choisissez celles à
          garder et leur ordre, personnalisez la page de garde, puis générez un PDF prêt à diffuser.
        </p>
      </div>

      <StaleSectionsNotice />
      <StandardReportCard dataset={dataset} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ReportSections dataset={dataset} />
        <div className="space-y-6">
          <ReportFormCard orgName={identity.orgName} />
          <ReportExportCard identity={identity} />
        </div>
      </div>
    </div>
  );
}
