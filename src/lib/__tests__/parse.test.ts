import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { numericValues } from "../bivariate-prep";
import { DEFAULT_IMPORT_OPTIONS, ImportOptions } from "../dataset";
import { MAX_ROWS, parseFile } from "../parse";

const parse = (name: string, buffer: ArrayBuffer, options: Partial<ImportOptions> = {}) =>
  parseFile(name, buffer, { ...DEFAULT_IMPORT_OPTIONS, ...options });

const csv = (text: string, options?: Partial<ImportOptions>) =>
  parse("test.csv", new TextEncoder().encode(text).buffer as ArrayBuffer, options);

describe("import CSV — écriture des nombres", () => {
  it("lit de la même façon tous les montants d'une colonne à milliers en point", async () => {
    const ds = await csv("montant\n950.000\n1.250.000\n12.500.000\n75.000");
    expect(numericValues(ds, "montant")).toEqual([950000, 1250000, 12500000, 75000]);
    expect(ds.columns[0].ambiguousExample).toBeUndefined();
  });

  it("lit de la même façon tous les montants d'une colonne à milliers en virgule", async () => {
    const ds = await csv('id;montant\n1;950,000\n2;1,250,000\n3;75,000');
    expect(numericValues(ds, "montant")).toEqual([950000, 1250000, 75000]);
  });

  it("tranche une colonne ambiguë par les autres colonnes, et le signale", async () => {
    const ds = await csv("montant;taux\n950.000;7.5\n120.500;8.25");
    expect(numericValues(ds, "montant")).toEqual([950, 120.5]);
    expect(ds.columns[0].ambiguousExample).toBe("950.000");
    expect(ds.columns[1].ambiguousExample).toBeUndefined();
  });

  it("lit à la française une colonne ambiguë que rien ne tranche, et le signale", async () => {
    const ds = await csv("agence;montant\nNiamey;950.000\nZinder;120.500");
    expect(numericValues(ds, "montant")).toEqual([950000, 120500]);
    expect(ds.columns[1].ambiguousExample).toBe("950.000");
  });

  it("présume l'écriture anglo-saxonne dans un fichier délimité par des virgules", async () => {
    const ds = await csv('agence,montant\nNiamey,"950,000"\nZinder,"120,500"');
    expect(numericValues(ds, "montant")).toEqual([950000, 120500]);
  });

  it("applique strictement le séparateur imposé par l'utilisateur", async () => {
    const ds = await csv("montant;x\n950.000;a\n120.500;b", { decimalSeparator: "." });
    expect(numericValues(ds, "montant")).toEqual([950, 120.5]);
    expect(ds.columns[0].ambiguousExample).toBeUndefined();
  });
});

describe("import CSV — structure du fichier", () => {
  it("accepte un fichier d'une seule colonne sans couper les décimales", async () => {
    const ds = await csv("taux\n1,5\n2,25\n3,75");
    expect(ds.columns.map((c) => c.name)).toEqual(["taux"]);
    expect(numericValues(ds, "taux")).toEqual([1.5, 2.25, 3.75]);
  });

  it("donne un nom unique à chaque colonne", async () => {
    const ds = await csv("a;a;a (2);;constructor\n1;2;3;4;5");
    const names = ds.columns.map((c) => c.name);
    expect(names).toEqual(["a", "a (3)", "a (2)", "Colonne 4", "constructor"]);
  });

  it("ignore les lignes de titre et le dit", async () => {
    const ds = await csv(
      "Portefeuille au 31/12/2024\n\nagence;montant;statut\nNiamey;1200;sain\nZinder;900;impayé"
    );
    expect(ds.columns.map((c) => c.name)).toEqual(["agence", "montant", "statut"]);
    expect(ds.rows).toHaveLength(2);
    expect(ds.warnings).toEqual([expect.stringContaining("Portefeuille au 31/12/2024")]);
  });

  it("ne prend pas un en-tête incomplet pour un titre", async () => {
    const ds = await csv("agence;;\nNiamey;1200;sain\nZinder;900;impayé\nMaradi;5;sain");
    expect(ds.columns.map((c) => c.name)).toEqual(["agence", "Colonne 2", "Colonne 3"]);
    expect(ds.rows).toHaveLength(3);
    expect(ds.warnings).toEqual([]);
  });

  it("conserve les valeurs au-delà de l'en-tête et le signale", async () => {
    const ds = await csv("a;b\n1;2\n3;4;surplus\n5;6");
    expect(ds.columns.map((c) => c.name)).toEqual(["a", "b", "Colonne 3"]);
    expect(ds.rows[1]).toEqual(["3", "4", "surplus"]);
    expect(ds.warnings).toEqual([expect.stringContaining("Colonne 3")]);
  });

  it("écarte la colonne vide créée par un délimiteur en fin de ligne", async () => {
    const ds = await csv("a;b;\n1;2;\n3;4;");
    expect(ds.columns.map((c) => c.name)).toEqual(["a", "b"]);
    expect(ds.warnings).toEqual([]);
  });

  it("signale un fichier tronqué", async () => {
    const ds = await csv("x\n" + "1\n".repeat(MAX_ROWS + 1));
    expect(ds.rows).toHaveLength(MAX_ROWS);
    expect(ds.warnings).toEqual([expect.stringContaining("Fichier tronqué")]);
  });

  it("refuse un fichier sans ligne de données", async () => {
    await expect(csv("a;b;c")).rejects.toThrow("aucune ligne de données");
    await expect(csv("")).rejects.toThrow("vide");
  });
});

describe("import CSV — encodage", () => {
  it("reconnaît UTF-8 (avec marque d'ordre), Windows-1252 et UTF-16", async () => {
    const text = "catégorie;montant\nPrêt;1";
    const bytes = {
      utf8: [0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)],
      latin1: Array.from(text, (ch) => ch.charCodeAt(0)),
      utf16: [0xff, 0xfe, ...Array.from(text, (ch) => [ch.charCodeAt(0), 0]).flat()],
    };
    for (const content of Object.values(bytes)) {
      const ds = await parse("test.csv", new Uint8Array(content).buffer);
      expect(ds.columns.map((c) => c.name)).toEqual(["catégorie", "montant"]);
      expect(ds.rows[0]).toEqual(["Prêt", "1"]);
    }
  });
});

describe("import Excel", () => {
  type Cells = Record<string, XLSX.CellObject>;
  const text = (v: string): XLSX.CellObject => ({ t: "s", v });
  const num = (v: number, z?: string): XLSX.CellObject => ({ t: "n", v, ...(z ? { z } : {}) });

  function workbook(sheets: Record<string, Cells>, date1904 = false): ArrayBuffer {
    return XLSX.write(
      {
        SheetNames: Object.keys(sheets),
        Sheets: sheets,
        Workbook: { WBProps: { date1904 } },
      },
      { type: "array", bookType: "xlsx" }
    );
  }

  it("lit une date au bon jour, quel que soit le fuseau du navigateur", async () => {
    const buffer = workbook({
      Feuille1: {
        "!ref": "A1:B3" as never,
        A1: text("date_octroi"),
        B1: text("horodatage"),
        A2: num(45306, "dd/mm/yyyy"),
        B2: num(45306.75, "dd/mm/yyyy hh:mm"),
        A3: num(45474, "dd/mm/yyyy"),
        B3: num(45474.25, "dd/mm/yyyy hh:mm"),
      },
    });
    const ds = await parse("dates.xlsx", buffer);
    expect(ds.columns.map((c) => c.type)).toEqual(["date", "date"]);
    expect(ds.rows).toEqual([
      [new Date(2024, 0, 15), new Date(2024, 0, 15, 18)],
      [new Date(2024, 6, 1), new Date(2024, 6, 1, 6)],
    ]);
  });

  it("respecte le calendrier 1904 des classeurs Mac", async () => {
    const buffer = workbook(
      { F: { "!ref": "A1:A2" as never, A1: text("d"), A2: num(45306 - 1462, "dd/mm/yyyy") } },
      true
    );
    expect((await parse("mac.xlsx", buffer)).rows).toEqual([[new Date(2024, 0, 15)]]);
  });

  it("garde les zéros initiaux des codes et le texte des heures", async () => {
    const buffer = workbook({
      F: {
        "!ref": "A1:C2" as never,
        A1: text("code_agence"),
        B1: text("heure"),
        C1: text("montant"),
        A2: num(125, "00000"),
        B2: num(0.5, "hh:mm"),
        C2: num(1250000.5, "#,##0.00"),
      },
    });
    const ds = await parse("codes.xlsx", buffer);
    expect(ds.rows).toEqual([["00125", "12:00", 1250000.5]]);
    expect(ds.columns[0].type).not.toBe("numeric");
    expect(ds.columns[2].type).toBe("numeric");
  });

  it("traite une erreur de calcul comme une valeur manquante", async () => {
    const buffer = workbook({
      F: { "!ref": "A1:A3" as never, A1: text("ratio"), A2: { t: "e", v: 0x07 }, A3: num(2) },
    });
    // La ligne ne contient que l'erreur : elle est vide et disparaît.
    expect((await parse("erreurs.xlsx", buffer)).rows).toEqual([[2]]);
  });

  it("saute une page de garde et lit la feuille choisie", async () => {
    const data: Cells = {
      "!ref": "A1:B2" as never,
      A1: text("agence"),
      B1: text("montant"),
      A2: text("Niamey"),
      B2: num(5),
    };
    const buffer = workbook({
      Garde: { "!ref": "A1:A1" as never, A1: text("Rapport mensuel") },
      Données: data,
      Autre: { ...data, B2: num(9) },
    });
    const auto = await parse("classeur.xlsx", buffer);
    expect(auto.resolvedOptions.sheetName).toBe("Données");
    const chosen = await parse("classeur.xlsx", buffer, { sheetName: "Autre" });
    expect(chosen.rows).toEqual([["Niamey", 9]]);
    await expect(parse("classeur.xlsx", buffer, { sheetName: "Garde" })).rejects.toThrow("Garde");
  });

  it("lit un classeur piégé sans contaminer la page", async () => {
    const A1 = { ...text("agence"), c: [{ a: "auteur", t: "à vérifier" }] };
    const buffer = workbook({ F: { "!ref": "A1:A2" as never, A1, A2: text("Zinder") } });
    // Commentaire rattaché à « __proto__ » et non à une cellule : avec xlsx < 0.19.3
    // (CVE-2023-30533), tous les objets de la page recevaient une propriété « c ».
    const zip = XLSX.CFB.read(new Uint8Array(buffer), { type: "array" });
    const comments = XLSX.CFB.find(zip, "/xl/comments1.xml");
    const xml = new TextDecoder().decode(new Uint8Array(comments.content));
    expect(xml).toContain('ref="A1"');
    comments.content = new TextEncoder().encode(xml.replace('ref="A1"', 'ref="__proto__"'));
    comments.size = comments.content.length;

    const ds = await parse("piege.xlsx", XLSX.CFB.write(zip, { type: "array", fileType: "zip" }));
    expect(ds.rows).toEqual([["Zinder"]]);
    expect("c" in {}).toBe(false);
  });
});
