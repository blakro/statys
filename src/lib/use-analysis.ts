"use client";

import { useEffect, useState } from "react";
import { ApiError } from "./api";

export interface AnalysisFailure {
  message: string;
  retryable: boolean;
}

interface Outcome<T> {
  /** Calcul dont proviennent `result` et `failure`. */
  run: (() => Promise<T>) | null;
  result: T | null;
  failure: AnalysisFailure | null;
}

const NOTHING = { run: null, result: null, failure: null };

function describeFailure(error: unknown): AnalysisFailure {
  return error instanceof ApiError
    ? { message: error.message, retryable: error.retryable }
    : { message: "Erreur inattendue pendant le calcul.", retryable: true };
}

/**
 * Lance un calcul du moteur et suit son avancement. `run` doit être mémorisé
 * (useCallback) : le calcul repart quand il change. null = rien à calculer.
 *
 * Tant que `pending` est vrai, `result` est celui du calcul précédent : il évite
 * de vider l'écran, mais ne correspond plus aux réglages affichés.
 */
export function useAnalysis<T>(run: (() => Promise<T>) | null) {
  const [outcome, setOutcome] = useState<Outcome<T>>(NOTHING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!run) return;
    let cancelled = false;
    run().then(
      (result) => !cancelled && setOutcome({ run, result, failure: null }),
      (error) => !cancelled && setOutcome({ run, result: null, failure: describeFailure(error) })
    );
    return () => {
      cancelled = true;
    };
  }, [run, attempt]);

  const pending = run !== null && outcome.run !== run;
  return {
    result: outcome.result,
    failure: pending ? null : outcome.failure,
    pending,
    retry: () => {
      setOutcome(NOTHING);
      setAttempt((n) => n + 1);
    },
  };
}
