"""
Comparaisons deux à deux, après un test global significatif sur plus de deux
groupes : le test global dit qu'il existe une différence, pas où elle se trouve.

La méthode prolonge le test global et tient compte du nombre de comparaisons,
faute de quoi le hasard ferait ressortir des paires (21 paires pour 7 agences) :
- ANOVA à un facteur → Tukey-Kramer ;
- ANOVA de Welch     → Games-Howell, qui n'exige pas des variances égales ;
- Kruskal-Wallis     → Dunn, sur les mêmes rangs, avec la correction de Holm.

Chaque fonction renvoie les p-values ajustées dans l'ordre de
np.triu_indices(k, 1) : (0, 1), (0, 2), …, (1, 2), …
"""

from __future__ import annotations

import numpy as np
from scipy import stats as sps


def _studentized_range(groups: list[np.ndarray], se: np.ndarray, df: np.ndarray | int) -> np.ndarray:
    """p-values ajustées par la loi de l'étendue studentisée."""
    i, j = np.triu_indices(len(groups), 1)
    means = np.array([g.mean() for g in groups])
    p = sps.studentized_range.sf(np.abs(means[i] - means[j]) / se, len(groups), df)
    return np.clip(p, 0, 1)


def tukey_kramer(groups: list[np.ndarray]) -> np.ndarray:
    i, j = np.triu_indices(len(groups), 1)
    n = np.array([g.size for g in groups])
    variances = np.array([g.var(ddof=1) for g in groups])
    df = int(n.sum()) - len(groups)
    pooled = ((n - 1) * variances).sum() / df
    return _studentized_range(groups, np.sqrt(pooled / 2 * (1 / n[i] + 1 / n[j])), df)


def games_howell(groups: list[np.ndarray]) -> np.ndarray:
    i, j = np.triu_indices(len(groups), 1)
    n = np.array([g.size for g in groups])
    v = np.array([g.var(ddof=1) for g in groups]) / n
    both = v[i] + v[j]
    df = both**2 / (v[i] ** 2 / (n[i] - 1) + v[j] ** 2 / (n[j] - 1))
    return _studentized_range(groups, np.sqrt(both / 2), df)


def dunn_holm(groups: list[np.ndarray]) -> np.ndarray:
    i, j = np.triu_indices(len(groups), 1)
    n = np.array([g.size for g in groups])
    pooled = np.concatenate(groups)
    total = pooled.size
    ranks = np.split(sps.rankdata(pooled), np.cumsum(n)[:-1])
    mean_ranks = np.array([r.mean() for r in ranks])
    ties = np.unique(pooled, return_counts=True)[1]
    variance = total * (total + 1) / 12 - (ties**3 - ties).sum() / (12 * (total - 1))
    z = (mean_ranks[i] - mean_ranks[j]) / np.sqrt(variance * (1 / n[i] + 1 / n[j]))
    return holm(2 * sps.norm.sf(np.abs(z)))


def holm(pvalues: np.ndarray) -> np.ndarray:
    """Correction de Holm : la plus petite p-value est multipliée par m, la suivante par m − 1…"""
    order = np.argsort(pvalues)
    stepped = np.maximum.accumulate(pvalues[order] * np.arange(pvalues.size, 0, -1))
    adjusted = np.empty_like(pvalues)
    adjusted[order] = np.minimum(stepped, 1)
    return adjusted
