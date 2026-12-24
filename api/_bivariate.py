"""
Fonctions statistiques de l'analyse bivariée (Phase 3).

Trois familles, conformes au brief :
- quantitatif × quantitatif : Pearson / Spearman / Kendall avec p-value et
  intervalle de confiance, régression linéaire, matrice de corrélation ;
- qualitatif × quantitatif : SÉLECTION AUTOMATIQUE du test via l'arbre de
  décision (normalité par groupe → homogénéité des variances → test),
  avec taille d'effet systématique et, au-delà de deux groupes, comparaisons
  deux à deux (_posthoc.py) ;
- qualitatif × qualitatif : Khi-deux d'indépendance, remplacé dès qu'un
  effectif attendu est < 5 par Fisher exact (2×2) ou par une p-value simulée,
  V de Cramér, résidus standardisés ajustés par cellule.
"""

from __future__ import annotations

import math

import numpy as np
from scipy import stats as sps

try:
    from api._format import decimal, measure, p_equals, percent
    from api._posthoc import dunn_holm, games_howell, tukey_kramer
    from api._stats import ALPHA, SHAPIRO_MAX_N, UnusableData, _round, clean_values, mean_ci95
except ImportError:  # Exécution comme module isolé (fonction serverless Vercel).
    from _format import decimal, measure, p_equals, percent
    from _posthoc import dunn_holm, games_howell, tukey_kramer
    from _stats import ALPHA, SHAPIRO_MAX_N, UnusableData, _round, clean_values, mean_ci95

Z95 = 1.959963984540054  # quantile 97,5 % de la loi normale


# ---------------------------------------------------------------------------
# Quantitatif × Quantitatif
# ---------------------------------------------------------------------------


def _fisher_ci(r: float, n: int, se: float) -> tuple[float, float] | None:
    """IC à 95 % par transformation de Fisher (arctanh), borné à [-1, 1]."""
    if not math.isfinite(se) or abs(r) >= 1.0:
        return None
    z = math.atanh(r)
    return (math.tanh(z - Z95 * se), math.tanh(z + Z95 * se))


def correlations(x_raw: list, y_raw: list) -> dict:
    """
    Corrélations Pearson, Spearman et Kendall sur les paires complètes,
    chacune avec p-value et intervalle de confiance à 95 %, plus la droite
    de régression (moindres carrés) et son R².
    """
    pairs = [
        (a, b)
        for a, b in zip(x_raw, y_raw)
        if isinstance(a, (int, float)) and not isinstance(a, bool) and math.isfinite(a)
        and isinstance(b, (int, float)) and not isinstance(b, bool) and math.isfinite(b)
    ]
    n = len(pairs)
    if n < 3:
        raise UnusableData(
            "Moins de 3 lignes ont une valeur pour les deux variables : la corrélation ne peut pas être calculée."
        )
    x = np.array([p[0] for p in pairs])
    y = np.array([p[1] for p in pairs])
    if float(np.std(x)) == 0.0 or float(np.std(y)) == 0.0:
        raise UnusableData(
            "L'une des deux variables garde la même valeur sur toutes les lignes comparées : "
            "la corrélation n'est pas définie."
        )

    out: dict = {"n": n, "excluded": len(x_raw) - n}

    pearson = sps.pearsonr(x, y)
    ci = pearson.confidence_interval(confidence_level=0.95)
    out["pearson"] = {
        "r": _round(float(pearson.statistic)),
        "pvalue": float(pearson.pvalue),
        "ci95": [_round(float(ci.low)), _round(float(ci.high))],
    }

    rho, p_rho = sps.spearmanr(x, y)
    # IC de Bonett & Wright (2000) : SE = sqrt((1 + rho²/2) / (n - 3)).
    se_rho = math.sqrt((1 + float(rho) ** 2 / 2) / (n - 3)) if n > 3 else float("inf")
    ci_rho = _fisher_ci(float(rho), n, se_rho)
    out["spearman"] = {
        "r": _round(float(rho)),
        "pvalue": float(p_rho),
        "ci95": [_round(ci_rho[0]), _round(ci_rho[1])] if ci_rho else None,
    }

    tau, p_tau = sps.kendalltau(x, y)
    # IC approché de Fieller, Hartley & Pearson : SE = sqrt(0.437 / (n - 4)).
    se_tau = math.sqrt(0.437 / (n - 4)) if n > 4 else float("inf")
    ci_tau = _fisher_ci(float(tau), n, se_tau)
    out["kendall"] = {
        "r": _round(float(tau)),
        "pvalue": float(p_tau),
        "ci95": [_round(ci_tau[0]), _round(ci_tau[1])] if ci_tau else None,
    }

    reg = sps.linregress(x, y)
    out["regression"] = {
        "slope": _round(float(reg.slope)),
        "intercept": _round(float(reg.intercept)),
        "r_squared": _round(float(reg.rvalue) ** 2),
    }

    out["interpretation"] = _interpret_correlations(out)
    return out


def _interpret_correlations(res: dict) -> str:
    r, p = res["pearson"]["r"], res["pearson"]["pvalue"]
    rho, p_rho = res["spearman"]["r"], res["spearman"]["pvalue"]
    evidence = f"(r de Pearson = {decimal(r, 2)}, {p_equals(p)})"
    if p <= ALPHA:
        size = abs(r)
        strength = "forte" if size >= 0.5 else "modérée" if size >= 0.3 else "faible" if size >= 0.1 else "négligeable"
        text = (
            f"Corrélation linéaire {strength} et {'positive' if r > 0 else 'négative'} {evidence}, "
            f"significative au seuil de 5 %. La droite de régression explique "
            f"{percent(res['regression']['r_squared'])} de la variance."
        )
    else:
        text = f"Aucune corrélation linéaire significative au seuil de 5 % {evidence}."

    # Les montants bancaires ont presque toujours quelques valeurs extrêmes : l'écart entre
    # Pearson (valeurs) et Spearman (rangs) dit si elles faussent la conclusion.
    if p_rho <= ALPHA and abs(rho) - abs(r) >= 0.1:
        text += (
            f" Sur les rangs, le lien est plus net (ρ de Spearman = {decimal(rho, 2)}) : la relation n'est pas "
            "linéaire, ou quelques valeurs extrêmes la masquent."
        )
    elif p <= ALPHA and abs(r) - abs(rho) >= 0.1:
        text += (
            f" Sur les rangs, le lien est moins net (ρ de Spearman = {decimal(rho, 2)}) : il tient en partie à "
            "quelques valeurs extrêmes."
        )
    return text


def correlation_matrix(columns: dict[str, list], method: str = "pearson") -> dict:
    """Matrice de corrélation (paires complètes deux à deux)."""
    if method not in ("pearson", "spearman", "kendall"):
        raise UnusableData(f"Méthode de corrélation inconnue : {method}.")
    names = list(columns.keys())
    if len(names) < 2:
        raise UnusableData("Choisissez au moins deux variables quantitatives.")

    arrays = {}
    for name in names:
        arr = np.array(
            [
                v if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else np.nan
                for v in columns[name]
            ],
            dtype=float,
        )
        arrays[name] = arr

    k = len(names)
    matrix = [[1.0] * k for _ in range(k)]
    pvalues = [[0.0] * k for _ in range(k)]
    for i in range(k):
        for j in range(i + 1, k):
            a, b = arrays[names[i]], arrays[names[j]]
            mask = ~(np.isnan(a) | np.isnan(b))
            if int(mask.sum()) < 3 or float(np.std(a[mask])) == 0 or float(np.std(b[mask])) == 0:
                r, p = float("nan"), float("nan")
            elif method == "pearson":
                r, p = (float(v) for v in sps.pearsonr(a[mask], b[mask]))
            elif method == "spearman":
                r, p = (float(v) for v in sps.spearmanr(a[mask], b[mask]))
            else:
                r, p = (float(v) for v in sps.kendalltau(a[mask], b[mask]))
            matrix[i][j] = matrix[j][i] = _round(r, 4)
            pvalues[i][j] = pvalues[j][i] = p
    return {"variables": names, "method": method, "matrix": matrix, "pvalues": pvalues}


# ---------------------------------------------------------------------------
# Qualitatif × Quantitatif — arbre de décision
# ---------------------------------------------------------------------------

MIN_GROUP_N = 3
MAX_GROUPS = 30


def _group_normality(x: np.ndarray) -> dict:
    """Shapiro-Wilk (ou D'Agostino-Pearson au-delà de 5000) sur un groupe."""
    if float(np.std(x)) == 0.0:
        return {"test": None, "statistic": None, "pvalue": None, "normal": False}
    if x.size < SHAPIRO_MAX_N:
        stat, p = sps.shapiro(x)
        name = "Shapiro-Wilk"
    else:
        stat, p = sps.normaltest(x)
        name = "D'Agostino-Pearson"
    return {"test": name, "statistic": _round(float(stat)), "pvalue": float(p), "normal": bool(p > ALPHA)}


def _cohen_d(a: np.ndarray, b: np.ndarray) -> float:
    """d de Cohen (écart-type poolé, échantillons indépendants)."""
    na, nb = a.size, b.size
    pooled = math.sqrt(((na - 1) * np.var(a, ddof=1) + (nb - 1) * np.var(b, ddof=1)) / (na + nb - 2))
    if pooled == 0:
        return 0.0
    return float((np.mean(a) - np.mean(b)) / pooled)


def _welch_anova(groups: list[np.ndarray]) -> tuple[float, float, float, float]:
    """ANOVA de Welch (1951). Retourne (F, df1, df2, p)."""
    k = len(groups)
    w = np.array([g.size / np.var(g, ddof=1) for g in groups])
    means = np.array([float(np.mean(g)) for g in groups])
    W = float(w.sum())
    mean_w = float((w * means).sum() / W)
    A = float((w * (means - mean_w) ** 2).sum()) / (k - 1)
    h = np.array([(1 - w[j] / W) ** 2 / (groups[j].size - 1) for j in range(k)])
    H = float(h.sum())
    B = 1 + (2 * (k - 2) / (k**2 - 1)) * H
    F = A / B
    df1 = k - 1
    df2 = (k**2 - 1) / (3 * H)
    p = float(sps.f.sf(F, df1, df2))
    return F, df1, df2, p


#: Seuils conventionnels (Cohen) : petit, moyen, grand.
EFFECT_LEVELS = {
    "d de Cohen": (0.2, 0.5, 0.8),
    "corrélation bisériale de rang": (0.1, 0.3, 0.5),
    "êta carré (η²)": (0.01, 0.06, 0.14),
    "epsilon carré (ε²)": (0.01, 0.06, 0.14),
    "V de Cramér": (0.1, 0.3, 0.5),
}


def _effect(name: str, value: float) -> dict:
    """Taille d'effet et sa qualification."""
    small, medium, large = EFFECT_LEVELS[name]
    size = abs(value)
    magnitude = (
        "négligeable" if size < small else "petit" if size < medium else "moyen" if size < large else "grand"
    )
    return {"name": name, "value": _round(float(value)), "magnitude": magnitude}


def _describe_effect(effect: dict, significant: bool) -> str:
    text = f"Taille d'effet : {effect['name']} = {decimal(effect['value'], 2)} (effet {effect['magnitude']})."
    if significant and effect["magnitude"] == "négligeable":
        text += " Le lien est établi mais très faible : c'est surtout le nombre d'observations qui le rend visible."
    return text


def _test(name: str, statistic: float, pvalue: float, df: list[float] | None) -> dict:
    return {
        "name": name,
        "statistic": _round(float(statistic)),
        "pvalue": float(pvalue),
        "df": None if df is None else [_round(float(v), 2) for v in df],
    }


def _compare_two(a: np.ndarray, b: np.ndarray, normal: bool, homogeneous: bool) -> tuple[dict, dict]:
    """Test et taille d'effet pour deux groupes. Un effet positif place `a` au-dessus de `b`."""
    if normal:
        res = sps.ttest_ind(a, b, equal_var=homogeneous)
        name = "t de Student (échantillons indépendants)" if homogeneous else "t de Welch"
        return _test(name, res.statistic, res.pvalue, [res.df]), _effect("d de Cohen", _cohen_d(a, b))
    res = sps.mannwhitneyu(a, b, alternative="two-sided")
    # Part des paires où `a` dépasse `b`, moins part des paires inverses.
    rank_biserial = 2 * res.statistic / (a.size * b.size) - 1
    return (
        _test("Mann-Whitney (somme des rangs)", res.statistic, res.pvalue, None),
        _effect("corrélation bisériale de rang", rank_biserial),
    )


def _compare_many(groups: list[np.ndarray], normal: bool, homogeneous: bool) -> tuple[dict, dict]:
    """Test et taille d'effet pour plus de deux groupes."""
    k = len(groups)
    pooled = np.concatenate(groups)
    n = pooled.size
    if not normal:
        res = sps.kruskal(*groups)
        # Corrigé du biais : proche de 0, et non de (k − 1)/(n − 1), quand rien ne distingue les groupes.
        epsilon2 = max(0.0, (res.statistic - k + 1) / (n - k))
        return (
            _test("Kruskal-Wallis", res.statistic, res.pvalue, [k - 1]),
            _effect("epsilon carré (ε²)", epsilon2),
        )
    if homogeneous:
        res = sps.f_oneway(*groups)
        test = _test("ANOVA à un facteur", res.statistic, res.pvalue, [k - 1, n - k])
    else:
        f, df1, df2, p = _welch_anova(groups)
        test = _test("ANOVA de Welch", f, p, [df1, df2])
    # Part de la variance totale due aux écarts entre groupes.
    grand_mean = pooled.mean()
    between = sum(g.size * (g.mean() - grand_mean) ** 2 for g in groups)
    return test, _effect("êta carré (η²)", between / ((pooled - grand_mean) ** 2).sum())


def _compare_pairs(labels: list[str], groups: list[np.ndarray], normal: bool, homogeneous: bool) -> dict:
    """Comparaisons deux à deux dans le prolongement du test global, de la plus nette à la moins nette."""
    if not normal:
        method, pvalues = "Dunn, correction de Holm", dunn_holm(groups)
    elif homogeneous:
        method, pvalues = "Tukey-Kramer", tukey_kramer(groups)
    else:
        method, pvalues = "Games-Howell", games_howell(groups)
    centers = [float(np.mean(g) if normal else np.median(g)) for g in groups]
    pairs = [
        {
            "a": labels[i],
            "b": labels[j],
            "difference": _round(centers[i] - centers[j]),
            "pvalue": float(p),
            "significant": bool(p <= ALPHA),
        }
        for i, j, p in zip(*np.triu_indices(len(groups), 1), pvalues)
    ]
    pairs.sort(key=lambda pair: (pair["pvalue"], -abs(pair["difference"])))
    return {"method": method, "measure": "moyenne" if normal else "médiane", "pairs": pairs}


def _interpret_groups(stats: list[dict], normal: bool, test: dict, effect: dict, posthoc: dict | None) -> str:
    significant = test["pvalue"] <= ALPHA
    measure_key, measure_name = ("mean", "moyenne") if normal else ("median", "médiane")
    centers = {g["label"]: g[measure_key] for g in stats}
    verdict = "Différence significative" if significant else "Aucune différence significative"

    if len(stats) == 2:
        a, b = (g["label"] for g in stats)
        text = f"{verdict} entre « {a} » et « {b} » ({test['name']}, {p_equals(test['pvalue'])})"
        if significant:
            high, low = (a, b) if effect["value"] > 0 else (b, a)
            text += f" : les valeurs sont plus élevées pour « {high} »"
            # Les rangs peuvent se séparer sans que les médianes diffèrent.
            if centers[high] > centers[low]:
                text += f" ({measure_name} {measure(centers[high])} contre {measure(centers[low])})"
        return f"{text}. {_describe_effect(effect, significant)}"

    text = (
        f"{verdict} entre les {len(stats)} groupes ({test['name']}, {p_equals(test['pvalue'])}). "
        f"{_describe_effect(effect, significant)}"
    )
    if posthoc is None:
        return text
    pairs = posthoc["pairs"]
    different = sum(pair["significant"] for pair in pairs)
    text += f" Comparaisons deux à deux ({posthoc['method']}) : "
    if different == 0:
        return text + "aucune paire ne se distingue à elle seule, l'écart est réparti entre les groupes."
    first = pairs[0]
    return text + (
        f"{different} paire{'s' if different > 1 else ''} sur {len(pairs)} "
        f"{'diffèrent' if different > 1 else 'diffère'}, la plus nette étant « {first['a']} » et « {first['b']} » "
        f"({measure_name} {measure(centers[first['a']])} contre {measure(centers[first['b']])}, "
        f"{p_equals(first['pvalue'])})."
    )


def categorical_numeric(groups_in: dict[str, list], include_ks: bool = False) -> dict:
    """
    Comparaison d'une variable quantitative entre les modalités d'une variable
    qualitative, avec sélection automatique du test :

    | Modalités | Normalité | Variances homogènes | Test               | Deux à deux  |
    |-----------|-----------|---------------------|--------------------|--------------|
    | 2         | oui       | oui                 | t de Student       |              |
    | 2         | oui       | non                 | t de Welch         |              |
    | 2         | non       | —                   | Mann-Whitney       |              |
    | > 2       | oui       | oui                 | ANOVA à un facteur | Tukey-Kramer |
    | > 2       | oui       | non                 | ANOVA de Welch     | Games-Howell |
    | > 2       | non       | —                   | Kruskal-Wallis     | Dunn-Holm    |
    """
    if len(groups_in) > MAX_GROUPS:
        raise UnusableData(f"Trop de modalités à comparer ({len(groups_in)}, pour un maximum de {MAX_GROUPS}).")

    cleaned = {label: clean_values(values) for label, values in groups_in.items()}
    groups = {label: x for label, x in cleaned.items() if x.size >= MIN_GROUP_N}
    dropped = [label for label in cleaned if label not in groups]
    if len(groups) < 2:
        raise UnusableData(f"Il faut au moins deux groupes de {MIN_GROUP_N} valeurs ou plus pour les comparer.")

    labels = list(groups)
    arrays = list(groups.values())
    k = len(labels)
    if len({float(v) for x in arrays for v in (x.min(), x.max())}) == 1:
        raise UnusableData("Toutes les valeurs sont identiques : il n'y a aucun écart à tester entre les groupes.")

    group_stats = [
        {
            "label": label,
            "n": int(x.size),
            "mean": _round(float(np.mean(x))),
            "median": _round(float(np.median(x))),
            "std": _round(float(np.std(x, ddof=1))),
            "ci95": mean_ci95(x),
        }
        for label, x in groups.items()
    ]

    # 1. Normalité dans chaque groupe.
    normality = {label: _group_normality(x) for label, x in groups.items()}
    all_normal = all(v["normal"] for v in normality.values())

    # 2. Homogénéité des variances : Levene (Brown-Forsythe, robuste) ;
    #    Bartlett en information complémentaire si toutes les distributions sont normales.
    def verdict(res) -> dict:
        # Sans aucune dispersion dans les groupes, la statistique n'est pas définie : variances égales (nulles).
        return {
            "statistic": _round(float(res.statistic)),
            "pvalue": float(res.pvalue),
            "homogeneous": not res.pvalue <= ALPHA,
        }

    with np.errstate(divide="ignore", invalid="ignore"):
        homogeneity = {
            "levene": verdict(sps.levene(*arrays, center="median")),
            "bartlett": verdict(sps.bartlett(*arrays)) if all_normal else None,
        }
    homogeneous = homogeneity["levene"]["homogeneous"]

    # 3. Sélection et exécution du test.
    if k == 2:
        test, effect = _compare_two(*arrays, all_normal, homogeneous)
    else:
        test, effect = _compare_many(arrays, all_normal, homogeneous)
    posthoc = None
    if k > 2 and test["pvalue"] <= ALPHA:
        posthoc = _compare_pairs(labels, arrays, all_normal, homogeneous)

    # Test de Kolmogorov-Smirnov à deux échantillons (option, 2 groupes).
    ks = None
    if include_ks and k == 2:
        ks_stat, ks_p = sps.ks_2samp(arrays[0], arrays[1])
        ks = {"statistic": _round(float(ks_stat)), "pvalue": float(ks_p), "different": bool(ks_p <= ALPHA)}

    return {
        "groups": group_stats,
        "dropped_groups": dropped,
        "assumptions": {
            "normality": normality,
            "all_normal": all_normal,
            "homogeneity": homogeneity,
            "homogeneous": homogeneous,
        },
        "decision": {
            "n_groups": k,
            "path": [
                f"{k} modalités",
                "distributions normales dans chaque groupe" if all_normal else "au moins un groupe non normal",
                (
                    "variances homogènes (Levene)"
                    if homogeneous
                    else "variances non homogènes (Levene)"
                )
                if all_normal
                else "homogénéité non requise (voie non paramétrique)",
            ],
        },
        "test": test,
        "effect_size": effect,
        "posthoc": posthoc,
        "ks": ks,
        "interpretation": _interpret_groups(group_stats, all_normal, test, effect, posthoc),
    }


# ---------------------------------------------------------------------------
# Qualitatif × Qualitatif
# ---------------------------------------------------------------------------


#: Tableaux simulés pour estimer une p-value : précise à ± 0,004 près autour du seuil de 5 %.
SIMULATIONS = 9_999


def _simulated_pvalue(table: np.ndarray, expected: np.ndarray, chi2: float) -> float:
    """
    p-value du Khi-deux par simulation de tableaux de mêmes totaux, lignes et
    colonnes indépendantes. Remplace l'approximation asymptotique, qui n'est
    plus fiable quand des effectifs attendus sont faibles. Graine fixe : le
    même fichier donne toujours le même résultat.
    """
    margins = sps.random_table(table.sum(axis=1), table.sum(axis=0), seed=0)
    reached = 0
    for start in range(0, SIMULATIONS, 500):
        tables = margins.rvs(size=min(500, SIMULATIONS - start))
        simulated = ((tables - expected) ** 2 / expected).sum(axis=(1, 2))
        # Un tableau simulé identique à l'observé compte, malgré les arrondis.
        reached += int((simulated >= chi2 * (1 - 1e-10)).sum())
    return (reached + 1) / (SIMULATIONS + 1)


def categorical_categorical(observed: list[list[int]], row_labels: list[str], col_labels: list[str]) -> dict:
    """
    Test d'indépendance sur un tableau de contingence : Khi-deux. Si un effectif
    attendu est < 5, bascule sur Fisher exact (2×2) ou sur une p-value simulée.
    V de Cramér et résidus standardisés ajustés par cellule.
    """
    if len(observed) != len(row_labels) or any(len(row) != len(col_labels) for row in observed):
        raise UnusableData("Le tableau de contingence ne correspond pas à ses libellés.")
    if len(row_labels) < 2 or len(col_labels) < 2:
        raise UnusableData("Chaque variable doit avoir au moins deux modalités.")
    table = np.asarray(observed, dtype=np.int64)
    if (table.sum(axis=0) == 0).any() or (table.sum(axis=1) == 0).any():
        raise UnusableData("Une des modalités n'a aucune observation : retirez-la du tableau.")

    n = int(table.sum())
    r, c = table.shape
    is_2x2 = r == 2 and c == 2

    chi2_res = sps.chi2_contingency(table, correction=is_2x2)
    expected = np.asarray(chi2_res.expected_freq)
    min_expected = float(expected.min())
    # χ² sans correction de continuité : base du V de Cramér et de la simulation.
    chi2 = float(((table - expected) ** 2 / expected).sum())

    if min_expected >= 5:
        name = "Khi-deux d'indépendance" + (" (correction de Yates)" if is_2x2 else "")
        test = _test(name, chi2_res.statistic, chi2_res.pvalue, [chi2_res.dof])
        label, reason = "χ²", None
    elif is_2x2:
        odds, p = sps.fisher_exact(table)
        test = _test("Test exact de Fisher", odds, p, None)
        label = "odds ratio"
        reason = f"tableau 2×2 avec un effectif attendu minimal de {decimal(min_expected, 2)}, inférieur à 5"
    else:
        test = _test("Khi-deux d'indépendance, p-value simulée", chi2, _simulated_pvalue(table, expected, chi2), None)
        label = "χ²"
        reason = (
            f"effectif attendu minimal de {decimal(min_expected, 2)}, inférieur à 5 : la p-value est estimée sur "
            f"{decimal(SIMULATIONS, 0)} tableaux simulés de mêmes totaux"
        )
    significant = test["pvalue"] <= ALPHA
    test |= {"statistic_label": label, "reason": reason, "significant": significant}
    effect = _effect("V de Cramér", math.sqrt(chi2 / (n * (min(r, c) - 1))))

    # Résidus standardisés ajustés (Haberman) : ~N(0,1) sous indépendance,
    # |résidu| > 2 signale une cellule qui porte l'association.
    row_p = table.sum(axis=1, keepdims=True) / n
    col_p = table.sum(axis=0, keepdims=True) / n
    residuals = (table - expected) / np.sqrt(expected * (1 - row_p) * (1 - col_p))

    interpretation = (
        f"{'Association significative' if significant else 'Aucune association significative'} "
        f"entre les deux variables ({test['name']}, {p_equals(test['pvalue'])}). "
        f"{_describe_effect(effect, significant)}"
    )
    if significant:
        # À écart égal (toujours le cas en 2×2), on cite la combinaison sur-représentée.
        i, j = np.unravel_index(np.argmax(np.abs(residuals) + 1e-9 * (residuals > 0)), residuals.shape)
        interpretation += (
            f" La combinaison « {row_labels[i]} × {col_labels[j]} » est la plus éloignée de l'indépendance : "
            f"{decimal(table[i, j], 0)} observation{'s' if table[i, j] > 1 else ''}, "
            f"contre {decimal(expected[i, j], 1)} attendue{'s' if expected[i, j] >= 2 else ''}."
        )

    return {
        "test": test,
        "expected": [[_round(float(v), 2) for v in row] for row in expected],
        "min_expected": _round(min_expected, 2),
        "cramer_v": effect["value"],
        "cramer_v_magnitude": effect["magnitude"],
        "residuals": [[_round(float(v), 2) for v in row] for row in residuals],
        "interpretation": interpretation,
    }
