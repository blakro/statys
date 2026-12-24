"""Tendance par période : Mann-Kendall, pente de Sen et phrase d'interprétation."""

import pytest

from _trend import trend

MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


def run(values):
    return trend(values, MONTHS[: len(values)], "Nombre de lignes", "mois")


def test_valeur_exacte_calculable_a_la_main():
    # Une seule inversion (15 puis 14) sur 10 paires : τ = (9 − 1) / 10. Parmi les 120 ordres
    # possibles, 5 comptent au plus une inversion, d'où p = 2 × 5 / 120.
    result = run([10, 15, 14, 20, 25])
    assert result["test"]["tau"] == pytest.approx(0.8)
    assert result["test"]["pvalue"] == pytest.approx(10 / 120)


def test_hausse_significative():
    result = run([3, 5, 4, 8, 9, 12, 11, 15])
    assert result["test"]["significant"] is True
    assert result["test"]["slope"] == pytest.approx(1.7, abs=0.2)
    low, high = result["test"]["slope_ci95"]
    assert low < result["test"]["slope"] < high
    text = result["interpretation"]
    assert text.startswith("Nombre de lignes par mois : tendance significative à la hausse (Mann-Kendall, τ = 0,86, p")
    assert "Point haut : août (15) ; point bas : janv. (3)." in text


def test_baisse_et_periode_exceptionnelle():
    # Un pic isolé ne masque pas la baisse, et ne fausse pas la pente.
    result = run([100, 95, 90, 85, 900, 75, 70, 65, 60, 55])
    assert "à la baisse" in result["interpretation"]
    assert result["test"]["slope"] == pytest.approx(-5)


def test_sans_tendance():
    result = run([5, 9, 4, 8, 5, 9, 4, 8])
    assert result["test"]["significant"] is False
    assert "aucune tendance significative" in result["interpretation"]
    assert "point bas : 4, atteint 2 fois" in result["interpretation"]


def test_periodes_sans_valeur():
    # Une moyenne n'existe pas pour un mois vide : le rang des autres mois est conservé.
    result = run([1, None, 3, None, 5, 6, 7])
    assert result["test"]["slope"] == pytest.approx(1)
    assert result["test"]["intercept"] == pytest.approx(1)


def test_trop_peu_de_periodes():
    assert run([1, 2, 3, 4])["test"] is None
    assert "4 périodes ne suffisent pas" in run([1, 2, 3, 4])["interpretation"]
    # Le minimum retenu est bien celui à partir duquel le test peut conclure.
    assert run([1, 2, 3, 4, 5])["test"]["pvalue"] < 0.05


def test_valeur_constante():
    assert run([7] * 12) == {"test": None, "interpretation": "Nombre de lignes par mois : même valeur à chaque période (7)."}


def test_refus():
    with pytest.raises(ValueError, match="Aucune période"):
        run([None, None])
    with pytest.raises(ValueError, match="Chaque période"):
        trend([1, 2], ["a"], "x", "mois")
