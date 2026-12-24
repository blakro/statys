import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/auth";

/** Comparaison à durée constante : le temps de réponse ne renseigne pas sur la valeur attendue. */
function matches(value: unknown, expected: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return typeof value === "string" && timingSafeEqual(digest(value), digest(expected));
}

/** Connexion du mode démo : un compte unique, défini par variables d'environnement. */
export async function POST(request: NextRequest) {
  const { AUTH_SECRET, DEMO_EMAIL, DEMO_PASSWORD } = process.env;
  if (!AUTH_SECRET || !DEMO_EMAIL || !DEMO_PASSWORD) {
    return NextResponse.json(
      {
        error:
          "Connexion non configurée : définissez AUTH_SECRET, DEMO_EMAIL et DEMO_PASSWORD sur le serveur.",
      },
      { status: 500 }
    );
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  if (!matches(email, DEMO_EMAIL.toLowerCase()) || !matches(body?.password, DEMO_PASSWORD)) {
    return NextResponse.json({ error: "Identifiants incorrects." }, { status: 401 });
  }

  const token = await createSessionToken(email);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MAX_AGE,
    path: "/",
  });
  return response;
}
