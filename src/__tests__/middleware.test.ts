import { generateKeyPairSync, sign } from "node:crypto";
import { NextFetchEvent, NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";

const ORIGIN = "https://statys.example";
const ANALYSIS = "/api/py/univariate/numeric";
const EXPORT = "/api/py/report/pdf";

/** Le mode est choisi au chargement du module, selon les variables d'environnement. */
async function loadMiddleware() {
  vi.resetModules();
  const { default: middleware } = await import("@/middleware");
  return async (path: string, headers: Record<string, string> = {}) => {
    const request = new NextRequest(ORIGIN + path, { headers });
    return (await middleware(request, {} as NextFetchEvent))!;
  };
}

/** En-tête reçu par le moteur, une fois la requête transmise par Next. */
const forwarded = (response: Response, name: string) =>
  response.headers.get(`x-middleware-request-${name}`);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("mode démo", () => {
  let call: Awaited<ReturnType<typeof loadMiddleware>>;
  let cookie: string;

  beforeEach(async () => {
    vi.stubEnv("AUTH_SECRET", "secret-de-test");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "");
    call = await loadMiddleware();
    cookie = `${SESSION_COOKIE}=${await createSessionToken("cœur@banque.ne")}`;
  });

  it.each([ANALYSIS, EXPORT, "/api/%70y/health", "/API/py/health"])(
    "refuse %s sans session",
    async (path) => expect((await call(path)).status).toBe(401)
  );

  it("mène à la connexion, puis revient à la page demandée", async () => {
    const response = await call("/app/rapport");
    expect(response.headers.get("location")).toBe(`${ORIGIN}/login?next=%2Fapp%2Frapport`);
    expect((await call("/app/rapport", { cookie })).headers.get("location")).toBeNull();
  });

  it("refuse une session falsifiée ou signée avec un autre secret", async () => {
    const [payload, signature] = cookie.split("=")[1].split(".");
    const other = Buffer.from(JSON.stringify({ email: "x", exp: 9e9 })).toString("base64url");
    vi.stubEnv("AUTH_SECRET", "autre-secret");
    const foreign = await createSessionToken("cœur@banque.ne");
    vi.stubEnv("AUTH_SECRET", "secret-de-test");
    for (const token of [`${other}.${signature}`, `${payload}.`, `${payload}.%%%`, foreign]) {
      expect((await call(ANALYSIS, { cookie: `${SESSION_COOKIE}=${token}` })).status).toBe(401);
    }
  });

  it("ferme la session au bout de huit heures", async () => {
    vi.useFakeTimers({ now: Date.now() + 8 * 60 * 60 * 1000 - 60_000 });
    expect((await call(ANALYSIS, { cookie })).status).toBe(200);
    vi.setSystemTime(Date.now() + 120_000);
    expect((await call(ANALYSIS, { cookie })).status).toBe(401);
  });

  it("transmet l'identité vérifiée, pas celle que prétend le navigateur", async () => {
    const response = await call(EXPORT, { cookie, "x-statys-user": "autre", "x-statys-org": "org" });
    expect(decodeURI(forwarded(response, "x-statys-user")!)).toBe("cœur@banque.ne");
    expect(forwarded(response, "x-statys-org")).toBe("");
  });

  it("interdit aux pages de contacter un autre site ou d'y être intégrées", async () => {
    const policy = (await call("/")).headers.get("content-security-policy");
    expect(policy).toContain("default-src 'self';");
    expect(policy).toContain("frame-ancestors 'none'");
  });
});

describe("avec Clerk", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let call: Awaited<ReturnType<typeof loadMiddleware>>;

  /** Jeton de session Clerk (version 2), signé par une clé propre à ce test. */
  function session(role?: string) {
    const now = Math.floor(Date.now() / 1000);
    const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString("base64url");
    const claims = {
      ...{ v: 2, iss: "https://clerk.statys.example", sub: "user_1", sid: "sess_1", sts: "active" },
      ...{ iat: now - 5, nbf: now - 5, exp: now + 60 },
      ...(role && { o: { id: "org_1", slg: "banque", rol: role } }),
    };
    const content = `${encode({ alg: "RS256", typ: "JWT", kid: "ins_1" })}.${encode(claims)}`;
    const signature = sign("RSA-SHA256", Buffer.from(content), privateKey).toString("base64url");
    return { authorization: `Bearer ${content}.${signature}` };
  }

  beforeEach(async () => {
    const jwk = { ...publicKey.export({ format: "jwk" }), kid: "ins_1", alg: "RS256", use: "sig" };
    vi.stubGlobal("fetch", async () => Response.json({ keys: [jwk] }));
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", `pk_live_${btoa("clerk.statys.example$")}`);
    vi.stubEnv("CLERK_SECRET_KEY", "sk_live_test");
    vi.stubEnv("NEXT_PUBLIC_CLERK_SIGN_IN_URL", "/sign-in");
    call = await loadMiddleware();
  });

  it("refuse l'API sans session", async () => {
    expect((await call(EXPORT)).status).toBe(401);
    expect((await call(ANALYSIS)).status).toBe(401);
  });

  it.each([EXPORT, "/api/py/report/%70df"])("refuse %s au rôle lecteur", async (path) => {
    const response = await call(path, session("lecteur"));
    expect(response.status).toBe(403);
    expect((await response.json()).detail).toContain("Lecteur seul");
  });

  it("laisse le lecteur analyser, et les autres rôles exporter", async () => {
    expect((await call(ANALYSIS, session("lecteur"))).status).toBe(200);
    for (const role of ["admin", "member", undefined]) {
      expect((await call(EXPORT, session(role))).status).toBe(200);
    }
  });

  it("transmet l'utilisateur et la banque vérifiés par Clerk", async () => {
    const response = await call(EXPORT, { ...session("member"), "x-statys-org": "org_2" });
    expect(forwarded(response, "x-statys-user")).toBe("user_1");
    expect(forwarded(response, "x-statys-org")).toBe("org_1");
  });

  it("complète la politique de contenu avec les adresses de Clerk", async () => {
    const policy = (await call("/")).headers.get("content-security-policy");
    expect(policy).toMatch(/connect-src 'self'[^;]* clerk\.statys\.example/);
    expect(policy).toMatch(/img-src 'self'[^;]* data: blob:/);
    expect(policy).toContain("frame-ancestors 'none'");
  });
});
