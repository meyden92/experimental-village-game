"""Friedhof Karlshuld an der Pfaffenhofener Straße, nordöstlicher Teil am Wegekreuz. Gräber aus dem Luftbild, siehe graeber.py.

Lokale Achsen: x nach Osten, z nach Süden, y = 0 ist y = 0 der Welt.
"""
import numpy as np

from bau import Model
from graeber import feld
from ort import Ort

IDS = []
NUR_NAH = True
MITTE = np.array((1000.0, 944.0))
ORT = Ort((MITTE[0] - 1, MITTE[1]), (MITTE[0] + 1, MITTE[1]), 0.0)


def bauen(m: Model):
    feld(m, 'friedhof', MITTE, viertel=(1, -1))
