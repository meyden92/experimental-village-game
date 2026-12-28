"""Schild und Kranzständer der Holzbude „Deko Kränze“ an der Zufahrt zur Hauptstraße 75, nach Straßenfotos von 2025. Gestaltung angenommen, die Bude steht in der Ausstattung."""
import numpy as np

from bau import Model
from geschaeft import schild
from ort import Ort

IDS = []
NUR_NAH = True
ORT = Ort((460.0, 442.9), (462.9, 445.7), 0.5, mitte=(461.7, 444.2))


def bauen(m: Model):
    for x in (-0.95, 0.95):
        m.box('holz', (x - 0.05, -0.4, -0.05), (x + 0.05, 1.95, 0.05), '#6b4a32')
    m.box('holz', (-1.05, 1.3, -0.03), (1.05, 1.9, 0.03), '#8a6444')
    for s in (0, 180):
        with m.at((0, 0, 0), s):
            schild(m, -1.0, 1.34, 1.0, 1.86, '#f1e6c8', 'Deko Kränze', '#4d6b3c', 0.5, 0.045, '#8a6444', 'DejaVu Serif', 1.65, True)
    if not m.visible:
        return
    m.box('holz', (-0.95, 0.95, -0.02), (0.95, 1.0, 0.02), '#6b4a32')
    r = np.random.default_rng(461)
    for i, x in enumerate((-0.62, 0.0, 0.62)):
        t = np.linspace(0, 2 * np.pi, 19 if m.full else 8)
        m.tube('stoff', [(x + 0.2 * np.cos(a), 0.74 + 0.2 * np.sin(a), 0.07) for a in t], 0.055, ('#4c6b34', '#7a5c3a', '#577a3b')[i], 7 if m.full else 4, caps=False)
        if m.full:
            for a in np.linspace(0, 2 * np.pi, 9)[:-1]:
                m.ball('lack', (x + 0.2 * np.cos(a), 0.74 + 0.2 * np.sin(a), 0.125), 0.022, ('#b5322d', '#e8c25a', '#f1ede0')[r.integers(3)], 6)
