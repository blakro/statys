import Link from "next/link";

/** Écran d'un onglet tant qu'aucun fichier n'est importé. */
export function NoDataset({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="card mx-auto max-w-2xl px-8 py-16 text-center">
      <h1 className="text-xl font-semibold tracking-tight text-navy-950">{title}</h1>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">{children}</p>
      <Link href="/app/donnees" className="btn-primary mt-8">
        Importer un fichier
      </Link>
    </div>
  );
}
