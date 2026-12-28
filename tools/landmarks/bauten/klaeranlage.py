"""Becken, Behälter und Unterstand der Kläranlage im Norden. Häuser und Hallen dort baut der Generator.

Lage, Durchmesser und Höhen aus Luftbild (Mai 2026) und Höhenmodell. Ein Foto gibt es nicht: Räumerbrücke, Geländer,
Leiter und Rohre folgen der üblichen Bauart. Lokale Achsen: x nach Osten, z nach Süden, y = 0 ist y = 0 der Welt.
"""
import numpy as np

from bau import Model
from ort import Ort

IDS = []
MITTE = np.array((-62.5, -1777.0))
ORT = Ort((MITTE[0] - 1, MITTE[1]), (MITTE[0] + 1, MITTE[1]), 0.0)
BETON, BETON_ALT, STAHL, BLECH, GRUEN = '#a9a294', '#9a9384', '#8b9294', '#a3a8a9', '#35584a'
WASSER, SCHLAMM, ALGEN = '#0e1518', '#4a463f', '#5a5a24'
#: Das südliche Rundbecken war fast leer, der Boden muss unter den Schlamm
EBEN = [(-5.8 + a, -5.8 + b, -37.8 - c, -37.8 + c, 0.5) for a, b, c in ((-8.6, 8.6, 3), (-7, 7, 5.6), (-4, 4, 8.2))]


def lokal(x, z):
    return x - MITTE[0], z - MITTE[1]


def ringwand(m: Model, x, z, r, dick, unten, oben, farbe=BETON, seg=72):
    """Runde Betonwand mit lichtem Radius r, die Krone etwas heller"""
    c = (x, 0, z)
    seg = seg if m.visible else 32
    m.lathe('stein', [(r + dick, unten), (r + dick, oben)], c, farbe, seg)
    m.lathe('stein', [(r + dick, oben), (r, oben)], c, '#b9b3a6', seg)
    m.lathe('stein', [(r, oben), (r, unten)], c, BETON_ALT, seg)


def spiegel(m: Model, x, z, r, y, farbe, mat, r0=0.0):
    """Wasser oder Schlamm. Fest ist der Grund gut 10 cm darunter."""
    if not m.visible:
        y -= 0.12
    m.lathe(mat, [(r, y), (r0, y)], (x, 0, z), farbe, 64 if m.visible else 20)


def gelaender(m: Model, a, b, hoch=1.05):
    """Rohrgeländer von a nach b, die Punkte liegen auf dem Laufrost"""
    a, b = np.array(a, float), np.array(b, float)
    auf = np.array((0, 1, 0))
    n = max(1, round(np.linalg.norm(b - a) / 1.6))
    for h in (hoch, hoch * 0.52):
        m.tube('metall', [a + auf * h, b + auf * h], 0.021, STAHL, 7)
    for i in range(n + 1):
        p = a + (b - a) * i / n
        m.tube('metall', [p, p + auf * hoch], 0.021, STAHL, 7)


def bauen(m: Model):
    kombibecken(m)
    for x, z, oben, y, farbe, mat in ((-78.5, -1837.5, 2.05, 1.8, WASSER, 'glas'), (-68.3, -1814.8, 1.75, 0.78, SCHLAMM, 'lack')):
        a, b = lokal(x, z)
        ringwand(m, a, b, 9.0, 0.32, 0.3, oben)
        spiegel(m, a, b, 9.0, y, farbe, mat)
        rohr(m, a, b, oben)
    laengsbecken(m)
    behaelter(m)
    unterstand(m)


def rohr(m: Model, x, z, oben):
    """Zulauf mit Schieber am Rand und Tauchpumpe am Galgen"""
    m.tube('metall', [(x - 6.7, oben - 1.2, z + 6.9), (x - 6.7, oben + 0.25, z + 6.9), (x - 6.1, oben + 0.25, z + 6.3), (x - 6.1, oben - 0.9, z + 6.3)], 0.08, STAHL, 10)
    m.tube('metall', [(x + 6.5, oben, z + 6.5), (x + 6.5, oben + 1.7, z + 6.5), (x + 5.6, oben + 2.0, z + 5.6)], 0.045, STAHL, 8)
    m.tube('metall', [(x + 5.6, oben + 2.0, z + 5.6), (x + 5.6, oben - 0.8, z + 5.6)], 0.008, '#3a3d3e', 5)


def kombibecken(m: Model):
    """Belebung im Ring, Nachklärung in der Mitte, darüber die Räumerbrücke, die auf der äußeren Krone fährt"""
    aussen, innen, krone = 18.85, 9.75, 1.78
    ringwand(m, 0, 0, aussen, 0.42, 0.6, krone, seg=112)
    ringwand(m, 0, 0, innen, 0.34, 0.6, krone, seg=80)
    spiegel(m, 0, 0, aussen, 1.5, WASSER, 'glas', innen + 0.34)
    spiegel(m, 0, 0, innen, 1.44, WASSER, 'glas')
    # Mittelbauwerk mit Königsstuhl
    m.lathe('stein', [(1.0, 0.8), (1.0, 1.9)], (0, 0, 0), BETON, 28)
    m.lathe('stein', [(2.0, 1.9), (2.0, 2.1)], (0, 0, 0), BETON, 32)
    m.lathe('stein', [(2.0, 2.1), (0.0, 2.1)], (0, 0, 0), '#b9b3a6', 32)
    # Zahnschwelle der Ablaufrinne
    m.lathe('metall', [(innen - 0.55, 1.36), (innen - 0.55, 1.58)], (0, 0, 0), STAHL, 80)
    m.lathe('metall', [(innen - 0.53, 1.58), (innen - 0.53, 1.36)], (0, 0, 0), STAHL, 80)
    # Brücke nach Nordosten
    winkel = np.degrees(np.arctan2(11.4, 15.9))
    with m.at((0, 0, 0), winkel):
        lang, breit, y = aussen + 0.75, 0.55, 2.42
        for s in (-1, 1):
            m.box('metall', (-1.2, y - 0.3, s * breit - 0.04), (lang, y, s * breit + 0.04), GRUEN)
            gelaender(m, (-1.1, y, s * breit), (lang - 0.1, y, s * breit))
        m.box('gitter', (-1.2, y - 0.05, -breit), (lang, y - 0.01, breit), '#7f8688')
        m.box('stein', (-0.5, 2.1, -0.5), (0.5, y - 0.3, 0.5), BETON)
        # Fahrwerk auf der Krone
        for s in (-1, 1):
            with m.at((aussen + 0.21, krone + 0.17, s * 0.75), axes=((0, 1, 0), (1, 0, 0), (0, 0, -1))):
                m.box('lack', (-0.17, -0.07, -0.17), (0.17, 0.07, 0.17), '#1c1e1f', bevel=0.03)
        m.box('metall', (aussen - 0.1, krone + 0.2, -0.85), (aussen + 0.5, y - 0.28, 0.85), GRUEN, bevel=0.02)
        m.box('lack', (aussen - 0.9, y, 0.2), (aussen - 0.45, y + 0.95, 0.48), '#c9ccc8', bevel=0.02)
        # Räumschilde hängen ins Wasser
        for x in (3.2, 5.6, 8.0):
            m.tube('metall', [(x, y - 0.25, 0), (x, 1.2, 0)], 0.035, STAHL, 7)
    # Zulaufsteg zur Trennwand
    r = np.radians(180 - 36)
    d = np.array((np.cos(r), 0, -np.sin(r)))
    m.tube('metall', [d * 1.9 + (0, 2.0, 0), d * (innen + 0.2) + (0, 2.0, 0)], 0.11, STAHL, 12)


def laengsbecken(m: Model):
    """Neues Becken aus hellem Beton, zuletzt noch ohne Technik, das Wasser darin grün"""
    ecken = [lokal(*p) for p in ((-59.5, -1750.9), (-52.0, -1754.8), (-34.8, -1716.8), (-42.4, -1713.5))]
    a, b = np.array(ecken[0]), np.array(ecken[3])
    lang = np.hypot(*(b - a))
    # x läuft vom Nord- zum Südende, z quer nach Westen
    d = (b - a) / lang
    with m.at((a[0], 0, a[1]), axes=((d[0], 0, d[1]), (0, 1, 0), (-d[1], 0, d[0]))):
        breit, t, oben, hell = 8.4, 0.36, 2.0, '#c2bdb0'
        wand = lambda x0, x1, z0, z1, h=oben: m.box('stein', (x0, -0.6, -z1), (x1, h, -z0), hell, bevel=0.015, skip='y-')
        wand(0, lang, 0, t)
        wand(0, lang, breit - t, breit)
        for x in (0, 2.7, lang - 6.0, lang - t):
            wand(x, x + t, t, breit - t)
        wand(lang - 6.0 + t, lang - t, breit / 2 - t / 2, breit / 2 + t / 2)
        tief = 0.12 if not m.visible else 0
        for x0, x1, farbe, mat in ((t, 2.7, WASSER, 'glas'), (2.7 + t, lang - 6.0, ALGEN, 'lack'), (lang - 6.0 + t, lang - t, WASSER, 'glas')):
            y = 1.25 - tief
            m.quad(mat, (x0, y, -t), (x1, y, -t), (x1, y, -breit + t), (x0, y, -breit + t), farbe)
        # Abdeckplatte und Leiter am Nordende
        m.box('gitter', (2.7, oben, -5.8), (4.6, oben + 0.05, -3.4), '#8f9696')
        for s in (-0.22, 0.22):
            m.tube('metall', [(8 + s, 0, 0.12), (8 + s, oben + 1.0, 0.12), (8 + s, oben + 1.0, -0.3), (8 + s, oben, -0.3)], 0.02, STAHL, 7)
        for h in np.arange(0.3, oben, 0.28):
            m.tube('metall', [(7.78, h, 0.12), (8.22, h, 0.12)], 0.014, STAHL, 6)


def behaelter(m: Model):
    """Runder Behälter mit Blechmantel und Kegeldach, dahinter der Treppenturm"""
    x, z = lokal(-60.3, -1693.0)
    r, traufe, spitze, seg = 5.75, 11.2, 13.4, 56
    c = (x, 0, z)
    seg = seg if m.visible else 28
    m.lathe('stein', [(r + 0.35, -0.7), (r + 0.35, 0.25)], c, BETON, seg)
    m.lathe('stein', [(r + 0.35, 0.25), (r, 0.25)], c, '#b9b3a6', seg)
    m.lathe('trapez', [(r, 0.2), (r, traufe)], c, BLECH, seg)
    m.lathe('metall', [(r + 0.14, traufe - 0.22), (r + 0.14, traufe + 0.02)], c, STAHL, seg)
    m.lathe('metall', [(r, traufe - 0.22), (r + 0.14, traufe - 0.22)], c, STAHL, seg)
    m.lathe('blech', [(r + 0.14, traufe + 0.02), (0.35, spitze)], c, '#b4b8b8', seg)
    m.lathe('metall', [(0.36, spitze - 0.05), (0.36, spitze + 0.35)], c, STAHL, 20)
    m.lathe('metall', [(0.42, spitze + 0.35), (0.0, spitze + 0.42)], c, STAHL, 20)
    if not m.visible:
        return
    for w in np.linspace(0, 2 * np.pi, 29)[:-1]:
        d = np.array((np.cos(w), 0, np.sin(w)))
        m.tube('blech', [np.array(c) + d * (r + 0.12) + (0, traufe + 0.05, 0), np.array(c) + d * 0.4 + (0, spitze + 0.03, 0)], 0.035, '#a4a9a9', 6)
    for h in (2.9, 5.7, 8.5):
        m.lathe('metall', [(r + 0.03, h), (r + 0.03, h + 0.1)], c, STAHL, seg)
    # Leiter mit Rückenschutz an der Nordseite, oben ein Podest
    with m.at((x - 1.6, 0, z - np.sqrt(r * r - 1.6 ** 2)), axes=((-1, 0, 0), (0, 1, 0), (0, 0, -1))):
        for s in (-0.24, 0.24):
            m.tube('metall', [(s, 0.1, 0.2), (s, traufe + 1.1, 0.2)], 0.025, STAHL, 7)
        for h in np.arange(0.4, traufe + 0.3, 0.3):
            m.tube('metall', [(-0.24, h, 0.2), (0.24, h, 0.2)], 0.013, STAHL, 5)
        bogen = [(-0.34 * np.cos(t), 0.22 + 0.62 * np.sin(t)) for t in np.linspace(0, np.pi, 9)]
        for h in np.arange(2.6, traufe + 1.0, 0.9):
            m.tube('metall', [(p, h, q) for p, q in bogen], 0.014, STAHL, 5)
        for p, q in bogen[1::2]:
            m.tube('metall', [(p, 2.6, q), (p, traufe + 0.9, q)], 0.011, STAHL, 5)
    # Rohre aus dem Boden in den Mantel
    for w, h in ((0.5, 1.4), (0.62, 1.4), (2.4, 2.1)):
        d = np.array((np.cos(w), 0, np.sin(w)))
        m.tube('metall', [np.array(c) + d * (r + 0.7) + (0, -0.3, 0), np.array(c) + d * (r + 0.7) + (0, h, 0), np.array(c) + d * (r - 0.1) + (0, h, 0)], 0.09, STAHL, 10)
    m.box('lack', (x + 2.0, 0, z + r + 0.6), (x + 2.8, 1.7, z + r + 1.0), '#c4c7c3', bevel=0.02)


def unterstand(m: Model):
    """Blaues Blechdach zwischen den Rundbecken"""
    x, z = lokal(-64.5, -1830.5)
    with m.at((x, 1.2, z), 17):
        for a in (-2.8, 2.8):
            for b in (-1.2, 1.2):
                m.box('metall', (a - 0.05, -0.2, b - 0.05), (a + 0.05, 2.35, b + 0.05), STAHL)
        m.box('trapez', (-2.9, 0.05, -1.3), (2.9, 2.3, -1.24), '#6d8fb8')
        for s in (-2.9, 2.84):
            m.box('trapez', (s, 0.05, -1.3), (s + 0.06, 2.3, 1.2), '#6d8fb8')
        m.box('trapez', (-3.1, 2.35, -1.45), (3.1, 2.43, 1.45), '#3465b0')
        m.box('stein', (-2.0, -0.1, -0.9), (-0.6, 1.1, 0.1), BETON, bevel=0.02)
        m.box('lack', (0.4, -0.1, -0.9), (1.5, 1.5, -0.4), '#c4c7c3', bevel=0.02)
