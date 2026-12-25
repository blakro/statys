import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_IMPORT_OPTIONS } from "../dataset";
import { parseFile } from "../parse";
import {
  buildPortfolio,
  defaultDimension,
  dimensions,
  meetsNorm,
  resolveColumns,
} from "../portfolio";

/**
 * Le jeu de démonstration (portefeuille de microcrédits fictif en FCFA) doit
 * passer par le pipeline d'import standard avec les bonnes détections : c'est lui
 * que verra un prospect en premier.
 */

const FILE_NAME = "portefeuille-microcredit-demo.csv";

async function loadDemo() {
  const buf = readFileSync(join(__dirname, "../../../public/demo", FILE_NAME));
  const buffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return parseFile(FILE_NAME, buffer, { ...DEFAULT_IMPORT_OPTIONS });
}

describe("jeu de démonstration FCFA", () => {
  it("se parse avec les détections attendues", async () => {
    const dataset = await loadDemo();

    expect(dataset.rows.length).toBe(640);
    expect(dataset.resolvedOptions.delimiter).toBe(";");
    expect(dataset.resolvedOptions.decimalSeparator).toBe(",");
    expect(dataset.warnings).toEqual([]);
    expect(Object.fromEntries(dataset.columns.map((c) => [c.name, c.type]))).toMatchObject({
      agence: "categorical",
      agent_credit: "categorical",
      produit: "categorical",
      type_pret: "categorical",
      sexe: "categorical",
      cycle: "numeric",
      montant_octroye_fcfa: "numeric",
      encours_fcfa: "numeric",
      jours_retard: "numeric",
      impaye_fcfa: "numeric",
      taux_annuel_pct: "numeric",
      duree_mois: "numeric",
      date_octroi: "date",
    });
  });

  it("donne un PAR par agence sans rien avoir à choisir", async () => {
    const dataset = await loadDemo();
    const used = resolveColumns(dataset, {});
    expect(used).toEqual({
      outstanding: "encours_fcfa",
      daysLate: "jours_retard",
      granted: "montant_octroye_fcfa",
    });
    const dimension = defaultDimension(dimensions(dataset, used));
    expect(dimension).toBe("agence");

    const { total, groups, skipped } = buildPortfolio(
      dataset,
      { outstanding: "encours_fcfa", daysLate: "jours_retard", granted: null },
      dimension
    );
    // Assez parlant pour une démonstration : une norme dépassée, deux respectées.
    expect(total.par.map((p, i) => meetsNorm(p, i))).toEqual([false, true, true]);
    expect(total.loans).toBe(610);
    expect(skipped).toEqual({ settled: 30, negative: 0, missing: 0 });
    expect(groups[0].label).toBe("Agadez");
  });
});
