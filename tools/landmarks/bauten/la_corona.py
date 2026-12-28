"""Vorplatz der Eisdiele La Corona an der Klosterwirtschaft: Eiswagen, Stehtische und Schildertafel nach Straßenfotos von 2025.
Die genaue Stelle und die Gestaltung sind angenommen, Biertische und Hütte stehen schon in der Ausstattung."""
import numpy as np

from bau import Model
from geschaeft import aufsteller
from kleinladen import leuchten, schild  # noqa: F401
from markt import werbemast
from ort import Ort

IDS = []
NUR_NAH = True
# r läuft an der Straße entlang nach Südosten, +z zeigt zur Straße
ORT = Ort((-106.0, -117.0), (-98.8, -110.1), 1.19, mitte=(-103.0, -115.5))
ROT, CREME = '#b5322d', '#f6eedb'


def eiswagen(m: Model, x, z, yaw):
    with m.at((x, 0, z), yaw):
        m.box('lack', (-0.95, 0.38, -0.45), (0.95, 1.05, 0.45), CREME, bevel=0.03)
        m.box('metall', (-1.0, 1.05, -0.5), (1.0, 1.09, 0.5), '#cfd3d4')
        for s in (-1, 1):
            t = np.linspace(0, 2 * np.pi, 25 if m.full else 9)
            for zz in (-0.5, 0.5):
                m.tube('metall', [(s * 0.55 + 0.36 * np.cos(a), 0.36 + 0.36 * np.sin(a), zz) for a in t], 0.022, '#3b3d3f', 6, caps=False)
            if m.full:
                for a in t[:-1:3]:
                    m.tube('metall', [(s * 0.55, 0.36, 0.5), (s * 0.55 + 0.36 * np.cos(a), 0.36 + 0.36 * np.sin(a), 0.5)], 0.008, '#a88b4d', 4)
            for zz in (-0.45, 0.45):
                m.tube('metall', [(s * 0.92, 1.05, zz), (s * 0.92, 2.15, zz)], 0.018, '#d8d5cc', 6)
        # gestreiftes Dach
        n = 8 if m.full else 1
        for i in range(n):
            a, b = -1.15 + 2.3 * i / n, -1.15 + 2.3 * (i + 1) / n
            for s in (-1, 1):
                q = [(a, 2.12, s * 0.7), (b, 2.12, s * 0.7), (b, 2.45, 0), (a, 2.45, 0)]
                v = [(a, 1.95, s * 0.7), (b, 1.95, s * 0.7), (b, 2.12, s * 0.7), (a, 2.12, s * 0.7)]
                for p in (q, v):
                    m.quad('stoff', *p, ROT if i % 2 else CREME)
                    m.quad('stoff', *p[::-1], ROT if i % 2 else CREME)
        if m.visible:
            for i, c in enumerate(('#6b432c', '#f1e3b0', '#e58fa0', '#cfe0b4', '#f2c417', '#b5322d')):
                m.lathe('metall', [(0.0, 1.1), (0.11, 1.1), (0.12, 1.2), (0.0, 1.2)], (-0.7 + i * 0.28, 0, 0.12), '#d5d8d9', 14 if m.full else 6)
                m.ball('lack', (-0.7 + i * 0.28, 1.19, 0.12), 0.09, c, 9 if m.full else 5)
        with m.at((0, 0, 0.45)):
            schild(m, -0.7, 0.55, 0.7, 0.92, CREME, 'Gelato', ROT, 0.6, 0.012, CREME, 'DejaVu Serif', 0.95, True)


def stehtisch(m: Model, x, z):
    m.lathe('metall', [(0.24, 0), (0.24, 0.03), (0.03, 0.05), (0.03, 1.06), (0.0, 1.06)], (x, 0, z), '#6d7072', 14 if m.full else 6)
    m.lathe('holz', [(0.0, 1.06), (0.35, 1.06), (0.35, 1.1), (0.0, 1.1)], (x, 0, z), '#a9825a', 20 if m.full else 8)


def bauen(m: Model):
    eiswagen(m, 0, 0, 0)
    for x, z in ((2.6, 0.7), (4.1, -0.3), (2.9, -1.4)):
        stehtisch(m, x, z)
    werbemast(m, 6.6, 1.6, 90, 1.3, 0.4, 2.9, CREME, (('La Corona', ROT, 0.24, 2.4), ('Gelateria', '#5a4030', 0.17, 1.95), ('Eis · Kaffee', '#5a4030', 0.13, 1.5)))
    aufsteller(m, -1.9, 0.9, -15, (ROT, CREME), 402)
