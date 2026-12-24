"""
Comparaisons deux à deux. Avec deux groupes, chaque méthode redonne exactement
le test global correspondant : ces identités vérifient les formules sans
recopier de valeurs. Au-delà, Tukey-Kramer est comparé à scipy.
"""

import numpy as np
import pytest
from scipy import stats as sps

from _posthoc import dunn_holm, games_howell, holm, tukey_kramer

rng = np.random.default_rng(3)
A = rng.normal(10, 2, 40)
B = rng.normal(11, 5, 25)
C = rng.normal(13, 3, 60)


def test_tukey_kramer_identique_a_scipy():
    expected = sps.tukey_hsd(A, B, C).pvalue[np.triu_indices(3, 1)]
    assert tukey_kramer([A, B, C]) == pytest.approx(expected, abs=1e-9)


def test_tukey_kramer_redonne_student_pour_2_groupes():
    assert tukey_kramer([A, B])[0] == pytest.approx(sps.ttest_ind(A, B).pvalue, rel=1e-6)


def test_games_howell_redonne_welch_pour_2_groupes():
    assert games_howell([A, B])[0] == pytest.approx(sps.ttest_ind(A, B, equal_var=False).pvalue, rel=1e-6)


def test_dunn_redonne_kruskal_wallis_pour_2_groupes():
    # Arrondis à l'entier : la correction des ex æquo compte.
    a, b = A.round(), B.round()
    assert dunn_holm([a, b])[0] == pytest.approx(sps.kruskal(a, b).pvalue, rel=1e-9)


def test_holm():
    assert holm(np.array([0.01, 0.04, 0.03, 0.005])) == pytest.approx([0.03, 0.06, 0.06, 0.02])
    assert holm(np.array([0.9, 0.8])) == pytest.approx([1, 1])


def test_ordre_des_paires():
    # Seul le dernier groupe diffère : les paires (0, 2) et (1, 2) ressortent, pas (0, 1).
    near, far = rng.normal(0, 1, 80), rng.normal(5, 1, 80)
    for method in (tukey_kramer, games_howell, dunn_holm):
        p01, p02, p12 = method([near, near + 0.01, far])
        assert p01 > 0.05 and p02 < 0.001 and p12 < 0.001, method.__name__
