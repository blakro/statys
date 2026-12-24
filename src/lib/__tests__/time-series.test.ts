import { describe, expect, it } from "vitest";
import { buildPeriodCrosstab } from "../bivariate-prep";
import { formatIsoDay } from "../detect";
import { timeFigure } from "../figures";
import {
  dateColumn,
  daysBetween,
  defaultTimeline,
  delays,
  partialPeriods,
  PeriodUnit,
  summarizePeriods,
  Timeline,
  timelines,
} from "../time-series";
import { makeDataset } from "./make-dataset";

const day = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const between = (first: string, last: string, unit: PeriodUnit): Timeline =>
  timelines([day(first), day(last)]).find((t) => t.unit === unit)!;
const units = (first: string, last: string, max?: number) =>
  timelines([day(first), day(last)], max).map((t) => t.unit);

describe("dateColumn", () => {
  it("lit les dates et met à part les absentes et les conventionnelles", () => {
    const ds = makeDataset(["d"], [
      ["15/03/2024"], ["2023-12-31"], [""], ["31/12/9999"], ["01/01/1900"], ["bientôt"],
      [new Date(2024, 5, 1)],
    ]);
    const column = dateColumn(ds, "d");
    expect(column).toMatchObject({ known: 3, missing: 2, implausible: 2 });
    expect(column.dates.map((d) => d && formatIsoDay(d))).toEqual([
      ...["2024-03-15", "2023-12-31", null, null, null, null, "2024-06-01"],
    ]);
    expect(column.range?.map(formatIsoDay)).toEqual(["2023-12-31", "2024-06-01"]);
  });

  it("n'a pas d'étendue quand aucune date n'est lisible", () => {
    expect(dateColumn(makeDataset(["d"], [[""], ["31/12/9999"]]), "d").range).toBeNull();
  });
});

describe("timelines", () => {
  it("couvre chaque période, sans trou ni doublon, changements d'heure et années bissextiles compris", () => {
    const days = between("2024-01-01", "2024-12-31", "day");
    expect(days.starts).toHaveLength(366);
    expect(new Set(days.starts.map(formatIsoDay)).size).toBe(366);
    expect(formatIsoDay(days.starts[365])).toBe("2024-12-31");
    const weeks = between("2024-01-01", "2024-12-31", "week");
    expect(weeks.starts.every((d) => d.getDay() === 1 && d.getHours() === 0)).toBe(true);
    expect(weeks.starts).toHaveLength(53);
  });

  it("commence les semaines le lundi, même si la première date est un dimanche", () => {
    expect(between("2024-03-10", "2024-03-11", "week").labels).toEqual([
      "sem. du 04/03/2024",
      "sem. du 11/03/2024",
    ]);
  });

  it("nomme mois, trimestres et années à la française", () => {
    expect(between("2023-11-20", "2024-02-03", "month").labels).toEqual([
      ...["nov. 2023", "déc. 2023", "janv. 2024", "févr. 2024"],
    ]);
    expect(between("2023-11-20", "2024-04-03", "quarter").labels).toEqual([
      ...["T4 2023", "T1 2024", "T2 2024"],
    ]);
    expect(between("2023-11-20", "2024-04-03", "year").labels).toEqual(["2023", "2024"]);
  });

  it("ne propose que des découpages lisibles : au moins 2 périodes, au plus le maximum", () => {
    expect(units("2024-03-05", "2024-03-05")).toEqual([]);
    expect(units("2024-03-05", "2024-03-20")).toEqual(["day", "week"]);
    expect(units("2020-01-01", "2024-12-31")).toEqual(["week", "month", "quarter", "year"]);
    expect(units("2022-01-01", "2024-12-31", 30)).toEqual(["quarter", "year"]);
  });

  it("propose d'emblée le plus fin qui reste lisible", () => {
    const choose = (first: string, last: string) =>
      defaultTimeline(timelines([day(first), day(last)]), 40)?.unit;
    expect(choose("2024-01-01", "2024-01-31")).toBe("day");
    expect(choose("2024-01-01", "2024-06-30")).toBe("week");
    expect(choose("2022-01-01", "2024-12-31")).toBe("month");
    expect(choose("2015-01-01", "2024-12-31")).toBe("quarter");
    expect(choose("1950-01-01", "2024-12-31")).toBe("year");
  });
});

describe("summarizePeriods", () => {
  const dates = [day("2024-01-05"), day("2024-01-20"), day("2024-03-01"), null, day("2024-03-31")];
  const months = between("2024-01-05", "2024-03-31", "month");

  it("compte les lignes, y compris les périodes où rien ne s'est passé", () => {
    expect(summarizePeriods(dates, months).map((p) => p.count)).toEqual([2, 0, 2]);
  });

  it("ne résume que les lignes où date et valeur sont connues", () => {
    expect(summarizePeriods(dates, months, [10, 30, 0, 99, null])).toEqual([
      { count: 2, sum: 40, mean: 20, median: 20 },
      { count: 0, sum: 0, mean: null, median: null },
      { count: 1, sum: 0, mean: 0, median: 0 },
    ]);
  });

  it("range chaque jour dans une période et une seule, changements d'heure compris", () => {
    const year = between("2023-10-01", "2024-10-31", "day").starts.map((d) => {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
    });
    for (const timeline of timelines([year[0], year[year.length - 1]])) {
      const total = summarizePeriods(year, timeline).reduce((sum, p) => sum + p.count, 0);
      expect([timeline.unit, total]).toEqual([timeline.unit, 397]);
    }
  });

  it("calcule la médiane quel que soit l'ordre des lignes", () => {
    const january = [day("2024-01-01"), day("2024-01-02"), day("2024-01-03"), day("2024-02-01")];
    const [first] = summarizePeriods(january, between("2024-01-01", "2024-02-01", "month"), [9, 1, 6, 0]);
    expect(first.median).toBe(6);
  });

  it("tient compte de l'heure sans changer de jour", () => {
    const evening = [new Date(2024, 0, 31, 23, 59), new Date(2024, 1, 1, 0, 0)];
    const timeline = timelines([evening[0], evening[1]]).find((t) => t.unit === "month")!;
    expect(summarizePeriods(evening, timeline).map((p) => p.count)).toEqual([1, 1]);
  });
});

describe("partialPeriods", () => {
  const partial = (first: string, last: string, unit: PeriodUnit) =>
    partialPeriods([day(first), day(last)], between(first, last, unit));

  it("signale un extrait arrêté en cours de période", () => {
    expect(partial("2024-01-02", "2024-06-10", "month")).toEqual([
      "juin 2024 (jusqu'au 10/06/2024)",
    ]);
    expect(partial("2023-09-15", "2024-12-30", "year")).toEqual(["2023 (à partir du 15/09/2023)"]);
  });

  it("ne s'inquiète pas de quelques jours sans opération en début ou en fin de période", () => {
    expect(partial("2024-01-04", "2024-06-27", "month")).toEqual([]);
    expect(partial("2024-01-04", "2024-06-27", "day")).toEqual([]);
  });
});

describe("delays", () => {
  it("compte des jours de calendrier, même quand l'heure change", () => {
    expect(daysBetween(day("2024-03-09"), day("2024-03-11"))).toBe(2);
    expect(daysBetween(new Date(2024, 2, 9, 23, 0), new Date(2024, 2, 10, 1, 0))).toBe(1);
  });

  const asked = [day("2024-01-01"), day("2024-01-10"), day("2024-02-01"), null, day("2024-05-01")];
  const paid = [day("2024-01-15"), day("2024-01-10"), day("2024-01-31"), day("2024-01-01"), day("2024-05-03")];

  it("mesure le délai dans le sens le plus fréquent, quel que soit l'ordre des variables", () => {
    const expected = { days: [14, 0, -1, null, 2], negative: 1 };
    expect(delays(asked, paid)).toEqual({ ...expected, reversed: false });
    expect(delays(paid, asked)).toEqual({ ...expected, reversed: true });
  });
});

describe("buildPeriodCrosstab", () => {
  it("garde les périodes dans l'ordre du temps et retire celles qui sont vides", () => {
    const ds = makeDataset(["d", "statut"], [
      ["05/04/2024", "Sain"], ["06/04/2024", "Sain"], ["07/04/2024", "Douteux"],
      ["01/01/2024", "Sain"], ["02/02/2024", ""], ["", "Sain"],
    ]);
    const { dates } = dateColumn(ds, "d");
    const table = buildPeriodCrosstab(dates, between("2024-01-01", "2024-04-07", "month"), ds, "statut");
    expect(table).toEqual({
      rowLabels: ["janv. 2024", "avr. 2024"],
      colLabels: ["Sain", "Douteux"],
      observed: [[1, 0], [2, 1]],
      excluded: 2,
      total: 4,
      tooManyModalities: false,
    });
  });
});

describe("timeFigure", () => {
  const { labels: periods } = between("2024-01-05", "2024-04-07", "month");
  const base = { title: "t", dateName: "d", measure: "Montant", periods, values: [5, null, 7, 9] };

  it("empile ce qui se cumule et relie ce qui se moyenne, sans combler les périodes vides", () => {
    const [bars] = timeFigure({ ...base, additive: true, trend: null }).data;
    expect(bars).toMatchObject({ type: "bar", x: ["janv. 2024", "févr. 2024", "mars 2024", "avr. 2024"] });
    const [line] = timeFigure({ ...base, additive: false, trend: null }).data;
    expect(line).toMatchObject({ type: "scatter", y: [5, null, 7, 9] });
    expect(line).not.toHaveProperty("connectgaps");
  });

  it("ne nomme qu'une période sur n quand elles sont nombreuses, à intervalle régulier", () => {
    const ticks = (first: string, last: string, unit: PeriodUnit) => {
      const { labels } = between(first, last, unit);
      const values = labels.map(() => 1);
      const { layout } = timeFigure({ ...base, periods: labels, values, additive: true, trend: null });
      return layout.xaxis?.tickvals;
    };
    expect(ticks("2022-01-01", "2024-12-31", "month")?.slice(0, 3)).toEqual([
      ...["janv. 2022", "avr. 2022", "juil. 2022"],
    ]);
    for (const [last, unit] of [["2024-02-04", "day"], ["2025-01-31", "day"], ["2031-06-30", "week"]] as const) {
      expect(ticks("2024-01-01", last, unit)!.length).toBeLessThanOrEqual(12);
    }
  });

  it("trace la tendance à partir du rang des périodes", () => {
    const { data } = timeFigure({
      ...base, additive: false, trend: { slope: 2, intercept: 1, name: "Tendance" },
    });
    expect(data[1]).toMatchObject({ name: "Tendance", y: [1, 3, 5, 7] });
  });
});
