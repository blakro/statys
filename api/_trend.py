"""
Tendance d'une grandeur suivie par période (jour, semaine, mois…).

Mann-Kendall compare toutes les périodes deux à deux : il détecte une hausse ou
une baisse durable sans supposer qu'elle soit linéaire ni que les valeurs soient
normales. C'est le τ de Kendall entre le rang des périodes et leurs valeurs. La
pente de Sen, médiane des variations par période, en donne l'ampleur et reste
insensible à une période exceptionnelle.
"""

from __future__ import annotations

import math

import numpy as np
from scipy import stats as sps

try:
    from api._format import decimal, measure as format_value, p_equals
    from api._stats import ALPHA, UnusableData, _round
except ImportError:  # Exécution comme module isolé (fonction serverless Vercel).
    from _format import decimal, measure as format_value, p_equals
    from _stats import ALPHA, UnusableData, _round

#: En dessous, même une progression parfaite ne serait pas significative à 5 %.
MIN_PERIODS = 5


def _describe_extreme(values: np.ndarray, labels: list[str], extreme: float) -> str:
    at = np.flatnonzero(values == extreme)
    if at.size == 1:
        return f"{labels[at[0]]} ({format_value(extreme)})"
    return f"{format_value(extreme)}, atteint {at.size} fois"


def trend(values: list[float | None], periods: list[str], measure: str, unit: str) -> dict:
    """
    `values` : une valeur par période consécutive, None si la période n'en a pas.
    `measure` et `unit` nomment la grandeur et la période dans l'interprétation.
    """
    if len(values) != len(periods):
        raise UnusableData("Chaque période doit avoir une valeur.")
    known = [i for i, v in enumerate(values) if v is not None and math.isfinite(v)]
    if not known:
        raise UnusableData("Aucune période n'a de valeur à analyser.")
    y = np.array([values[i] for i in known], dtype=float)
    labels = [periods[i] for i in known]
    title = f"{measure} par {unit}"
    if y.min() == y.max():
        return {"test": None, "interpretation": f"{title} : même valeur à chaque période ({format_value(y[0])})."}

    extremes = (
        f"Point haut : {_describe_extreme(y, labels, y.max())} ; "
        f"point bas : {_describe_extreme(y, labels, y.min())}."
    )
    if len(known) < MIN_PERIODS:
        return {
            "test": None,
            "interpretation": (
                f"{title} : {len(known)} périodes ne suffisent pas pour tester une tendance "
                f"(il en faut {MIN_PERIODS}). {extremes}"
            ),
        }

    kendall = sps.kendalltau(known, y)
    sen = sps.theilslopes(y, known)
    significant = bool(kendall.pvalue <= ALPHA)
    evidence = f"(Mann-Kendall, τ = {decimal(kendall.statistic, 2)}, {p_equals(kendall.pvalue)})"
    if significant:
        verdict = f"tendance significative à la {'hausse' if kendall.statistic > 0 else 'baisse'} {evidence}"
        # Une majorité d'ex æquo peut annuler la pente médiane d'une tendance pourtant réelle.
        if sen.slope != 0:
            verdict += f", d'environ {format_value(abs(sen.slope))} par {unit}"
    else:
        verdict = f"aucune tendance significative {evidence}"
    return {
        "test": {
            "name": "Mann-Kendall",
            "tau": _round(float(kendall.statistic)),
            "pvalue": float(kendall.pvalue),
            "significant": significant,
            "slope": _round(float(sen.slope)),
            "slope_ci95": [_round(float(sen.low_slope)), _round(float(sen.high_slope))],
            "intercept": _round(float(sen.intercept)),
        },
        "interpretation": f"{title} : {verdict}. {extremes}",
    }
