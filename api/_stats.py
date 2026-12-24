"""
Fonctions statistiques de l'analyse univariée (Phase 2).

Module séparé de index.py pour être testable unitairement (pytest) ;
le préfixe « _ » empêche Vercel d'en faire une fonction serverless.

Règles implémentées (cf. brief) :
- test de normalité : Shapiro-Wilk si n < 5000, sinon D'Agostino-Pearson ;
- statistiques descriptives complètes : tendance centrale, dispersion, position ;
- QQ-plot contre la loi normale (quantiles théoriques scipy.stats.probplot).
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import stats as sps

try:
    from api._format import decimal, measure, p_equals, percent
except ImportError:  # Exécution comme module isolé (fonction serverless Vercel).
    from _format import decimal, measure, p_equals, percent

# Seuil de bascule Shapiro-Wilk → D'Agostino-Pearson.
SHAPIRO_MAX_N = 5000
# Nombre maximal de points renvoyés pour le QQ-plot (sous-échantillonnage régulier).
QQ_MAX_POINTS = 1000
ALPHA = 0.05


class UnusableData(ValueError):
    """Données sur lesquelles le calcul n'a pas de sens. Le message est affiché tel quel."""


def clean_values(values: list[Any] | np.ndarray) -> np.ndarray:
    """Ne conserve que les valeurs numériques finies."""
    if not isinstance(values, np.ndarray):
        values = np.asarray(
            [v for v in values if isinstance(v, (int, float)) and not isinstance(v, bool)],
            dtype=float,
        )
    return values[np.isfinite(values)]


def _round(x: float, digits: int | None = None) -> float:
    """
    Arrondi stable pour la sérialisation JSON (évite 0.30000000000000004).

    Sans `digits`, garde 15 chiffres significatifs plutôt qu'un nombre fixe de
    décimales : la pente d'un taux selon un montant en FCFA vaut couramment
    0,00000004 et serait arrondie à zéro.
    """
    if not math.isfinite(x):
        return float("nan")
    return float(f"{x:.15g}") if digits is None else float(round(float(x), digits))


def mean_ci95(x: np.ndarray) -> list[float] | None:
    """Intervalle de confiance à 95 % de la moyenne (loi de Student)."""
    if x.size < 2:
        return None
    half = float(sps.t.ppf(0.975, x.size - 1)) * float(np.std(x, ddof=1)) / math.sqrt(x.size)
    mean = float(np.mean(x))
    return [_round(mean - half), _round(mean + half)]


def descriptive_stats(x: np.ndarray) -> dict:
    """Tendance centrale, dispersion et position d'une variable quantitative."""
    n = int(x.size)
    if n == 0:
        raise UnusableData("Cette colonne ne contient aucune valeur numérique.")

    mean = float(np.mean(x))
    std = float(np.std(x, ddof=1)) if n > 1 else 0.0
    q1, median, q3 = (float(q) for q in np.percentile(x, [25, 50, 75]))
    p10, p90 = (float(q) for q in np.percentile(x, [10, 90]))

    mode_result = sps.mode(x, keepdims=False)
    # Le mode n'est informatif que si la valeur apparaît plus d'une fois.
    mode = float(mode_result.mode) if int(mode_result.count) > 1 else None

    return {
        "n": n,
        "central": {
            "sum": _round(float(np.sum(x))),
            "mean": _round(mean),
            "ci95": mean_ci95(x),
            "median": _round(median),
            "mode": _round(mode) if mode is not None else None,
            "mode_count": int(mode_result.count),
        },
        "dispersion": {
            "std": _round(std),
            "variance": _round(std**2),
            "iqr": _round(q3 - q1),
            "range": _round(float(np.max(x) - np.min(x))),
            # Coefficient de variation non défini si la moyenne est (quasi) nulle.
            "cv": _round(std / abs(mean)) if abs(mean) > 1e-12 else None,
        },
        "position": {
            "min": _round(float(np.min(x))),
            "max": _round(float(np.max(x))),
            "q1": _round(q1),
            "q3": _round(q3),
            "p10": _round(p10),
            "p90": _round(p90),
            "skewness": _round(float(sps.skew(x, bias=False))) if n > 2 and std > 0 else None,
            "kurtosis": _round(float(sps.kurtosis(x, bias=False))) if n > 3 and std > 0 else None,
        },
        # Au-delà des moustaches de la boîte (règle de Tukey : 1,5 écart interquartile).
        "outliers": int(((x < q1 - 1.5 * (q3 - q1)) | (x > q3 + 1.5 * (q3 - q1))).sum()),
    }


def normality_test(x: np.ndarray) -> dict | None:
    """
    Test de normalité avec sélection automatique :
    Shapiro-Wilk (3 ≤ n < 5000), D'Agostino-Pearson (n ≥ 5000, requiert n ≥ 20).
    Retourne None si l'échantillon est trop petit ou constant.
    """
    n = int(x.size)
    if n < 3 or float(np.std(x)) == 0.0:
        return None

    if n < SHAPIRO_MAX_N:
        stat, pvalue = sps.shapiro(x)
        test_name = "Shapiro-Wilk"
        reason = f"n = {n} < {SHAPIRO_MAX_N}"
    else:
        stat, pvalue = sps.normaltest(x)
        test_name = "D'Agostino-Pearson"
        reason = f"n = {n} ≥ {SHAPIRO_MAX_N} (Shapiro-Wilk non fiable à cette taille)"

    return {
        "test": test_name,
        "reason": reason,
        "statistic": _round(float(stat)),
        "pvalue": float(pvalue),
        "alpha": ALPHA,
        "normal": bool(pvalue > ALPHA),
    }


def qq_plot_data(x: np.ndarray) -> dict | None:
    """
    Quantiles théoriques (loi normale) vs quantiles observés, avec la droite
    de Henry ajustée. Sous-échantillonne régulièrement au-delà de QQ_MAX_POINTS.
    """
    if int(x.size) < 3:
        return None

    (theoretical, ordered), (slope, intercept, r) = sps.probplot(x, dist="norm")

    if theoretical.size > QQ_MAX_POINTS:
        idx = np.linspace(0, theoretical.size - 1, QQ_MAX_POINTS).round().astype(int)
        theoretical, ordered = theoretical[idx], ordered[idx]

    return {
        "theoretical": [_round(float(v)) for v in theoretical],
        "sample": [_round(float(v)) for v in ordered],
        "slope": _round(float(slope)),
        "intercept": _round(float(intercept)),
        "r_squared": _round(float(r) ** 2),
    }


def interpret_numeric(stats_block: dict, normality: dict | None) -> str:
    """Phrases d'interprétation, reprises dans le rapport PDF."""
    if normality is None:
        return "Le test de normalité demande au moins 3 valeurs, qui ne soient pas toutes identiques."

    n = stats_block["n"]
    central = stats_block["central"]
    skew = stats_block["position"]["skewness"]
    outliers = stats_block["outliers"]
    test = f"selon le test de {normality['test']} ({p_equals(normality['pvalue'])})"

    if normality["normal"]:
        parts = [f"La distribution est compatible avec la loi normale {test}."]
    elif n < SHAPIRO_MAX_N:
        parts = [f"La distribution s'écarte significativement de la loi normale {test}."]
    else:
        parts = [
            f"La distribution s'écarte significativement de la loi normale {test} ; avec autant de "
            "valeurs, c'est vrai du moindre écart, et le QQ-plot montre s'il est important."
        ]

    if abs(skew) <= 0.5:
        parts.append("Elle est à peu près symétrique.")
    elif abs(skew) <= 1:
        parts.append("Elle présente une asymétrie modérée.")
    else:
        side, extremes = ("droite", "élevées") if skew > 0 else ("gauche", "faibles")
        sentence = f"Elle est fortement étalée vers la {side}"
        if (central["mean"] - central["median"]) * skew > 0:
            sentence += (
                f" : quelques valeurs {extremes} éloignent la moyenne ({measure(central['mean'])}) "
                f"de la médiane ({measure(central['median'])}), plus proche du cas courant"
            )
        parts.append(f"{sentence}.")

    if stats_block["dispersion"]["iqr"] == 0:
        # La moitié centrale des valeurs est identique : impayés nuls, par exemple.
        parts.append(
            f"{percent(central['mode_count'] / n)} des valeurs sont égales à {measure(central['mode'])} : "
            "mieux vaut décrire à part celles qui en diffèrent."
        )
    elif outliers:
        verb = "sont atypiques" if outliers > 1 else "est atypique"
        parts.append(
            f"{decimal(outliers, 0)} valeur{'s' if outliers > 1 else ''} ({percent(outliers / n)}) {verb}, "
            "à plus de 1,5 écart interquartile de la boîte : à vérifier avant d'interpréter la moyenne."
        )
    return " ".join(parts)


def univariate_numeric(values: list[Any] | np.ndarray) -> dict:
    """Analyse univariée complète d'une variable quantitative."""
    x = clean_values(values)
    stats_block = descriptive_stats(x)
    normality = normality_test(x)
    return {
        "stats": stats_block,
        "normality": normality,
        "qq": qq_plot_data(x),
        "interpretation": interpret_numeric(stats_block, normality),
        "excluded": len(values) - int(x.size),
    }
