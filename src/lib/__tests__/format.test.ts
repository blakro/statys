import { describe, expect, it } from "vitest";
import {
  formatCoefficient,
  formatCount,
  formatExact,
  formatInterval,
  formatNumber,
  formatP,
  formatPEquals,
  formatPercent,
  formatStatistic,
  nonBreaking,
  plural,
} from "../format";

/** Espace insécable, écrite explicitement pour que les attentes restent lisibles. */
const nb = (s: string) => s.replace(/_/g, "\u00a0");

describe("formatNumber", () => {
  it("adapte la précision à la grandeur", () => {
    expect(formatNumber(1234567.891234)).toBe(nb("1_234_567,89"));
    expect(formatNumber(12.345678)).toBe("12,3457");
    expect(formatNumber(0.0000123456)).toBe("0,0000123");
    expect(formatNumber(-0.5)).toBe("-0,5");
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(-0)).toBe("0");
    expect(formatExact(1234.123456)).toBe(nb("1_234,123456"));
  });

  it("rend un tiret quand la valeur n'existe pas", () => {
    for (const v of [null, undefined, NaN, Infinity]) expect(formatNumber(v)).toBe("—");
  });

  it("n'utilise pas l'espace fine, presque invisible à l'écran", () => {
    expect(formatCount(1234567)).toBe(nb("1_234_567"));
    expect(formatNumber(98765)).not.toMatch(/\u202f/);
  });
});

describe("p-values", () => {
  it("ne descend pas sous 0,001 et reste lisible", () => {
    expect(formatP(4.57e-30)).toBe(nb("<_0,001"));
    expect(formatP(0.0321)).toBe("0,032");
    expect(formatP(null)).toBe("—");
  });

  it("montre de quel côté du seuil de 5 % on se trouve", () => {
    expect(formatP(0.0499)).toBe("0,0499");
    expect(formatP(0.0502)).toBe("0,0502");
  });

  it("n'écrit jamais « p = < 0,001 »", () => {
    expect(formatPEquals(1e-9)).toBe(nb("p_<_0,001"));
    expect(formatPEquals(0.0321)).toBe(nb("p_=_0,032"));
  });
});

describe("autres formats", () => {
  it("pourcentages, coefficients et intervalles", () => {
    expect(formatPercent(12.345)).toBe(nb("12,3_%"));
    expect(formatPercent(0.004)).toBe(nb("<_0,1_%"));
    expect(formatPercent(0)).toBe(nb("0_%"));
    expect(formatCoefficient(-0.82492)).toBe("-0,8249");
    expect(formatCoefficient(-0.82492, 2)).toBe("-0,82");
    expect(formatCoefficient(-0.0000021)).toBe("0");
    expect(formatCoefficient(null)).toBe("—");
    expect(formatInterval([1.5, 2000.123])).toBe(nb("[1,5_; 2_000,12]"));
    expect(formatInterval(null)).toBe("—");
  });

  it("statistique d'un test et degrés de liberté", () => {
    expect(formatStatistic("χ²", { statistic: 12.34567, df: [4] })).toBe("χ² = 12,3457, ddl = 4");
    expect(formatStatistic("F", { statistic: 5.1, df: [2, 117.25] })).toBe(
      nb("F = 5,1, ddl = 2_; 117,25")
    );
    expect(formatStatistic("U", { statistic: 12, df: null })).toBe("U = 12");
    expect(formatStatistic("odds ratio", { statistic: null, df: null })).toBe("odds ratio = infini");
  });

  it("accorde au pluriel à partir de 2", () => {
    expect(plural(0, "ligne")).toBe("0 ligne");
    expect(plural(1, "ligne")).toBe("1 ligne");
    expect(plural(2, "ligne exclue", "lignes exclues")).toBe("2 lignes exclues");
  });
});

describe("nonBreaking", () => {
  it("attache guillemets et ponctuation double au mot voisin", () => {
    expect(nonBreaking("Écart net : « A » dépasse « B » (r = 0,8) ; fin.")).toBe(
      nb("Écart net_: «_A_» dépasse «_B_» (r_=_0,8)_; fin.")
    );
  });
});
