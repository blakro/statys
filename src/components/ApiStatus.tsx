"use client";

import { useEffect, useState } from "react";

interface Health {
  status: string;
  python: string;
  scipy: string;
}

/** Vérifie que le moteur statistique Python (FastAPI) répond. */
export function ApiStatus() {
  const [health, setHealth] = useState<Health | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/py/health")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((h: Health) => setHealth(h))
      .catch(() => setFailed(true));
  }, []);

  return (
    <p className="text-xs text-slate-500" aria-live="polite">
      Moteur statistique :{" "}
      {health ? (
        <span className="text-emerald-600">
          opérationnel (Python {health.python}, SciPy {health.scipy})
        </span>
      ) : failed ? (
        <span className="text-amber-600">
          {process.env.NODE_ENV === "development"
            ? "hors ligne — lancez « npm run dev » qui démarre aussi l'API Python (voir README)"
            : "momentanément indisponible — rechargez la page dans quelques instants"}
        </span>
      ) : (
        "vérification…"
      )}
    </p>
  );
}
