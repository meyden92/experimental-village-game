"""Räume im Wohnhaus des Hofstetter Hofs, eingerichtet wie 1923: Stube mit Bettnische, Schlafzimmer, Flur, Küche, Kammer, Stall.

Möbel, Farben und Wandmuster nach Fotos von Calistemon (CC BY-SA 4.0, nur angesehen). Welche Tür wohin führt, zeigt kein Foto:
Die Einteilung folgt den Fenstern der Fassade und dem, was auf den Bildern neben den Fenstern steht.
Beide Haustüren stehen offen, die Katze kann hinein. Achsen und Lage wie in hofstetter_hof.py.
"""
from contextlib import contextmanager

import numpy as np
from shapely.geometry import Polygon, box as rect

from bau import Model, srgb
from innen import (Raum, bank, bett, bild, herd, kachelofen, kissen, kommode, kruzifix, pendel, raum, rohr, schablone,
                   schrank, sofa, stoff, stuhl, tasse, teller, tisch, topf, tuerblatt, vitrine, zarge)
from bauten.hofstetter_hof import ORT as HOF

IDS = []
ORT = HOF
INNEN = [[-2.6, 2.6, -12.42, -0.4, 0.0, 2.65]]          # x, z, y: hier gewöhnt sich das Auge an das Zimmerlicht
B, H, WAND = 0.12, 2.6, 0.14

kreis = lambda x, y, rx, ry=None, n=10: Polygon([(x + rx * np.cos(a), y + (ry or rx) * np.sin(a)) for a in np.linspace(0, 6.283, n + 1)[:-1]])


def band(y0, y1, c, z=0.002):
    return lambda m, L, H, frei: m.plate('putzglatt', rect(0, H - y0, L, H - y1).intersection(frei), z, z, c, sides=False)


def muster(*teile):
    return lambda m, L, H, frei: [t(m, L, H, frei) for t in teile]


def rosen(x, y):
    yield rect(x - 0.3, y - 0.004, x + 0.3, y + 0.004), '#5f7f79'
    for dx, dy, r, c in ((-0.11, 0.0, 0.05, '#a06a35'), (0.1, 0.015, 0.045, '#b98146'), (0.0, -0.03, 0.036, '#8a5830')):
        yield kreis(x + dx, y + dy, r), c
        yield kreis(x + dx + 0.008, y + dy + 0.008, r * 0.5, n=7), '#d9b073'
    for dx, dy in ((-0.04, 0.045), (0.17, -0.03), (-0.17, 0.04), (0.05, 0.05)):
        yield kreis(x + dx, y + dy, 0.034, 0.015, 6), '#3f6d68'


def zacken(farbe, tief=0.1):
    """Spitzenborte aus Bögen, Punkten und Troddeln"""
    def form(x, y):
        yield rect(x - 0.075, y + 0.055, x + 0.075, y + 0.068), farbe
        yield kreis(x, y + 0.03, 0.021, n=8), farbe
        yield Polygon([(x - 0.06, y + 0.052), (x + 0.06, y + 0.052), (x, y - 0.0)]).difference(Polygon([(x - 0.045, y + 0.046), (x + 0.045, y + 0.046), (x, y + 0.012)])), farbe
        for i in range(3):
            yield kreis(x, y - 0.018 - i * tief * 0.25, 0.008 - i * 0.0015, n=6), farbe
    return form


def sterne(x, y):
    t = np.linspace(0, 6.283, 13)[:-1]
    r = np.where(np.arange(12) % 2, 0.02, 0.043)
    yield Polygon(np.c_[x + r * np.cos(t), y + r * np.sin(t)]), '#d9c25a'
    yield kreis(x, y, 0.011, n=6), '#2b4c9c'


def streifen(abstand, farbe):
    def male(m, L, H, frei):
        for x in np.arange(abstand * 0.6, L - 0.1, abstand):
            m.plate('putzglatt', rect(x - 0.012, 0, x + 0.012, H - 0.17).intersection(frei), 0.002, 0.002, farbe, sides=False)
    return male


def tupfen(farbe, zahl, saat, gross=0.045, oben=0.2):
    """Schwammtechnik: viele kleine unregelmäßige Tupfer"""
    def male(m, L, H, frei):
        g = np.random.default_rng(saat)
        for _ in range(int(zahl * L)):
            x, y = g.uniform(0.03, L - 0.03), g.uniform(0.3, H - oben)
            t = np.linspace(0, 6.283, 6)[:-1] + g.uniform(0, 1)
            r = gross * g.uniform(0.35, 1.0) * g.uniform(0.5, 1.2, 5)
            q = Polygon(np.c_[x + r * np.cos(t), y + r * np.sin(t)])
            if q.is_valid and frei.contains(q):
                m.plate('putzglatt', q, 0.0015, 0.0015, srgb(farbe) * g.uniform(0.85, 1.15), sides=False)
    return male


STUBE = Raum(-2.6, 0.74, -0.4, -3.75, B, H, '#d6c9a0', muster(band(0.2, 0.03, '#6f938c'), schablone(rosen, None, 0.46, 0.115), band(0.215, 0.205, '#3a3328')),
             fenster={'v': [(0.74 + 1.35, 1.12, 0.74, 0.98), (0.74 - 0.05, 1.12, 0.74, 0.98)], 'l': [(0.38, 1.52, 0.5, 0.82), (2.23, 1.52, 0.5, 0.82)]},
             tueren={'h': [(0.85, 0.8, 1.95)], 'r': [(2.8, 0.75, 1.92)]}, wolken=0.15, saat=1)
SCHLAF = Raum(0.88, 2.6, -0.4, -3.75, B, H, '#3f6cc4', muster(tupfen('#5580d6', 380, 3, 0.022), streifen(0.62, '#b9b25c'), band(0.16, 0.04, '#e3dcae'), schablone(sterne, None, 0.12, 0.1)),
              fenster={'v': [(2.6 - 1.62, 1.12, 0.74, 0.98)], 'r': [(2.6, 1.25, 0.6, 0.8), (0.4, 1.25, 0.6, 0.8)]}, tueren={'l': [(0.55, 0.75, 1.92)]}, wolken=0.1, saat=2)
FLUR = Raum(-2.6, 2.6, -3.89, -5.11, B, H, '#e6e5e0', muster(schablone(zacken('#2f4fae'), None, 0.15, 0.16)), tueren={'l': [(0.61, 0.86, 2.4)], 'v': [(4.35, 0.8, 1.95)], 'h': [(3.9, 0.8, 1.95)]}, saat=3, wolken=0.04)
KUECHE = Raum(-2.6, 2.6, -5.25, -7.65, B, H, '#dcc596', muster(tupfen('#cba768', 420, 5, 0.025), band(0.15, 0.03, '#d9cdbd'), schablone(zacken('#8d7393', 0.05), None, 0.15, 0.1)),
              fenster={'l': [(1.65, 1.52, 0.5, 0.82)]}, tueren={'v': [(1.3, 0.8, 1.95)], 'h': [(2.9, 0.8, 1.95)]}, saat=4)
KAMMER = Raum(-2.6, 2.6, -7.79, -9.75, B, H, '#7fa3d8', muster(schablone(zacken('#36539f', 0.12), None, 0.15, 0.12)), fenster={'l': [(1.28, 1.52, 0.5, 0.82)], 'r': [(0.86, 1.25, 0.6, 0.8)]},
              tueren={'v': [(2.3, 0.8, 1.95)]}, saat=6, wolken=0.17)
STALL = Raum(-2.6, 2.6, -9.89, -12.42, B, H - 0.15, '#dddad2', fenster={'l': [(2.21, 1.52, 0.5, 0.82)], 'r': [(1.28, 1.25, 0.6, 0.8)]}, tueren={'l': [(0.76, 0.84, 2.3)]}, saat=7, wolken=0.13, decke_farbe='#dcd9d1')


@contextmanager
def an(m: Model, r: Raum, wand, u, vor=0.0, boden=True):
    """Achsen für ein Möbelstück an der Wand: Rückseite z = 0, vorn in den Raum, Mitte bei u"""
    a, b = r.wand(wand)
    with m.facing(a, b), m.at((u, r.boden if boden else 0, vor)):
        yield


def stube(m: Model):
    raum(m, STUBE, boden_farbe='#94604f')
    with an(m, STUBE, 'v', 2.25, 0.05):
        sofa(m, 1.72, '#8d9691', '#2e3133', saat=3)
    with m.at((-1.45, B, -1.95)):
        tisch(m, 0.95, 0.66, 0.74, '#5b3d2b', '#74503f')
    with an(m, STUBE, 'l', 1.3, 0.03):
        kommode(m, 0.95, 0.82, 0.48, '#8a5a35')
        vitrine(m, 0.82, 0.85, 0.92, 0.3, '#7c4e2d')
    with an(m, STUBE, 'h', 2.0, 0.06):
        kachelofen(m, 0.52, 0.45, 1.72, '#1f4d74', 2)
        if m.visible:
            rohr(m, [(0, 1.7, 0.22), (0, 2.06, 0.22), (-0.35, 2.06, 0.22), (-0.35, 2.06, -0.08)])
    # Bettnische hinter dem Vorhang
    with m.at((-0.12, B, -3.72)):
        bett(m, 0.82, 1.93, '#54321f', '#e4dcdc', saat=11, kissen_farbe='#ecd9da')
    if m.visible:
        with m.facing((-0.2, -2.95), (-0.2, -1.75)):
            m.box('holz', (-0.85, 2.1, -0.02), (1.2, 2.14, 0.02), '#3f2a1e')
            stoff(m, -0.05, 0.62, B + 0.03, 2.1, 0.0, '#7d5c3c', 5, falten=8, tief=0.04)
    with an(m, STUBE, 'r', 0.85, boden=False):
        bild(m, 0.0, 1.72, 0.38, 0.5, 'landschaft', saat=1)
        bild(m, 0.62, 1.74, 0.26, 0.38, 'landschaft', saat=2)
    pendel(m, -1.45, -1.95, H, 0.5, '#d9dedb')
    if m.full:
        with m.at((-1.3, B + 0.74, -1.9)):
            m.lathe('lack', [(0, 0), (0.05, 0), (0.075, 0.08), (0.055, 0.16), (0.05, 0.2), (0.06, 0.215), (0.05, 0.205)], (0, 0, 0), '#d8d5c8', 16)


def schlafzimmer(m: Model):
    raum(m, SCHLAF, boden_farbe='#7c5a48', leiste='#2747a0')
    with m.at((1.2, B, -3.72)):
        bett(m, 1.36, 1.96, '#c08038', '#e9e3e6', doppel=True, saat=21, kissen_farbe='#efe6ea')
    with an(m, SCHLAF, 'h', 0.98, boden=False):
        bild(m, 0, 1.75, 0.72, 0.42, 'maria', '#a5823f', 4)
    with an(m, SCHLAF, 'v', 0.36, 0.02):
        kommode(m, 0.6, 0.72, 0.4, '#9b6430')
        if m.full:
            m.lathe('lack', [(0, 0.75), (0.1, 0.75), (0.17, 0.83), (0.175, 0.84), (0.16, 0.83), (0.0, 0.765)], (0, 0, 0.21), '#e6e4dd', 20)
            m.lathe('lack', [(0, 0.77), (0.05, 0.77), (0.07, 0.86), (0.04, 0.96), (0.05, 1.0), (0.04, 0.99)], (0.03, 0, 0.21), '#e9e7e0', 16)


def flur(m: Model):
    raum(m, FLUR, boden_farbe='#967a62')
    # helle Holztafeln der Ausstellung, der Text ist nur angedeutet
    for i, u in enumerate((0.75, 1.55, 2.35)):
        with an(m, FLUR, 'h', u, 0.012, boden=False):
            m.box('holz', (-0.3, 0.45, 0), (0.3, 2.15, 0.02), '#c9ab8c', bevel=0.003, skip='z-')
            if m.full:
                m.plate('lack', rect(-0.2, 1.5, 0.2, 1.85), 0.022, 0.022, ['#93a58c', '#6b6964', '#7a7872'][i], sides=False)
                m.plate('lack', rect(-0.17, 0.75, 0.17, 1.42), 0.022, 0.022, '#e4e2dc', sides=False)
                g = np.random.default_rng(i)
                for y in np.arange(0.8, 1.38, 0.03):
                    if g.random() > 0.15:
                        m.plate('lack', rect(-0.15, y, g.uniform(-0.02, 0.15), y + 0.008), 0.027, 0.027, '#6d6b67', sides=False)
                if i:
                    m.plate('lack', Polygon([(-0.12, 1.56), (0.12, 1.56), (0.12, 1.66), (0.0, 1.76), (-0.12, 1.66)]), 0.027, 0.027, '#a9a7a0', sides=False)
    # Truhe am Ende des Flurs
    with an(m, FLUR, 'r', 0.6, 0.03):
        m.box('holz', (-0.45, 0.05, 0), (0.45, 0.5, 0.45), '#6a4b33', bevel=0.01)
        m.box('holz', (-0.48, 0.5, -0.01), (0.48, 0.55, 0.48), '#7a583d', bevel=0.012)
        if m.full:
            for s in (-0.28, 0.28):
                m.box('metall', (s - 0.02, 0.08, 0.45), (s + 0.02, 0.53, 0.456), '#2b2926')
    if m.full:
        with an(m, FLUR, 'v', 1.1, 0.05):                      # Reisigbesen
            m.tube('holz', [(0, 0.35, 0.18), (0.03, 1.5, 0.0)], 0.013, '#9b8562', 8)
            g = np.random.default_rng(8)
            for _ in range(40):
                m.tube('holz', [(0, 0.42, 0.17), (g.uniform(-0.12, 0.12), 0.0, 0.2 + g.uniform(-0.06, 0.06))], 0.004, '#6b5237', 4, caps=False)
    pendel(m, 0.0, -4.5, H, 0.35)


def kueche(m: Model):
    raum(m, KUECHE, boden_farbe='#c4a88a')
    # Büfett neben dem Fenster
    with an(m, KUECHE, 'l', 0.5, 0.03):
        c = '#d3cfae'
        schrank(m, 0.84, 0.82, 0.46, c)
        vitrine(m, 0.8, 1.2, 0.72, 0.28, c)
        for s in (-0.39, 0.39):
            m.box('holz', (s - 0.015, 0.88, 0), (s + 0.015, 1.2, 0.28), c)
        if m.full:
            topf(m, 0.05, 0.89, 0.22, 0.13, 0.07, '#a3352c')
    # Bank, Tisch, Stühle
    with an(m, KUECHE, 'v', 2.75, 0.03):
        bank(m, 1.75, '#8a7a4c')
    with m.at((-1.0, B, -6.03)):
        tisch(m, 1.25, 0.72, 0.75, '#94814f', '#a48a63')
        if m.full:
            for x, z in ((-0.4, 0.12), (0.1, 0.16), (0.42, -0.12)):
                teller(m, x, 0.75, z, 0.115)
            teller(m, -0.1, 0.75, -0.14, 0.16, '#dfe3e4')
            tasse(m, 0.2, 0.75, -0.18, 0.05, 0.085, '#e6e3da')
            tasse(m, -0.38, 0.75, -0.16, 0.045, 0.08, '#e6e3da')
            m.lathe('lack', [(0, 0), (0.06, 0), (0.09, 0.07), (0.075, 0.14), (0.055, 0.18), (0.065, 0.2), (0.05, 0.19)], (-0.02, 0.75, 0.0), '#e8e5dc', 18)
    for x, z, w in ((-0.95, -6.55, 0), (0.0, -6.0, 90)):
        with m.at((x, B, z), w + 180):
            stuhl(m, '#8f7d45')
    # Sparherd, Rohr zur Wand, Töpfe
    with an(m, KUECHE, 'h', 1.45, 0.0):
        herd(m, 1.15, 0.62, 0.8)
        if m.visible:
            rohr(m, [(0.38, 0.8, 0.2), (0.38, 1.98, 0.2), (0.85, 2.05, 0.2), (0.85, 2.05, -0.1)], 0.06)
        if m.full:
            topf(m, -0.33, 0.8, 0.32, 0.12, 0.13, '#23211f')
            topf(m, 0.02, 0.8, 0.36, 0.1, 0.075, '#a3352c')
            topf(m, 0.3, 0.8, 0.45, 0.1, 0.08, '#a3352c')
            with m.at((-0.12, 0.98, 0.02), axes=((1, 0, 0), (0, 0.15, -0.99), (0, 0.99, 0.15))):
                m.lathe('lack', [(0, 0), (0.15, 0.0), (0.17, 0.035), (0.16, 0.035), (0.14, 0.012), (0, 0.012)], (0, 0, 0), '#8f3a30', 20)
    pendel(m, -0.8, -6.3, H, 0.42)
    if m.full:                                               # Holzkorb mit Scheiten
        g = np.random.default_rng(14)
        with an(m, KUECHE, 'h', 0.42, 0.28):
            for _ in range(16):
                y, z = g.uniform(0.04, 0.3), g.uniform(-0.18, 0.18)
                m.tube('holz', [(-0.2 + g.uniform(-0.03, 0.03), y, z), (0.2, y + g.uniform(-0.02, 0.02), z)], g.uniform(0.03, 0.05), ['#8d7453', '#6d5640', '#a58a63'][g.integers(3)], 6)


def kammer(m: Model):
    raum(m, KAMMER, boden_farbe='#93493d', leiste='#27479c')
    with m.at((-2.57, B, -7.83), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
        bett(m, 0.88, 1.92, '#5e3b26', '#8fa3bb', saat=31, kissen_farbe='#dcd9da')
    with an(m, KAMMER, 'v', 4.1, boden=False):
        bild(m, -0.32, 1.8, 0.32, 0.46, 'oval', saat=6)
        bild(m, 0.32, 1.78, 0.26, 0.38, 'oval', saat=7)
        kruzifix(m, 0, 1.95, 0.4)
    with m.at((-0.75, B, -9.15)):
        tisch(m, 0.95, 0.6, 0.76, '#8a5c38', '#94663f', lade=True)
        if m.full:                                           # Waschschüssel und Schuhe zum Putzen
            topf(m, 0.25, 0.76, -0.05, 0.16, 0.07, '#e4e4e0', griffe=False)
            for s in (0, 1):
                with m.at((-0.28 + s * 0.13, 0.76, 0.05), 25 + 14 * s):
                    kissen(m, -0.045, 0.045, 0.012, -0.13, 0.13, 0.075, '#2f2620', 40 + s, 'lack')
                    m.box('lack', (-0.045, 0, -0.13), (0.045, 0.014, 0.13), '#1c1713', bevel=0.004)
                    m.lathe('lack', [(0.042, 0.03), (0.04, 0.12), (0.044, 0.15), (0.036, 0.15), (0.034, 0.05)], (0, 0, -0.08), '#332921', 12)
    with m.at((-0.55, B, -8.55)):                            # Melkschemel
        m.lathe('holz', [(0, 0.38), (0.15, 0.385), (0.16, 0.4), (0.15, 0.42), (0, 0.41)], (0, 0, 0), '#b39a62', 18) if m.visible else m.box('holz', (-0.14, 0.38, -0.14), (0.14, 0.42, 0.14), '#b39a62')
        for w in (0.4, 2.5, 4.6):
            m.tube('holz', [(0.1 * np.cos(w), 0.39, 0.1 * np.sin(w)), (0.17 * np.cos(w), 0, 0.17 * np.sin(w))], 0.014, '#a88f58', 8)
    with an(m, KAMMER, 'h', 0.75, 0.02):                     # Regal mit Schüsseln
        for y in (0.12, 0.42, 0.72):
            m.box('holz', (-0.42, y, 0), (0.42, y + 0.025, 0.3), '#5b4231', bevel=0.004)
        for x in (-0.42, 0.39):
            m.box('holz', (x, 0, 0), (x + 0.03, 0.75, 0.3), '#5b4231')
        if m.full:
            topf(m, -0.2, 0.745, 0.15, 0.16, 0.07, '#dfe2e0', griffe=False)
            topf(m, 0.18, 0.445, 0.15, 0.12, 0.09, '#7a7f80')
            topf(m, -0.18, 0.145, 0.15, 0.13, 0.12, '#4d5a66')
    with an(m, KAMMER, 'h', 4.2, 0.02):
        schrank(m, 1.05, 1.9, 0.52, '#6b4329')
    pendel(m, -0.6, -8.8, H, 0.3)


def stall(m: Model):
    raum(m, STALL, 'ziegel', leiste=None, gardine=False)
    if m.visible:
        for z in (-10.55, -11.2, -11.85):                    # gekalkte Balken
            m.box('putzglatt', (-2.6, STALL.decke - 0.16, z - 0.07), (2.6, STALL.decke, z + 0.07), '#d3d0c7', bevel=0.01, skip='y+x-x+')
    # Futterbarren an der Rückwand
    with an(m, STALL, 'h', 2.6):
        m.box('putzglatt', (-2.2, 0, 0), (2.6, 0.46, 0.5), '#c9c5ba', bevel=0.03, skip='z-')
        if m.full:
            m.box('lack', (-2.1, 0.461, 0.09), (2.5, 0.463, 0.41), '#6d675d', bevel=0.0)
            for x in (-1.2, 0.0, 1.2):
                m.tube('metall', [(x + 0.05 * np.cos(a), 0.34 + 0.05 * np.sin(a), 0.51) for a in np.linspace(0, 6.283, 13)], 0.008, '#4a3a30', 6, caps=False)
    # Zinkwanne
    with m.at((-0.9, B, -11.25), 35):
        if m.visible:
            n = 24
            t = np.linspace(0, 2 * np.pi, n + 1)
            ringe = [(0.42, 0.17, 0.02), (0.52, 0.23, 0.12), (0.62, 0.28, 0.34), (0.65, 0.3, 0.42)]
            P = np.array([[(a * np.cos(q), y + (0.07 * (np.cos(q) > 0) * np.cos(q) if y > 0.3 else 0), b * np.sin(q)) for q in t] for a, b, y in ringe])
            N = np.array([[(np.cos(q) * b, -0.12, np.sin(q) * a) for q in t] for a, b, y in ringe])
            N /= np.linalg.norm(N, axis=-1, keepdims=True)
            m.grid('metall', P, N, '#8f9a9f', t, [0, 0.1, 0.3, 0.4])
            innen = P[::-1] * np.array((0.985, 1, 0.985))
            m.grid('metall', innen, -N[::-1], '#7d888d', t, [0, 0.1, 0.3, 0.4])
            boden = Polygon([(0.415 * np.cos(q), 0.168 * np.sin(q)) for q in t[:-1]])
            with m.at((0, 0.025, 0), axes=((1, 0, 0), (0, 0, -1), (0, 1, 0))):
                m.plate('metall', boden, 0, 0, '#6d777b', sides=False)
            m.tube('metall', [tuple(p) for p in P[-1]], 0.012, '#a3adb1', 6, caps=False)
        else:
            m.box('metall', (-0.6, 0, -0.27), (0.6, 0.4, 0.27), '#8f9a9f')
    # Rübenschneider: Trommel auf Eisengestell
    with m.at((0.75, B, -11.1), -20):
        c = '#5c2f27'
        for sx in (-0.25, 0.25):
            for sz in (-0.22, 0.22):
                m.tube('metall', [(sx * 0.75, 0.55, sz * 0.7), (sx, 0, sz)], 0.018, c, 6)
            m.tube('metall', [(sx, 0.16, -0.22), (sx, 0.16, 0.22)], 0.012, c, 6)
        if m.visible:
            m.tube('metall', [(-0.22, 0.62, 0), (0.22, 0.62, 0)], 0.17, '#4e2a24', 18)
            for a in np.linspace(0, 6.283, 9)[:-1]:
                m.box('metall', (-0.2, 0.62 + 0.17 * np.sin(a) - 0.006, 0.17 * np.cos(a) - 0.006), (0.2, 0.62 + 0.17 * np.sin(a) + 0.012, 0.17 * np.cos(a) + 0.012), '#8a7469')
            for p, q in (((-0.26, 0.98, -0.24), (0.26, 0.98, -0.24)), ((0.26, 0.98, 0.24), (-0.26, 0.98, 0.24))):
                u, o = np.array((q[0] * 0.8, 0.74, q[2] * 0.7)), np.array((p[0] * 0.8, 0.74, p[2] * 0.7))
                m.quad('metall', o, u, q, p, c)
                m.quad('metall', p, q, u, o, srgb(c) * 0.7)
            m.tube('metall', [(0.22, 0.62, 0), (0.32, 0.62, 0), (0.32, 0.8, 0.1), (0.42, 0.8, 0.1)], 0.012, '#3a3633', 8)
        else:
            m.box('metall', (-0.25, 0.4, -0.24), (0.25, 0.98, 0.24), c)
    # Holztrog
    with an(m, STALL, 'r', 0.55, 0.12):
        m.box('holz', (-0.35, 0.05, 0), (0.55, 0.1, 0.42), '#4b3a2c')
        for z in (0, 0.38):
            m.box('holz', (-0.38, 0.05, z), (0.58, 0.4, z + 0.04), '#5a4636', bevel=0.01)
        for x in (-0.38, 0.54):
            m.box('holz', (x, 0.05, 0), (x + 0.04, 0.38, 0.42), '#544132', bevel=0.01)
    if m.full:                                               # Kartoffelkisten auf dem Barren
        g = np.random.default_rng(77)
        for x in (0.3, 1.1):
            with m.at((x, B + 0.47, -12.17)):
                for a, b in (((-0.25, 0, -0.16), (0.25, 0.02, 0.16)), ((-0.25, 0, -0.16), (-0.235, 0.16, 0.16)), ((0.235, 0, -0.16), (0.25, 0.16, 0.16)), ((-0.25, 0.02, 0.145), (0.25, 0.16, 0.16)), ((-0.25, 0.02, -0.16), (0.25, 0.16, -0.145))):
                    m.box('holz', a, b, '#3b352e')
                for _ in range(22):
                    m.ball('putzglatt', (g.uniform(-0.2, 0.2), g.uniform(0.06, 0.14), g.uniform(-0.11, 0.11)), g.uniform(0.025, 0.042), ['#a58a5f', '#94784f', '#b59a6d'][g.integers(3)], 7)


def tueren(m: Model):
    grau, d = '#8f9592', WAND
    # Futter in den Innenwänden: Wand, Raum, u, Breite, Höhe
    for r, w in ((STUBE, 'h'), (STUBE, 'r'), (KUECHE, 'v'), (KUECHE, 'h')):
        for u, b, h in r.tueren[w]:
            with m.facing(*r.wand(w)):
                zarge(m, u, b, h, r.boden, d, grau)
                if m.visible:                                # Schwelle
                    m.box('holz', (u - b / 2, r.boden - 0.05, -d - 0.01), (u + b / 2, r.boden + 0.006, 0.01), '#6b5140', bevel=0.004)
                else:
                    m.box('holz', (u - b / 2, r.boden - 0.05, -d - 0.01), (u + b / 2, r.boden, 0.01), '#6b5140', skip='y-')
    # offene Türblätter
    tuerblatt(m, (-2.14, -3.72), -82, 0.78, 1.93, B, grau)               # Stube, an die Fensterwand gelehnt
    tuerblatt(m, (0.71, -7.62), -75, 0.78, 1.93, B, '#83897f')           # Küche, neben dem Herd
    # Haustüren, nach innen geöffnet, dazu die Laibung bis zur Außenwand
    for z, b, h, farbe, bretter in ((-4.5, 0.86, 2.4, '#7f9455', False), (-10.65, 0.84, 2.3, '#4e5f3c', True)):
        r = FLUR if z > -8 else STALL
        with m.facing(*r.wand('l')):
            u = r.vorn - z
            q = rect(u - b / 2, r.boden, u + b / 2, r.boden + h if h < 2.35 else r.boden + 2.4)
            m.rim('putzglatt', q, -0.4, 0, '#d8d6cd', inward=True, skip_bottom=r.boden) if m.visible else None
            m.box('stein', (u - b / 2, r.boden - 0.08, -0.42), (u + b / 2, r.boden, 0), '#8f897e', skip='y-')
        tuerblatt(m, (-2.58, z - b / 2 + 0.02 if z > -8 else z + b / 2 - 0.02), 4 if z > -8 else -8, b, h - 0.03, B, farbe, bretter=bretter)


def bauen(m: Model):
    stube(m)
    schlafzimmer(m)
    flur(m)
    kueche(m)
    kammer(m)
    stall(m)
    tueren(m)
    if m.lod == 2:                                           # Decke für die Kamera
        m.quad('holz', (-2.6, H, -12.42), (2.6, H, -12.42), (2.6, H, -0.4), (-2.6, H, -0.4), '#ffffff')
