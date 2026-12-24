/**
 * Ce que les pages peuvent charger et contacter. Aucun autre site : le navigateur
 * lui-même empêche ainsi les données importées de partir ailleurs que vers Statys.
 */
export const CONTENT_SECURITY = {
  "default-src": ["'self'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
  "object-src": ["'none'"],
  // Graphiques exportés et aperçu du logo.
  "img-src": ["'self'", "data:", "blob:"],
  "style-src": ["'self'", "'unsafe-inline'"],
  // Next écrit des scripts dans la page ; Plotly en compile pour les grands nuages de points.
  "script-src": ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
};

export const CONTENT_SECURITY_HEADER = Object.entries(CONTENT_SECURITY)
  .map(([directive, sources]) => `${directive} ${sources.join(" ")}`)
  .join("; ");
