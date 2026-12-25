"""
Tests du générateur de rapport PDF.

    cd api && python -m pytest test_report.py -q
"""

import base64
import datetime
import io
import pathlib
import shutil
import subprocess
import sys

import pytest
from PIL import Image

from _report import (
    MAX_TABLE_ROWS,
    MAX_UNSPLIT_ROWS,
    _VENDOR_DIR as VENDOR_DIR,
    _safe_color,
    build_report_html,
    format_currency,
    render_pdf,
)

# PNG 1×1 transparent, valide.
TINY_PNG = "data:image/png;base64," + base64.b64encode(
    bytes.fromhex(
        "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
        "0000000d4944415478da63fcffff3f030005fe02fea72d1e480000000049454e44ae426082"
    )
).decode()


def sample_payload() -> dict:
    return {
        "branding": {
            "bank_name": "IMF de Démonstration",
            "report_title": "Portefeuille crédit T2 2026",
            "author": "A. Analyste",
            "accent_color": "#b45309",
        },
        "context": {
            "file_name": "encours.csv",
            "row_count": 900,
            "column_count": 6,
            "import_options": "délimiteur « ; », UTF-8, virgule décimale",
            "exec_note": "",
        },
        "sections": [
            {
                "kind": "univariate-numeric",
                "title": "Analyse univariée — encours_credit",
                "subtitle": "Variable quantitative, 900 valeurs",
                "interpretation": "La distribution s'écarte significativement de la loi normale.",
                "images": [{"title": "Histogramme", "data_uri": TINY_PNG}],
                "tables": [
                    {
                        "title": "Statistiques",
                        "columns": ["Indicateur", "Valeur"],
                        "rows": [["Moyenne", "9 564,18"], ["Médiane", "7 976,53"]],
                    }
                ],
            },
            {
                "kind": "bivariate-cn",
                "title": "encours_credit selon region",
                "subtitle": "",
                "interpretation": "Différence significative (Kruskal-Wallis).",
                "images": [],
                "tables": [],
            },
        ],
    }


class TestBuildHtml:
    def test_structure_complete(self):
        html = build_report_html(sample_payload())
        # Page de garde, sommaire, résumé, sections, méthodologie, annexes.
        assert "IMF de Démonstration" in html
        assert "Sommaire" in html
        assert "Résumé exécutif" in html
        assert "Analyse univariée — encours_credit" in html
        assert "Méthodologie" in html
        assert "Annexes" in html
        # La méthodologie ne contient que les blocs des analyses présentes.
        assert "sélection du test" in html  # bloc bivariate-cn
        assert "Association entre deux variables qualitatives" not in html

    def test_couleur_accent_verrouillee(self):
        assert _safe_color("#12abEF") == "#12abEF"
        assert _safe_color("red; } body { display:none") == "#416cae"
        assert _safe_color(None) == "#416cae"
        html = build_report_html(sample_payload())
        assert "#b45309" in html

    def test_pied_de_page_apostrophe_non_echappee(self):
        # Le pied de page @page vit dans un bloc <style> : l'autoescape HTML y
        # est inadapté (« l'analyse » deviendrait « l&#39;analyse » dans le PDF).
        payload = sample_payload()
        payload["branding"]["bank_name"] = "Banque de l'Habitat"
        html = build_report_html(payload)
        assert 'content: "Banque de l\'Habitat — Portefeuille crédit T2 2026"' in html
        assert "l&#39;Habitat" not in html.split("</style>")[0]
        # Mais les caractères qui casseraient la chaîne CSS sont retirés.
        payload["branding"]["bank_name"] = 'Banque "X" </style><script>'
        html = build_report_html(payload)
        assert "</style><script>" not in html.split("</style>")[0]

    def test_echappement_html(self):
        payload = sample_payload()
        payload["branding"]["bank_name"] = "<script>alert(1)</script>"
        html = build_report_html(payload)
        assert "<script>alert(1)</script>" not in html
        assert "&lt;script&gt;" in html

    def test_rejette_image_non_data_uri(self):
        payload = sample_payload()
        payload["sections"][0]["images"][0]["data_uri"] = "https://exemple.fr/x.png"
        with pytest.raises(ValueError):
            build_report_html(payload)

    def test_rejette_rapport_vide(self):
        payload = sample_payload()
        payload["sections"] = []
        with pytest.raises(ValueError):
            build_report_html(payload)

    def test_tronque_les_tableaux_trop_longs(self):
        payload = sample_payload()
        payload["sections"][0]["tables"][0]["rows"] = [["x", i] for i in range(500)]
        html = build_report_html(payload)
        assert f"tronqué à {MAX_TABLE_ROWS} lignes" in html


    def test_date_de_l_utilisateur(self):
        # À 0 h 30 à Niamey, le serveur (UTC) est encore à la veille.
        payload = sample_payload()
        payload["context"]["generated_on"] = datetime.date(2027, 1, 1)
        assert "le 1er janvier 2027." in build_report_html(payload)

    def test_typographie_francaise(self):
        payload = sample_payload()
        payload["context"] |= {"file_name": "a.csv", "row_count": 500_000, "column_count": 1}
        payload["sections"][0]["interpretation"] = "Écart net : « A » dépasse « B » (r = 0,8) ; à vérifier <vite>."
        html = build_report_html(payload)
        assert "a.csv — 500\u00a0000 lignes, 1 colonne<" in html
        assert "«\u00a0a.csv\u00a0» (500\u00a0000 lignes)" in html
        assert "Écart net\u00a0: «\u00a0A\u00a0» dépasse «\u00a0B\u00a0» (r\u00a0=\u00a00,8)\u00a0; à vérifier &lt;vite&gt;." in html

    def test_petits_tableaux_non_coupes(self):
        payload = sample_payload()
        assert '<div class="unsplit">' in build_report_html(payload)
        payload["sections"][0]["tables"][0]["rows"] = [["x", i] for i in range(MAX_UNSPLIT_ROWS + 1)]
        assert '<div class="unsplit">' not in build_report_html(payload)


class TestFormatCurrency:
    # Séparateur de milliers = espace insécable fine (U+202F).
    NB = "\u202f"

    def test_fcfa_sans_decimales_espace_milliers(self):
        # Espace insécable comme séparateur de milliers, sans décimales, suffixe FCFA.
        assert format_currency(1234567, "XOF") == f"1{self.NB}234{self.NB}567{self.NB}FCFA"

    def test_fcfa_arrondit(self):
        assert format_currency(9564.18, "XOF") == f"9{self.NB}564{self.NB}FCFA"

    def test_euro_deux_decimales_virgule(self):
        assert format_currency(1234.5, "EUR") == f"1{self.NB}234,50{self.NB}\u20ac"

    def test_code_inconnu_sans_suffixe(self):
        assert format_currency(1000, "ZZZ") == f"1{self.NB}000"


class TestPortefeuille:
    @staticmethod
    def portfolio_section() -> dict:
        return {
            "kind": "portfolio",
            "title": "Qualité du portefeuille de prêts",
            "interpretation": "PAR 30 de 6,7 % (norme : moins de 5 %).",
            "images": [],
            "tables": [],
        }

    def test_methode_et_source_des_normes(self):
        payload = sample_payload()
        payload["sections"].append(self.portfolio_section())
        html = build_report_html(payload)
        assert "Portefeuille à risque (PAR)" in html
        assert "020-12-2010" in html
        assert "Seuil de signification" in html

    def test_sans_test_statistique_le_rapport_n_en_parle_pas(self):
        payload = sample_payload()
        payload["sections"] = [self.portfolio_section()]
        html = build_report_html(payload)
        assert "Seuil de signification" not in html
        assert "tests statistiques" not in html


def standard_report_payload() -> dict:
    """Rapport type, avec la synthèse la plus longue que l'application sache produire."""
    chart = io.BytesIO()
    Image.new("RGB", (900, 302), "#9db6db").save(chart, "PNG")
    norms = [("PAR 30", "16,7 %", "5 %"), ("PAR 90", "12,6 %", "3 %"), ("PAR 180", "1 %", "2 %")]
    payload = sample_payload()
    payload["context"]["as_of"] = datetime.date(2026, 11, 30)
    payload["sections"] = [
        TestPortefeuille.portfolio_section(),
        {
            "kind": "synthesis",
            "title": "Synthèse",
            "subtitle": "12 345 prêts actifs, 1 234 prêts soldés ignorés",
            "interpretation": "La norme de la BCEAO est dépassée pour "
            + ", ".join(f"le {label} ({value}, au lieu de moins de {norm})" for label, value, norm in norms)
            + ".",
            "indicators": [
                {"label": "Encours brut", "value": "188 476 000 000", "note": "12 345 prêts actifs", "met": None},
                {"label": "Prêt moyen", "value": "1 521 213", "note": "montant accordé", "met": None},
                *(
                    {"label": label, "value": value, "note": f"norme : < {norm}", "met": label == "PAR 180"}
                    for label, value, norm in norms
                ),
            ],
            "points": ["Un point à retenir assez long pour occuper deux lignes de la page. " * 2] * 4,
            "notes": ["Une réserve sur les données, à lire avant de citer un chiffre du rapport. "] * 7,
            "tables": [
                {
                    "title": "Où le risque est le plus élevé",
                    "columns": ["Répartition", "Groupe", "PAR 30", "Part du risque", "Part de l'encours"],
                    "rows": [["Agent de crédit", "Un nom de groupe assez long", "20 %", "30 %", "10 %"]] * 6,
                }
            ],
            "images": [
                {
                    "title": "PAR 30 par agence",
                    "data_uri": "data:image/png;base64," + base64.b64encode(chart.getvalue()).decode(),
                }
            ],
        },
    ]
    return payload


class TestRapportType:
    def test_la_synthese_ouvre_le_rapport_a_la_place_du_resume(self):
        html = build_report_html(standard_report_payload())
        assert "1. Résumé exécutif" not in html
        assert html.index('id="exec"') < html.index("Qualité du portefeuille de prêts</h2>")
        assert "2. Qualité du portefeuille de prêts" in html
        assert html.count("▲ Dépassée") == 2
        assert html.count("✓ Respectée") == 1
        assert "montants en FCFA" in html

    def test_date_d_arrete_facultative(self):
        payload = standard_report_payload()
        assert build_report_html(payload).count("30 novembre 2026") == 3  # garde, synthèse, annexe
        payload["context"]["as_of"] = None
        html = build_report_html(payload)
        assert "Situation au" not in html
        assert "Données arrêtées au" not in html

    def test_la_synthese_seule_suffit_et_garde_sa_methode(self):
        payload = standard_report_payload()
        payload["sections"] = payload["sections"][1:]
        html = build_report_html(payload)
        assert "2. Méthodologie" in html
        assert "020-12-2010" in html
        assert "Seuil de signification" not in html

    def test_la_synthese_tient_sur_une_page(self):
        payload = standard_report_payload()
        payload["sections"] = payload["sections"][1:]
        render_pdf(payload)  # charge les bibliothèques natives avant weasyprint
        from weasyprint import HTML

        pages = HTML(string=build_report_html(payload)).render().pages
        assert len(pages) == 5  # garde, sommaire, synthèse, méthodologie, annexes


class TestGabaritOuestAfricain:
    def test_devise_fcfa_par_defaut(self):
        # Sans champ currency, le rapport retombe sur le FCFA (contexte UEMOA).
        html = build_report_html(sample_payload())
        assert "FCFA" in html
        assert "franc CFA (XOF)" in html
        assert "secret professionnel" in html

    def test_lieu_dans_bloc_signature(self):
        payload = sample_payload()
        payload["context"]["location"] = "Niamey"
        html = build_report_html(payload)
        assert "Fait à Niamey, le" in html
        assert "Signature et visa" in html

    def test_devise_none_masque_la_mention(self):
        payload = sample_payload()
        payload["branding"]["currency"] = "none"
        html = build_report_html(payload)
        assert "franc CFA (XOF)" not in html
        # Le secret professionnel reste mentionné (indépendant de la devise).
        assert "secret professionnel" in html

    def test_devise_euro(self):
        payload = sample_payload()
        payload["branding"]["currency"] = "EUR"
        html = build_report_html(payload)
        assert "euro (EUR)" in html
        assert "franc CFA (XOF)" not in html

    def test_logo_en_page_de_garde(self):
        payload = sample_payload()
        payload["branding"]["logo_data_uri"] = TINY_PNG
        html = build_report_html(payload)
        assert f'<img src="{TINY_PNG}" alt="Logo' in html

    def test_logo_absent_pas_de_pastille(self):
        html = build_report_html(sample_payload())
        assert 'alt="Logo' not in html

    def test_logo_invalide_rejete(self):
        payload = sample_payload()
        payload["branding"]["logo_data_uri"] = "https://exemple.fr/logo.png"
        with pytest.raises(ValueError):
            build_report_html(payload)


class TestRenderPdf:
    def test_pdf_valide(self):
        pdf = render_pdf(sample_payload())
        assert pdf[:5] == b"%PDF-"
        assert len(pdf) > 10_000  # document multi-pages, pas un stub

    def test_pdf_gabarit_ouest_africain(self):
        payload = sample_payload()
        payload["branding"]["currency"] = "XOF"
        payload["context"]["location"] = "Niamey"
        pdf = render_pdf(payload)
        assert pdf[:5] == b"%PDF-"
        assert len(pdf) > 10_000

    @pytest.mark.skipif(sys.platform != "linux", reason="la copie embarquée est faite pour Linux")
    def test_copie_embarquee_inutilisable(self, tmp_path):
        """Il lui manque une bibliothèque : rien n'en est chargé, tout viendra du système."""
        vendor = tmp_path / "weasyprint"
        shutil.copytree(VENDOR_DIR, vendor)
        fontconfig = vendor / "lib" / "libfontconfig.so.1"
        fontconfig.write_bytes(fontconfig.read_bytes().replace(b"libxml2.so.2", b"libabsente.9"))
        script = (
            "import pathlib, sys, _report\n"
            "_report._VENDOR_DIR = pathlib.Path(sys.argv[1])\n"
            "_report._activate_vendored_native_libs()\n"
            "print(sys.argv[1] in pathlib.Path('/proc/self/maps').read_text())\n"
        )
        # Processus à part : les autres tests ont déjà chargé la vraie copie.
        run = subprocess.run(
            [sys.executable, "-c", script, str(vendor)],
            cwd=pathlib.Path(__file__).parent,
            capture_output=True,
            text=True,
        )
        assert (run.stdout.strip(), run.returncode) == ("False", 0), run.stderr
