"""La phrase d'interprétation affiche les mêmes nombres que le tableau (src/lib/format.ts)."""

import pytest

from _format import decimal, measure, p_equals, percent


def nb(text: str) -> str:
    return text.replace("_", "\u00a0")


@pytest.mark.parametrize(
    ("value", "digits", "expected"),
    [
        (1234567.891, 2, "1_234_567,89"),
        (12, 2, "12"),
        (1.005, 2, "1,01"),
        (0.0625, 3, "0,063"),
        (-0.0001, 2, "0"),
        (1000, 0, "1_000"),
        (-4.5, 1, "-4,5"),
    ],
)
def test_decimal(value, digits, expected):
    assert decimal(value, digits) == nb(expected)


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (1986234.567, "1_986_234,57"),
        (12.34567, "12,3457"),
        (0, "0"),
        (0.00001234, "0,0000123"),
        (-4.3253e-08, "-0,0000000433"),
    ],
)
def test_measure(value, expected):
    assert measure(value) == nb(expected)


def test_percent():
    assert percent(0.738) == nb("73,8_%")
    assert percent(0.0001) == nb("moins de 0,1_%")
    assert percent(0) == nb("0_%")


def test_p_equals():
    assert p_equals(0.0321) == nb("p_=_0,032")
    assert p_equals(4.57e-30) == nb("p_<_0,001")
    # De quel côté du seuil de 5 % ?
    assert p_equals(0.0499) == nb("p_=_0,0499")
    assert p_equals(1.0) == nb("p_=_1")
