"""Lage eines Wahrzeichens: Weltkoordinaten <-> lokale Achsen."""
import numpy as np


class Ort:
    """links, rechts: Ecken der Vorderseite (x, z), von vorn gesehen. y0: Weltarhöhe von lokal y = 0."""

    def __init__(self, links, rechts, y0, mitte=None):
        a, b = np.array(links, float), np.array(rechts, float)
        self.breite = float(np.hypot(*(b - a)))
        self.r = (b - a) / self.breite
        self.v = np.array([-self.r[1], self.r[0]])  # Richtung aus der Fassade heraus
        self.o = np.array(mitte if mitte is not None else (a + b) / 2, float)
        self.y0 = y0

    def lokal(self, x, z):
        d = np.array([x, z], float) - self.o
        return float(d @ self.r), float(d @ self.v)

    @property
    def yaw(self):
        """Drehung um y für three.js (Bogenmaß)"""
        return float(np.arctan2(-self.r[1], self.r[0]))
