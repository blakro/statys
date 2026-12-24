import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

const submit = (body: unknown) =>
  login(
    new NextRequest("https://statys.example/api/auth/login", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "secret-de-test");
  vi.stubEnv("DEMO_EMAIL", "Analyste@banque.ne");
  vi.stubEnv("DEMO_PASSWORD", "bon mot de passe");
});
afterEach(() => vi.unstubAllEnvs());

describe("connexion du mode démo", () => {
  it("ouvre une session, sans tenir compte de la casse de l'adresse", async () => {
    const response = await submit({ email: " analyste@BANQUE.ne ", password: "bon mot de passe" });
    expect(response.status).toBe(200);
    const cookie = response.cookies.get(SESSION_COOKIE)!;
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "lax", maxAge: 8 * 60 * 60 });
    expect((await verifySessionToken(cookie.value))?.email).toBe("analyste@banque.ne");
  });

  it.each([
    { email: "analyste@banque.ne", password: "Bon mot de passe" },
    { email: "autre@banque.ne", password: "bon mot de passe" },
    { email: "analyste@banque.ne" },
    { email: "analyste@banque.ne", password: ["bon mot de passe"] },
    null,
    "pas du JSON",
  ])("refuse %j", async (body) => {
    const response = await submit(body);
    expect(response.status).toBe(401);
    expect(response.cookies.get(SESSION_COOKIE)).toBeUndefined();
  });

  it.each(["AUTH_SECRET", "DEMO_EMAIL", "DEMO_PASSWORD"])("signale %s manquant", async (name) => {
    vi.stubEnv(name, "");
    const response = await submit({ email: "", password: "" });
    expect(response.status).toBe(500);
    expect((await response.json()).error).toContain("Connexion non configurée");
  });
});

it("déconnecte en restant sur l'adresse du navigateur", async () => {
  const response = await logout();
  expect([response.status, response.headers.get("location")]).toEqual([303, "/login"]);
  expect(response.cookies.get(SESSION_COOKIE)).toMatchObject({ value: "", maxAge: 0 });
});
