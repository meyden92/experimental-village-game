"""Altarraum von St. Ludwig: Hochaltar, zwei Seitenaltäre, Volksaltar, Ambo. Eigenes Modell, damit der Dreiecksrahmen reicht."""
from bauten.st_ludwig_innen import ORT as KIRCHE, altarraum

IDS = []
ORT = KIRCHE


def bauen(m):
    altarraum(m)
