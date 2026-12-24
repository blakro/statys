"use client";

import { useState } from "react";
import type { ReportForm } from "@/lib/report-export";
import { useSession } from "@/lib/store";

/** Devises proposées à l'export. */
const CURRENCIES = [
  ["XOF", "FCFA (franc CFA — XOF)"],
  ["EUR", "Euro (€)"],
  ["USD", "Dollar US ($)"],
  ["none", "Aucune"],
] as const;

/** Le logo part dans la requête avec les graphiques : il doit rester léger. */
const MAX_LOGO_BYTES = 500_000;

type TextField = "bankName" | "reportTitle" | "author" | "location";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  );
}

/** Personnalisation du rapport : page de garde, devise, note de synthèse. */
export function ReportFormCard({ orgName }: { orgName: string }) {
  const { reportForm: form, updateReportForm: update } = useSession();
  const [logoError, setLogoError] = useState<string | null>(null);

  function readLogo(file: File | undefined) {
    setLogoError(null);
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setLogoError("Format non géré : utilisez un PNG ou un JPEG.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError("Logo trop volumineux (500 Ko max).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => update({ logoDataUri: String(reader.result) });
    reader.onerror = () => setLogoError("Lecture du fichier impossible.");
    reader.readAsDataURL(file);
  }

  const text = (key: TextField, placeholder: string) => (
    <input
      className="input"
      value={form[key]}
      onChange={(e) => update({ [key]: e.target.value } satisfies Partial<ReportForm>)}
      placeholder={placeholder}
    />
  );

  return (
    <div className="card space-y-4 p-5">
      <h2 className="text-sm font-semibold text-navy-950">Personnalisation</h2>
      <Field label="Établissement (page de garde)">
        {text("bankName", orgName || "Banque de Démonstration")}
      </Field>
      <div>
        <span className="mb-1 block text-sm font-medium text-slate-700">
          Logo (page de garde, optionnel)
        </span>
        {form.logoDataUri ? (
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- data URI local, pas d'optimisation next/image possible */}
            <img
              src={form.logoDataUri}
              alt="Aperçu du logo"
              className="h-10 max-w-32 rounded border border-slate-200 bg-white object-contain p-1"
            />
            <button
              type="button"
              onClick={() => update({ logoDataUri: "" })}
              className="text-xs text-slate-500 hover:text-red-600"
            >
              Retirer
            </button>
          </div>
        ) : (
          <input
            type="file"
            accept="image/png,image/jpeg"
            onChange={(e) => {
              readLogo(e.target.files?.[0]);
              e.target.value = "";
            }}
            className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-50"
            aria-label="Logo de l'établissement (PNG ou JPEG, 500 Ko max)"
          />
        )}
        {logoError && (
          <p role="alert" className="mt-1 text-xs text-red-600">
            {logoError}
          </p>
        )}
      </div>
      <Field label="Titre du rapport">
        {text("reportTitle", "Analyse du portefeuille crédit — T3 2026")}
      </Field>
      <div className="grid grid-cols-[1fr_auto] gap-4">
        <Field label="Auteur">{text("author", "Direction des risques")}</Field>
        <Field label="Couleur">
          <input
            type="color"
            value={form.accentColor}
            onChange={(e) => update({ accentColor: e.target.value })}
            className="h-11 w-16 cursor-pointer rounded-lg border border-slate-300"
            aria-label="Couleur d'accent du rapport"
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Lieu">{text("location", "Niamey")}</Field>
        <Field label="Devise">
          <select
            className="input"
            value={form.currency}
            onChange={(e) => update({ currency: e.target.value })}
            aria-label="Devise du rapport"
          >
            {CURRENCIES.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Note du résumé exécutif (optionnel)">
        <textarea
          className="input min-h-[70px]"
          value={form.execNote}
          onChange={(e) => update({ execNote: e.target.value })}
          placeholder="Contexte, périmètre, avertissements…"
        />
      </Field>
    </div>
  );
}
