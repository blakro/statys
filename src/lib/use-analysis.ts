"use client";

import { useEffect, useState } from "react";
import { ApiError } from "./api";

export interface AnalysisFailure {
  message: string;
  retryable: boolean;
}

interface AnalysisState<T> {
  /** Dernier résultat obtenu : conservé pendant un nouveau calcul, pour ne pas vider l'écran. */
  result: T | null;
  failure: AnalysisFailure | null;
  pending: boolean;
}

/**
 * Lance un calcul du moteur et suit son avancement. `run` doit être mémorisé
 * (useCallback) : le calcul repart quand il change. null = rien à calculer.
 */
export function useAnalysis<T>(run: (() => Promise<T>) | null) {
  const [state, setState] = useState<AnalysisState<T>>({
    result: null,
    failure: null,
    pending: true,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!run) return;
    let cancelled = false;
    setState((previous) => ({ ...previous, failure: null, pending: true }));
    run()
      .then((result) => !cancelled && setState({ result, failure: null, pending: false }))
      .catch((e) => {
        if (cancelled) return;
        const failure =
          e instanceof ApiError
            ? { message: e.message, retryable: e.retryable }
            : { message: "Erreur inattendue pendant le calcul.", retryable: true };
        setState({ result: null, failure, pending: false });
      });
    return () => {
      cancelled = true;
    };
  }, [run, attempt]);

  return { ...state, retry: () => setAttempt((n) => n + 1) };
}
