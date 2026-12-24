import { describe, expect, it } from "vitest";
import { safeNextPath } from "../next-path";

const ORIGIN = "https://statys.example";

describe("safeNextPath", () => {
  it("garde une page du site, avec ses paramètres", () => {
    expect(safeNextPath("/app/rapport?a=1#b", ORIGIN)).toBe("/app/rapport?a=1#b");
  });

  it.each([
    null,
    "",
    "//example.com/phishing",
    "/\\example.com",
    "/\t/example.com",
    "https://example.com/app",
    "javascript:alert(1)",
    "//",
  ])("ne quitte jamais le site : %j", (next) => {
    expect(safeNextPath(next, ORIGIN)).toBe("/app/donnees");
  });
});
