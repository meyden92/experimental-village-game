"""Friedhof Karlshuld an der Pfaffenhofener Straße, südöstlicher Teil am Wegekreuz. Gräber aus dem Luftbild, siehe graeber.py.

Lokale Achsen: x nach Osten, z nach Süden, y = 0 ist y = 0 der Welt.
"""
import numpy as np

from bau import Model
from graeber import feld, kruzifix
from ort import Ort

IDS = []
NUR_NAH = True
MITTE = np.array((1018.0, 986.0))
ORT = Ort((MITTE[0] - 1, MITTE[1]), (MITTE[0] + 1, MITTE[1]), 0.0)


def bauen(m: Model):
    feld(m, 'friedhof', MITTE, viertel=(1, 1))
    kruzifix(m, 1000.98 - MITTE[0], 0.25, 971.54 - MITTE[1], 155)
