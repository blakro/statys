"""
Tests unitaires du moteur statistique univarié.

Vérifie la cohérence des résultats sur des cas connus :
    cd web && .venv/bin/python -m pytest api/test_stats.py -q
"""

import math
import re

import numpy as np
import pytest
from scipy import stats as sps

from _stats import (
    SHAPIRO_MAX_N,
    clean_values,
    descriptive_stats,
    normality_test,
    qq_plot_data,
    univariate_numeric,
)


class TestCleanValues:
    def test_filtre_non_numeriques_et_nan(self):
        x = clean_values([1, 2.5, None, float("nan"), float("inf"), True])
        # True est un booléen, pas un nombre exploitable ; inf et nan sont exclus.
        assert x.tolist() == [1.0, 2.5]


class TestDescriptiveStats:
    def test_cas_connu(self):
        # Valeurs simples vérifiables à la main.
        result = descriptive_stats(np.array([2.0, 4.0, 4.0, 4.0, 5.0, 5.0, 7.0, 9.0]))
        assert result["n"] == 8
        assert result["central"]["mean"] == 5.0
        assert result["central"]["median"] == 4.5
        assert result["central"]["mode"] == 4.0
        # Écart-type échantillon (ddof=1) : sqrt(32/7).
        assert result["dispersion"]["std"] == pytest.approx(math.sqrt(32 / 7), abs=1e-6)
        assert result["position"]["min"] == 2.0
        assert result["position"]["max"] == 9.0
        assert result["dispersion"]["range"] == 7.0

    def test_mode_absent_si_valeurs_uniques(self):
        result = descriptive_stats(np.array([1.0, 2.0, 3.0]))
        assert result["central"]["mode"] is None

    def test_cv_indefini_si_moyenne_nulle(self):
        result = descriptive_stats(np.array([-1.0, 0.0, 1.0]))
        assert result["dispersion"]["cv"] is None

    def test_serie_vide_rejetee(self):
        with pytest.raises(ValueError):
            descriptive_stats(np.array([]))


class TestNormalityTest:
    def test_shapiro_pour_petit_echantillon(self):
        rng = np.random.default_rng(42)
        result = normality_test(rng.normal(size=200))
        assert result["test"] == "Shapiro-Wilk"
        assert result["normal"] is True

    def test_dagostino_au_dela_du_seuil(self):
        rng = np.random.default_rng(42)
        result = normality_test(rng.normal(size=SHAPIRO_MAX_N + 100))
        assert result["test"] == "D'Agostino-Pearson"
        assert result["normal"] is True

    def test_rejette_une_distribution_exponentielle(self):
        rng = np.random.default_rng(42)
        result = normality_test(rng.exponential(size=500))
        assert result["normal"] is False
        assert result["pvalue"] <= 0.05

    def test_non_applicable_si_constant_ou_trop_petit(self):
        assert normality_test(np.array([3.0, 3.0, 3.0, 3.0])) is None
        assert normality_test(np.array([1.0, 2.0])) is None


class TestQqPlot:
    def test_droite_parfaite_pour_donnees_lineaires(self):
        # probplot d'un échantillon normal : R² proche de 1.
        rng = np.random.default_rng(7)
        result = qq_plot_data(rng.normal(loc=10, scale=2, size=300))
        assert result["r_squared"] > 0.98
        assert result["slope"] == pytest.approx(2.0, rel=0.15)
        assert result["intercept"] == pytest.approx(10.0, rel=0.05)
        assert len(result["theoretical"]) == len(result["sample"])

    def test_sous_echantillonnage(self):
        rng = np.random.default_rng(7)
        result = qq_plot_data(rng.normal(size=5000))
        assert len(result["theoretical"]) == 1000


class TestUnivariateNumeric:
    def test_analyse_complete(self):
        rng = np.random.default_rng(1)
        values = list(rng.normal(loc=100, scale=15, size=400)) + [None, None]
        result = univariate_numeric(values)
        assert result["stats"]["n"] == 400
        assert result["excluded"] == 2
        assert result["normality"]["test"] == "Shapiro-Wilk"
        assert result["qq"] is not None
        assert "normalité" in result["interpretation"] or "normale" in result["interpretation"]

    def test_erreur_si_aucune_valeur(self):
        with pytest.raises(ValueError):
            univariate_numeric([None, None])

    def test_somme_et_intervalle_de_confiance(self):
        # Intervalle de Student recalculé par scipy.
        x = np.array([12.0, 15.0, 9.0, 20.0, 14.0])
        central = univariate_numeric(x)["stats"]["central"]
        assert central["sum"] == 70
        assert central["ci95"] == pytest.approx(sps.t.interval(0.95, 4, x.mean(), sps.sem(x)))
        assert univariate_numeric([3.0])["stats"]["central"]["ci95"] is None

    def test_petites_valeurs_non_arrondies_a_zero(self):
        assert univariate_numeric([1e-8, 2e-8, 3e-8])["stats"]["central"]["mean"] == pytest.approx(2e-8)


class TestInterpretation:
    def test_montants_etales(self):
        rng = np.random.default_rng(0)
        x = rng.lognormal(13, 1.2, 300)
        result = univariate_numeric(x)
        text = result["interpretation"]
        assert "fortement étalée vers la droite" in text
        assert "éloignent la moyenne" in text
        # Même règle que la boîte à moustaches.
        q1, q3 = np.percentile(x, [25, 75])
        assert result["stats"]["outliers"] == (x > q3 + 1.5 * (q3 - q1)).sum()
        assert f"{result['stats']['outliers']} valeurs" in text
        assert not re.search(r"\d\.\d", text)

    def test_majorite_de_valeurs_nulles(self):
        # Impayés : dire que 80 % valent 0 est plus utile que d'annoncer 20 % de valeurs atypiques.
        text = univariate_numeric([0.0] * 80 + [float(v) for v in range(1, 21)])["interpretation"]
        assert "80\u00a0% des valeurs sont égales à 0" in text
        assert "atypiques" not in text

    def test_grand_effectif(self):
        rng = np.random.default_rng(0)
        assert "QQ-plot" in univariate_numeric(rng.exponential(size=6000))["interpretation"]

    def test_valeurs_identiques(self):
        result = univariate_numeric([5.0] * 10)
        assert result["normality"] is None
        assert "pas toutes identiques" in result["interpretation"]

