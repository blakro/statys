"""Tests des points d'entrée HTTP : formats acceptés, refus et messages."""

import json
import re
from pathlib import Path
from urllib.parse import quote

import numpy as np
import pytest
from fastapi.testclient import TestClient

import index
from _report import MAX_SECTIONS, PdfEngineUnavailable
from index import MAX_PERIODS, MAX_ROWS, app
from test_report import sample_payload

client = TestClient(app)
UNIVARIATE = "/api/py/univariate/numeric"


@pytest.mark.parametrize(
    ("limit", "module", "name"),
    [
        (MAX_ROWS, "parse", "MAX_ROWS"),
        (MAX_PERIODS, "time-series", "MAX_PERIODS"),
        (MAX_SECTIONS, "report-export", "MAX_SECTIONS"),
    ],
)
def test_memes_plafonds_que_le_navigateur(limit, module, name):
    """Un plafond plus bas ici refuserait des données que l'écran a acceptées."""
    source = (Path(__file__).parent.parent / f"src/lib/{module}.ts").read_text(encoding="utf-8")
    declared = re.search(rf"{name} = ([\d_]+)", source)
    assert declared and int(declared.group(1)) == limit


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

    def test_rapport_des_cotes_infini(self):
        """null, et non un JSON invalide : l'écran affiche « infini »."""
        table = {"observed": [[8, 0], [1, 5]], "row_labels": ["a", "b"], "col_labels": ["x", "y"]}
        res = client.post("/api/py/bivariate/categorical-categorical", json=table)
        assert res.status_code == 200
        assert res.json()["test"]["statistic"] is None


def test_tendance():
    """Une période sans moyenne vaut null ; la réponse reste un JSON valide."""
    series = {"measure": "Moyenne", "unit": "mois", "periods": list("abcdefg"), "values": [1, 2, None, 4, 5, 6, 8]}
    res = client.post("/api/py/trend", json=series)
    assert res.status_code == 200
    assert res.json()["test"]["slope"] == 1
    assert res.json()["interpretation"].startswith("Moyenne par mois : tendance significative à la hausse")


@pytest.mark.parametrize(
    ("path", "payload"),
    [
        ("bivariate/numeric-numeric", {"x": [1, 2], "y": [1, 2]}),
        ("bivariate/numeric-numeric", {"x": [1, 1, 1], "y": [1, 2, 3]}),
        ("bivariate/correlation-matrix", {"columns": {"a": [1, 2, 3]}}),
        ("bivariate/correlation-matrix", {"columns": {"a": [1, 2], "b": [1, 2]}, "method": "autre"}),
        ("bivariate/correlation-matrix", {"columns": {str(i): [1] for i in range(21)}}),
        ("bivariate/categorical-numeric", {"groups": {"a": [1, 2, 3]}}),
        ("bivariate/categorical-numeric", {"groups": {"a": [1, 1, 1], "b": [1, 1, 1], "c": [1, 1, 1]}}),
        ("bivariate/categorical-numeric", {"groups": {str(i): [1, 2, 3] for i in range(31)}}),
        ("bivariate/categorical-categorical", {"observed": [[0, 0], [1, 5]], "row_labels": ["a", "b"], "col_labels": ["x", "y"]}),
        ("bivariate/categorical-categorical", {"observed": [[1, 5]], "row_labels": ["a"], "col_labels": ["x", "y"]}),
        ("bivariate/categorical-categorical", {"observed": [[1] * 101], "row_labels": ["a"], "col_labels": ["x"]}),
        ("trend", {"measure": "Moyenne", "unit": "mois", "periods": ["a", "b"], "values": [None, None]}),
        ("trend", {"measure": "Moyenne", "unit": "mois", "periods": ["a"], "values": [1, 2]}),
        ("report/pdf", {"branding": {}, "context": {}, "sections": []}),
    ],
)
def test_refus_en_francais(path, payload):
    """Ces messages sont affichés tels quels : une phrase complète, jamais celle d'une bibliothèque."""
    res = client.post(f"/api/py/{path}", json=payload)
    assert res.status_code == 422
    assert re.fullmatch(r"(Aucune|Il|La|Le|Une?|L'une|Moins|Méthode|Choisissez|Toutes|Trop|Chaque) .+\.", res.json()["detail"])


def test_rapport_date_du_jour_de_l_utilisateur():
    payload = sample_payload()
    payload["context"]["generated_on"] = "2027-01-01"
    res = client.post("/api/py/report/pdf", json=payload)
    assert res.content.startswith(b"%PDF-")
    assert "rapport-statys-2027-01-01.pdf" in res.headers["content-disposition"]


class TestJournalAudit:
    #: Tels que les transmet src/middleware.ts.
    IDENTITY = {"x-statys-user": "aïcha@banque.ne", "x-statys-org": "org_1"}

    def export(self, capsys, headers: dict[str, str]) -> dict:
        encoded = {name: quote(value, safe="@") for name, value in headers.items()}
        res = client.post("/api/py/report/pdf", json=sample_payload(), headers=encoded)
        lines = capsys.readouterr().out.splitlines()
        assert len(lines) == 1
        return {"status": res.status_code, **json.loads(lines[0])}

    def test_identite_verifiee_et_libelles_declares(self, capsys):
        event = self.export(capsys, self.IDENTITY)
        assert event["event"] == "pdf_export"
        assert (event["user_id"], event["organization_id"]) == ("aïcha@banque.ne", "org_1")
        assert event["file_name"] == sample_payload()["context"]["file_name"]
        assert event["sections"] == 2 and event["bytes"] > 10_000
        assert set(event) == {
            "status", "event", "at", "user_id", "organization_id",
            "exported_by", "organization", "file_name", "sections", "bytes",
        }  # fmt: skip

    def test_identite_absente_signalee(self, capsys):
        assert self.export(capsys, {})["user_id"] is None

    def test_echec_trace(self, capsys, monkeypatch):
        def unavailable(_payload):
            raise PdfEngineUnavailable("Moteur indisponible.") from OSError("libpango introuvable")

        monkeypatch.setattr(index, "render_pdf", unavailable)
        event = self.export(capsys, self.IDENTITY)
        assert (event["status"], event["event"]) == (503, "pdf_export_failed")
        assert event["user_id"] == "aïcha@banque.ne" and event["reason"] == "libpango introuvable"
