import { describe, expect, it } from "vitest";
import {
  collectDecimalEvidence,
  convertCell,
  detectColumnType,
  majorityDecimal,
  parseDate,
  parseNumber,
  sampleColumn,
} from "../detect";

describe("parseNumber (formats français et anglo-saxons)", () => {
  it("lit la virgule décimale française", () => {
    expect(parseNumber("1234,56", "auto")).toBe(1234.56);
    expect(parseNumber("-0,5", "auto")).toBe(-0.5);
  });

  it("lit les milliers en espace (y compris insécable)", () => {
    expect(parseNumber("1 234,56", "auto")).toBe(1234.56);
    expect(parseNumber("12 345", "auto")).toBe(12345);
    expect(parseNumber("1 234 567,89", "auto")).toBe(1234567.89);
  });

  it("lit le format anglo-saxon quand les deux séparateurs sont présents", () => {
    expect(parseNumber("1,234.56", "auto")).toBe(1234.56);
    expect(parseNumber("1.234,56", "auto")).toBe(1234.56);
  });

  it("respecte un séparateur décimal forcé", () => {
    expect(parseNumber("1.234", ",")).toBe(1234); // point = milliers
    expect(parseNumber("1.234", ".")).toBe(1.234);
  });

  it("applique la règle de la colonne aux seules écritures ambiguës", () => {
    expect(parseNumber("950.000", "auto,")).toBe(950000);
    expect(parseNumber("950.000", "auto.")).toBe(950);
    expect(parseNumber("950,000", "auto,")).toBe(950);
    expect(parseNumber("950,000", "auto.")).toBe(950000);
    // Sans ambiguïté, l'écriture l'emporte sur la règle de la colonne.
    expect(parseNumber("1.250.000", "auto.")).toBe(1250000);
    expect(parseNumber("7.5", "auto,")).toBe(7.5);
    expect(parseNumber("0.125", "auto,")).toBe(0.125);
  });

  it("ignore l'unité et accepte le signe moins typographique", () => {
    expect(parseNumber("950 000 FCFA", "auto")).toBe(950000);
    expect(parseNumber("1 250 000 F CFA", "auto")).toBe(1250000);
    expect(parseNumber("1 250,50 €", "auto")).toBe(1250.5);
    expect(parseNumber("12,5 %", "auto")).toBe(12.5);
    expect(parseNumber("\u2212 350", "auto")).toBe(-350);
  });

  it("lit la notation scientifique", () => {
    expect(parseNumber("1,5e3", "auto")).toBe(1500);
    expect(parseNumber("2E-2", "auto")).toBe(0.02);
  });

  it("rejette les chaînes non numériques", () => {
    expect(parseNumber("abc", "auto")).toBeNull();
    expect(parseNumber("12abc", "auto")).toBeNull();
    expect(parseNumber("1,23,4", "auto")).toBeNull();
  });
});

describe("parseDate", () => {
  it("lit les dates ISO et françaises", () => {
    expect(parseDate("2024-03-15")?.getFullYear()).toBe(2024);
    const fr = parseDate("15/03/2024");
    expect(fr?.getDate()).toBe(15);
    expect(fr?.getMonth()).toBe(2);
  });

  it("lit une date sans heure à minuit, heure locale, dans tous les fuseaux", () => {
    expect(parseDate("2024-03-15")).toEqual(new Date(2024, 2, 15));
    expect(parseDate("15/03/2024")).toEqual(new Date(2024, 2, 15));
    expect(parseDate("2024-03-15 18:30")).toEqual(new Date(2024, 2, 15, 18, 30));
    expect(parseDate("2024-03-15T18:30:05.123Z")).toEqual(new Date(2024, 2, 15, 18, 30, 5));
  });

  it("lit les années sur deux chiffres comme Excel", () => {
    expect(parseDate("15/03/24")?.getFullYear()).toBe(2024);
    expect(parseDate("15/03/85")?.getFullYear()).toBe(1985);
  });

  it("rejette les dates impossibles", () => {
    expect(parseDate("31/02/2024")).toBeNull();
    expect(parseDate("2024-02-31")).toBeNull();
    expect(parseDate("2024-03-15 25:00")).toBeNull();
    expect(parseDate("15/13/2024")).toBeNull();
    expect(parseDate("banane")).toBeNull();
  });
});

describe("séparateur décimal d'une colonne", () => {
  it("se déduit des écritures qui n'ont qu'une lecture possible", () => {
    expect(collectDecimalEvidence(["950.000", "1.250.000", "", null, "abc", "12"])).toEqual({
      comma: 1,
      dot: 0,
      ambiguousExample: "950.000",
    });
    expect(collectDecimalEvidence(["7.5", "1,250.00", "0.125"])).toMatchObject({ comma: 0, dot: 3 });
  });

  it("suit la majorité, ou la valeur par défaut faute de preuve", () => {
    expect(majorityDecimal({ comma: 3, dot: 1 }, ".")).toBe(",");
    expect(majorityDecimal({ comma: 0, dot: 2 }, ",")).toBe(".");
    expect(majorityDecimal({ comma: 0, dot: 0 }, ".")).toBe(".");
  });
});

describe("sampleColumn", () => {
  it("couvre tout le fichier, pas seulement les premières lignes", () => {
    const rows = Array.from({ length: 10000 }, (_, i) => [i < 9000 ? "" : String(i)]);
    const sample = sampleColumn(rows, 0, 500);
    expect(sample).toHaveLength(500);
    const early = Array.from({ length: 10000 }, (_, i) => [i < 5000 ? "a" : "b"]);
    expect(new Set(sampleColumn(early, 0, 100))).toEqual(new Set(["a", "b"]));
  });
});

describe("detectColumnType", () => {
  it("détecte une colonne numérique au format français", () => {
    expect(detectColumnType(["1 234,5", "0,7", "-12", "8", ""], "auto")).toBe("numeric");
  });

  it("détecte une colonne de dates", () => {
    expect(detectColumnType(["01/01/2023", "15/06/2023", "31/12/2023"], "auto")).toBe("date");
  });

  it("détecte une colonne catégorielle", () => {
    const values = Array.from({ length: 100 }, (_, i) => (i % 3 === 0 ? "Oui" : "Non"));
    expect(detectColumnType(values, "auto")).toBe("categorical");
  });

  it("un code 0/1 est détecté numérique (convertible manuellement)", () => {
    expect(detectColumnType(["0", "1", "1", "0"], "auto")).toBe("numeric");
  });

  it("ne prend pas un code pour une quantité", () => {
    expect(detectColumnType(["00125", "00340", "01200"], "auto")).not.toBe("numeric");
    expect(detectColumnType(["1234567890123456", "9876543210987654"], "auto")).not.toBe("numeric");
    expect(detectColumnType(["0", "0,5", "12"], "auto")).toBe("numeric");
  });

  it("n'additionne pas des devises différentes", () => {
    expect(detectColumnType(["950 000 FCFA", "1 200 XOF"], "auto")).toBe("numeric");
    expect(detectColumnType(["950 000 FCFA", "1 200 €"], "auto")).not.toBe("numeric");
  });

  it("les valeurs manquantes n'influencent pas la détection", () => {
    expect(detectColumnType(["NA", "", "3,14", "2,72", null], "auto")).toBe("numeric");
    expect(detectColumnType(["#DIV/0!", "#N/D", "3,14"], "auto")).toBe("numeric");
  });
});

describe("convertCell", () => {
  it("convertit selon le type effectif de la colonne", () => {
    expect(convertCell("1,5", "numeric", "auto")).toBe(1.5);
    expect(convertCell("1", "categorical", "auto")).toBe("1");
    expect(convertCell("15/03/2024", "date", "auto")).toBeInstanceOf(Date);
  });

  it("donne un libellé français aux dates et aux booléens traités comme modalités", () => {
    expect(convertCell(new Date(2024, 0, 15), "categorical")).toBe("2024-01-15");
    expect(convertCell(true, "categorical")).toBe("Vrai");
    expect(convertCell(false, "text")).toBe("Faux");
  });

  it("retourne null pour les valeurs manquantes ou invalides", () => {
    expect(convertCell("", "numeric", "auto")).toBeNull();
    expect(convertCell("N/A", "numeric", "auto")).toBeNull();
    expect(convertCell("abc", "numeric", "auto")).toBeNull();
  });
});
