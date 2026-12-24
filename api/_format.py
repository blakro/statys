"""
Nombres et p-values dans les phrases d'interprétation, en français.

Mêmes règles que src/lib/format.ts : la phrase et le tableau qui l'accompagne
affichent la même valeur.
"""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

_NBSP = "\u00a0"


def decimal(value: float, digits: int) -> str:
    """Au plus `digits` décimales : 1 234 567,89 ou 0,5."""
    # Arrondi sur l'écriture décimale, comme Intl.NumberFormat : 1,005 → 1,01.
    rounded = Decimal(repr(float(value))).quantize(Decimal(1).scaleb(-digits), ROUND_HALF_UP)
    text = f"{rounded:,f}"
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    text = "0" if text == "-0" else text
    return text.replace(",", _NBSP).replace(".", ",")


def measure(value: float) -> str:
    """Valeur de la variable analysée, avec une précision adaptée à sa grandeur."""
    size = abs(value)
    if size >= 1000:
        return decimal(value, 2)
    if size >= 0.001 or size == 0:
        return decimal(value, 4)
    # Trois chiffres significatifs : 0,0000123.
    return decimal(value, 2 - Decimal(repr(float(value))).adjusted())


def percent(share: float) -> str:
    """Part exprimée de 0 à 1 : 12,5 %."""
    if 0 < share < 0.0005:
        return f"moins de 0,1{_NBSP}%"
    return f"{decimal(share * 100, 1)}{_NBSP}%"


def p_equals(p: float) -> str:
    """« p = 0,032 » ou « p < 0,001 »."""
    if p < 0.001:
        return f"p{_NBSP}<{_NBSP}0,001"
    # Près du seuil de 5 %, trois décimales ne disent plus de quel côté on se trouve.
    return f"p{_NBSP}={_NBSP}{decimal(p, 4 if 0.0495 < p < 0.0505 else 3)}"
