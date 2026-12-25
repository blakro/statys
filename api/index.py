"""
Moteur statistique de Statys — fonctions serverless Python (FastAPI).

Déployé sur Vercel dans le même projet que le frontend Next.js :
- en développement : uvicorn sert l'API sur le port 8000, Next.js proxifie
  /api/py/* vers elle (voir next.config.mjs) ;
- en production : Vercel exécute ce fichier comme fonction serverless.

Principe de confidentialité : l'API est sans état. Chaque requête reçoit la
tranche de données strictement nécessaire au calcul, répond, et n'écrit rien
sur disque. Aucune donnée cliente n'est stockée côté serveur.
"""

import datetime
import json
import platform
from typing import Literal
from urllib.parse import unquote

import numpy as np
import scipy
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, NonNegativeInt

try:
    # Exécution en package (uvicorn api.index:app depuis la racine).
    from api._bivariate import (
        categorical_categorical,
        categorical_numeric,
        correlation_matrix,
        correlations,
    )
    from api._report import PdfEngineUnavailable, render_pdf
    from api._stats import UnusableData, univariate_numeric
    from api._trend import trend
except ImportError:  # Exécution comme module isolé (fonction serverless Vercel).
    from _bivariate import (
        categorical_categorical,
        categorical_numeric,
        correlation_matrix,
        correlations,
    )
    from _report import PdfEngineUnavailable, render_pdf
    from _stats import UnusableData, univariate_numeric
    from _trend import trend

# Même plafond que l'import côté navigateur (MAX_ROWS dans src/lib/parse.ts).
MAX_ROWS = 500_000
# Même plafond que le regroupement côté navigateur (MAX_PERIODS dans src/lib/time-series.ts).
MAX_PERIODS = 400

app = FastAPI(
    title="Statys — moteur statistique",
    docs_url="/api/py/docs",
    openapi_url="/api/py/openapi.json",
)


@app.exception_handler(UnusableData)
def unusable_data(_request: Request, error: UnusableData) -> JSONResponse:
    """Refus motivé : le navigateur affiche ce message tel quel."""
    return JSONResponse({"detail": str(error)}, status_code=422)


@app.get("/api/py/health")
def health() -> dict:
    """Vérification de disponibilité et des versions des librairies de calcul."""
    return {
        "status": "ok",
        "python": platform.python_version(),
        "scipy": scipy.__version__,
    }


async def float64_values(request: Request) -> np.ndarray:
    """
    Colonne quantitative reçue en binaire : float64 petit-boutiste, NaN = valeur
    manquante. À 8 octets par valeur, les 500 000 lignes d'un fichier tiennent
    dans les 4,5 Mo que Vercel accepte ; en JSON, il fallait en écarter.
    """
    body = await request.body()
    if len(body) > MAX_ROWS * 8:
        raise HTTPException(status_code=413, detail="Il y a trop de données à analyser en une fois.")
    if len(body) % 8:
        raise HTTPException(status_code=422, detail="Les données reçues sont incomplètes.")
    return np.frombuffer(body, dtype="<f8")


@app.post(
    "/api/py/univariate/numeric",
    openapi_extra={
        "requestBody": {
            "required": True,
            "description": "Valeurs float64 petit-boutistes concaténées ; NaN = manquante.",
            "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
        }
    },
)
def api_univariate_numeric(values: np.ndarray = Depends(float64_values)) -> dict:
    """
    Analyse univariée d'une variable quantitative : statistiques descriptives,
    test de normalité (Shapiro-Wilk si n < 5000, sinon D'Agostino-Pearson)
    et données du QQ-plot.
    """
    return univariate_numeric(values)


class NumericPair(BaseModel):
    """Deux colonnes quantitatives alignées ligne à ligne (null = manquant)."""

    x: list[float | None] = Field(..., max_length=MAX_ROWS)
    y: list[float | None] = Field(..., max_length=MAX_ROWS)


@app.post("/api/py/bivariate/numeric-numeric")
def api_bivariate_numeric_numeric(payload: NumericPair) -> dict:
    """Corrélations Pearson / Spearman / Kendall (p-value + IC 95 %) et régression."""
    return correlations(payload.x, payload.y)


class CorrelationMatrixInput(BaseModel):
    """Colonnes quantitatives (2 à 20) pour la matrice de corrélation."""

    columns: dict[str, list[float | None]]
    method: str = "pearson"


@app.post("/api/py/bivariate/correlation-matrix")
def api_correlation_matrix(payload: CorrelationMatrixInput) -> dict:
    if len(payload.columns) > 20:
        raise HTTPException(status_code=422, detail="La matrice de corrélation accepte 20 variables au plus.")
    if sum(len(v) for v in payload.columns.values()) > 2_000_000:
        raise HTTPException(status_code=422, detail="Il y a trop de données à analyser en une fois.")
    return correlation_matrix(payload.columns, payload.method)


class GroupedValues(BaseModel):
    """Valeurs quantitatives regroupées par modalité de la variable qualitative."""

    groups: dict[str, list[float | None]]
    include_ks: bool = False


@app.post("/api/py/bivariate/categorical-numeric")
def api_bivariate_categorical_numeric(payload: GroupedValues) -> dict:
    """
    Comparaison quantitative × qualitative avec sélection automatique du test
    (Student / Welch / Mann-Whitney / ANOVA / ANOVA de Welch / Kruskal-Wallis),
    taille d'effet systématique et comparaisons deux à deux au-delà de deux groupes.
    """
    if sum(len(v) for v in payload.groups.values()) > MAX_ROWS:
        raise HTTPException(status_code=422, detail="Il y a trop de données à analyser en une fois.")
    return categorical_numeric(payload.groups, payload.include_ks)


class ContingencyInput(BaseModel):
    """Tableau de contingence agrégé côté navigateur (aucune donnée individuelle)."""

    observed: list[list[NonNegativeInt]]
    row_labels: list[str]
    col_labels: list[str]


@app.post("/api/py/bivariate/categorical-categorical")
def api_bivariate_categorical_categorical(payload: ContingencyInput) -> dict:
    """Khi-deux d'indépendance (Fisher exact ou p-value simulée si un attendu est < 5), V de Cramér, résidus."""
    if len(payload.observed) > 100 or any(len(r) > 100 for r in payload.observed):
        raise HTTPException(status_code=422, detail="Le tableau de contingence dépasse 100 modalités par variable.")
    return categorical_categorical(payload.observed, payload.row_labels, payload.col_labels)


class PeriodValues(BaseModel):
    """Une valeur par période, agrégée côté navigateur (aucune donnée individuelle)."""

    measure: str = Field(..., max_length=500)
    unit: Literal["jour", "semaine", "mois", "trimestre", "an"]
    periods: list[str] = Field(..., max_length=MAX_PERIODS)
    values: list[float | None] = Field(..., max_length=MAX_PERIODS)


@app.post("/api/py/trend")
def api_trend(payload: PeriodValues) -> dict:
    """Tendance d'une grandeur suivie par période : test de Mann-Kendall et pente de Sen."""
    return trend(payload.values, payload.periods, payload.measure, payload.unit)


class ReportImage(BaseModel):
    title: str = ""
    data_uri: str


class ReportTable(BaseModel):
    title: str = ""
    columns: list[str]
    rows: list[list[str | int | float]]


class ReportIndicator(BaseModel):
    label: str
    value: str
    note: str = ""
    # Norme respectée ou non ; None pour un chiffre sans norme.
    met: bool | None = None


class ReportSection(BaseModel):
    kind: str
    title: str
    subtitle: str = ""
    interpretation: str = ""
    images: list[ReportImage] = []
    tables: list[ReportTable] = []
    # Page de synthèse (kind « synthesis ») : chiffres clés, points à surveiller, réserves.
    indicators: list[ReportIndicator] = []
    points: list[str] = []
    notes: list[str] = []


class ReportBranding(BaseModel):
    bank_name: str = ""
    report_title: str = ""
    author: str = ""
    accent_color: str = ""
    # Devise du rapport : XOF (FCFA) par défaut, « none » pour aucune.
    currency: str = "XOF"
    # Logo de l'établissement (data URI PNG/JPEG), affiché en page de garde.
    logo_data_uri: str = ""


class ReportContext(BaseModel):
    file_name: str = ""
    row_count: int = 0
    column_count: int = 0
    import_options: str = ""
    exec_note: str = ""
    # Jour de l'export chez l'utilisateur ; à défaut, celui du serveur (UTC).
    generated_on: datetime.date | None = None
    # Date d'arrêté des données, si l'analyste l'a précisée.
    as_of: datetime.date | None = None
    # Lieu d'établissement du rapport (ex. Niamey), utilisé dans le bloc signature.
    location: str = ""
    # Identité affichée en annexe ; le journal d'audit y ajoute celle qu'il a vérifiée.
    exported_by: str = ""
    organization: str = ""


class ReportInput(BaseModel):
    branding: ReportBranding
    context: ReportContext
    sections: list[ReportSection]


def audit(event: str, request: Request, **details: object) -> None:
    """
    Journal d'audit : une ligne JSON par événement — qui, quand, quel fichier, jamais les données.
    `user_id` et `organization_id` viennent du middleware, qui a vérifié la session.
    """
    entry = {
        "event": event,
        "at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "user_id": unquote(request.headers.get("x-statys-user", "")) or None,
        "organization_id": unquote(request.headers.get("x-statys-org", "")) or None,
        **details,
    }
    print(json.dumps(entry, ensure_ascii=False), flush=True)


@app.post("/api/py/report/pdf")
def api_report_pdf(payload: ReportInput, request: Request) -> Response:
    """
    Rapport PDF premium : page de garde, sommaire, synthèse ou résumé exécutif, une
    section par analyse, méthodologie, annexes. Rendu HTML/CSS → PDF
    (WeasyPrint). Sans état : le PDF part dans la réponse, rien n'est stocké.
    """
    context = payload.context
    details = {
        # Libellés déclarés par le navigateur : lisibles, mais non vérifiés.
        "exported_by": context.exported_by,
        "organization": context.organization,
        "file_name": context.file_name,
        "sections": len(payload.sections),
    }
    try:
        pdf = render_pdf(payload.model_dump())
    except PdfEngineUnavailable as e:
        audit("pdf_export_failed", request, **details, reason=str(e.__cause__))
        raise HTTPException(status_code=503, detail=str(e))
    audit("pdf_export", request, **details, bytes=len(pdf))
    day = context.generated_on or datetime.date.today()
    filename = f"rapport-statys-{day.isoformat()}.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
