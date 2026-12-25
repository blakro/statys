import { NextFetchEvent, NextRequest, NextResponse } from "next/server";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { CONTENT_SECURITY, CONTENT_SECURITY_HEADER } from "@/lib/content-security";
import { canExportPdf, mapClerkRole, StatysRole } from "@/lib/roles";

/**
 * Deux modes d'authentification :
 *  - Clerk (Phase 5) si les clés sont configurées : organisations = institutions,
 *    rôles, invitations — gérés par Clerk, aucune base à administrer ;
 *  - repli « démo » (Phase 1) sinon : cookie signé HMAC, compte unique.
 *
 * Sont protégés : l'espace d'analyse (/app) et le moteur statistique
 * (/api/py — les pages redirigent vers la connexion, l'API répond 401).
 */

const isProtectedPage = createRouteMatcher(["/app(.*)"]);
const isProtectedApi = createRouteMatcher(["/api/py(.*)"]);
const isPdfExport = createRouteMatcher(["/api/py/report(.*)"]);

const clerkConfigured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
);

/** Appelant du moteur, tel que l'authentification l'établit. */
interface Caller {
  userId: string;
  orgId?: string | null;
  role: StatysRole;
}

function refuse(status: 401 | 403, detail: string): NextResponse {
  return NextResponse.json({ detail }, { status });
}

/** Transmet la requête au moteur, avec l'identité à inscrire au journal d'audit. */
function forwardToEngine(request: NextRequest, caller: Caller | null): NextResponse {
  if (!caller) return refuse(401, "Authentification requise.");
  if (isPdfExport(request) && !canExportPdf(caller.role)) {
    return refuse(403, "Votre rôle « Lecteur seul » ne permet pas d'exporter de rapport.");
  }
  // Toujours réécrits : le navigateur ne peut pas se faire passer pour un autre.
  const headers = new Headers(request.headers);
  headers.set("x-statys-user", encodeURI(caller.userId));
  headers.set("x-statys-org", encodeURI(caller.orgId ?? ""));
  return NextResponse.next({ request: { headers } });
}

async function demoMiddleware(request: NextRequest): Promise<NextResponse> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;
  if (isProtectedApi(request)) {
    return forwardToEngine(request, session && { userId: session.email, role: "analyste" });
  }
  if (isProtectedPage(request) && !session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }
  const response = NextResponse.next();
  response.headers.set("Content-Security-Policy", CONTENT_SECURITY_HEADER);
  return response;
}

const withClerk = clerkMiddleware(
  async (auth, request) => {
    if (isProtectedApi(request)) {
      const { userId, orgId, orgRole } = await auth();
      return forwardToEngine(request, userId ? { userId, orgId, role: mapClerkRole(orgRole) } : null);
    }
    if (isProtectedPage(request)) {
      await auth.protect(); // redirige vers /sign-in si non connecté
    }
    return NextResponse.next();
  },
  // Clerk ajoute ses propres adresses à la politique.
  (request) =>
    isProtectedApi(request) ? {} : { contentSecurityPolicy: { directives: CONTENT_SECURITY } }
);

export default function middleware(request: NextRequest, event: NextFetchEvent) {
  return clerkConfigured ? withClerk(request, event) : demoMiddleware(request);
}

export const config = {
  // Tout sauf les assets statiques ; inclut /app, /api et les pages d'auth.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|woff2?|ico)$).*)"],
};
