/**
 * Mode démo : cookie de session signé HMAC-SHA256, quand Clerk n'est pas configuré.
 * Utilise Web Crypto uniquement → compatible middleware Edge et Node.
 */

export const SESSION_COOKIE = "statys_session";
const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 heures

interface SessionPayload {
  email: string;
  exp: number; // epoch (secondes)
}

function signingKey(usage: "sign" | "verify"): Promise<CryptoKey> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET manquant : définissez-le dans .env.local (voir .env.example).");
  }
  const algorithm = { name: "HMAC", hash: "SHA-256" };
  return crypto.subtle.importKey("raw", utf8(secret), algorithm, false, [usage]);
}

const utf8 = (text: string) => new TextEncoder().encode(text);

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(s: string): Uint8Array<ArrayBuffer> {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export async function createSessionToken(email: string): Promise<string> {
  const payload: SessionPayload = {
    email,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = base64UrlEncode(utf8(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await signingKey("sign"), utf8(encoded));
  return `${encoded}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;
  try {
    const key = await signingKey("verify");
    if (!(await crypto.subtle.verify("HMAC", key, base64UrlDecode(signature), utf8(encoded)))) {
      return null;
    }
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(encoded))
    ) as SessionPayload;
    if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export const SESSION_MAX_AGE = SESSION_TTL_SECONDS;
