const HOME = "/app/donnees";

/**
 * Page à ouvrir après la connexion. Le paramètre `next` vient de l'adresse : il ne doit
 * mener qu'à une page de ce site, or « //autre.site » ou « /\autre.site » en sortent.
 */
export function safeNextPath(next: string | null, origin: string): string {
  if (!next || !URL.canParse(next, origin)) return HOME;
  const url = new URL(next, origin);
  return url.origin === origin ? url.pathname + url.search + url.hash : HOME;
}
