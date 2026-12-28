"""Friedhof in Neuschwetzingen: Gräber aus dem Luftbild, siehe graeber.py. Lokale Achsen: x nach Osten, z nach Süden, y = 0 ist y = 0 der Welt."""
import numpy as np

from bau import Model
from graeber import feld, kruzifix
from ort import Ort

IDS = []
NUR_NAH = True
MITTE = np.array((1629.0, -2072.0))
ORT = Ort((MITTE[0] - 1, MITTE[1]), (MITTE[0] + 1, MITTE[1]), 0.0)


def bauen(m: Model):
    feld(m, 'friedhof-nord', MITTE)
    kruzifix(m, 1631.56 - MITTE[0], -0.7, -2062.92 - MITTE[1], 3)
