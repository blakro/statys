"""Tests des points d'entrée HTTP : formats acceptés, refus et messages."""

import re
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

from index import MAX_ROWS, app

client = TestClient(app)
UNIVARIATE = "/api/py/univariate/numeric"


def post_values(values: np.ndarray):
    body = np.asarray(values, dtype="<f8").tobytes()
    return client.post(UNIVARIATE, content=body, headers={"Content-Type": "application/octet-stream"})


class TestUnivariateBinaire:
    def test_nan_compte_comme_valeur_manquante(self):
        res = post_values([1, 2, np.nan, 9])
        assert res.status_code == 200
        body = res.json()
        assert body["stats"]["n"] == 3
        assert body["excluded"] == 1
        assert body["stats"]["central"]["mean"] == 4.0

    def test_fichier_entier_sans_echantillonnage(self):
        values = np.arange(MAX_ROWS, dtype=float)
        res = post_values(values)
        assert res.status_code == 200
        assert res.json()["stats"]["n"] == MAX_ROWS
        assert res.json()["stats"]["position"]["max"] == MAX_ROWS - 1

    def test_meme_plafond_que_l_import(self):
        source = (Path(__file__).parent.parent / "src/lib/parse.ts").read_text(encoding="utf-8")
        declared = re.search(r"MAX_ROWS = ([\d_]+)", source)
        assert declared and int(declared.group(1)) == MAX_ROWS

    def test_corps_trop_gros_ou_tronque(self):
        assert post_values(np.zeros(MAX_ROWS + 1)).status_code == 413
        assert client.post(UNIVARIATE, content=b"abc").status_code == 422
        assert client.post(UNIVARIATE, content=b"").status_code == 422


class TestBivarie:
    def test_correlations(self):
        res = client.post("/api/py/bivariate/numeric-numeric", json={"x": [1, 2, 3, 4], "y": [2, 4, 6, 9]})
        assert res.status_code == 200
        assert res.json()["n"] == 4

    def test_variable_constante_dans_la_matrice(self):
        """Une corrélation non calculable vaut null : le JSON n'admet pas NaN."""
        columns = {"a": [1, 2, 3, 4], "b": [2, 1, 4, 3], "constante": [5, 5, 5, 5]}
        res = client.post("/api/py/bivariate/correlation-matrix", json={"columns": columns})
        assert res.status_code == 200
        assert res.json()["matrix"][0][2] is None
        assert res.json()["matrix"][0][1] is not None

    def test_refus_motive(self):
        res = client.post("/api/py/bivariate/categorical-numeric", json={"groups": {"a": [1, 2, 3]}})
        assert res.status_code == 422
        assert isinstance(res.json()["detail"], str)
