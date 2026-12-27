"""Räume im Öxler Hof, eingerichtet wie um 1910: Stube, Elternschlafzimmer, Flur, Küche, Kinderzimmer, Speis und Stall.

Möbel, Farben und Stallgewölbe nach 20 Innenfotos von Calistemon (CC BY-SA 4.0, nur angesehen). Die Einteilung ist
angenommen: Sie folgt den Fenstern der Fassade und dem, was auf den Bildern neben den Fenstern steht.
Haustür und Stalltür stehen offen. Achsen und Lage wie in oexler_hof.py: x nach Norden, z zum Hof.
"""
import numpy as np
from shapely.geometry import Polygon, box as rect

from bau import Model, srgb
from innen import (Raum, an, bank, bett, bild, fuss, herd, kachelofen, kissen, kommode, kruzifix, raum, rohr, schrank, sofa, stuhl, tasse, teller,
                   tisch, topf, tuerblatt, vitrine, zarge)
from bauten.oexler_hof import ORT as HOF

IDS = []
NUR_NAH = True
ORT = HOF
INNEN = [[-3.64, 14.36, -8.05, -0.4, 0.0, 2.95]]
B, H, WAND = 0.42, 2.9, 0.14
SB, SH = 0.12, 2.9                                  # Stall: Boden, Decke
HOLZ, DUNKEL, BLAUGRAU, TUER = '#7a4d2c', '#4a2f20', '#6f8291', '#9a7a55'


def band(y0, y1, c):
    return lambda m, L, H, frei: m.plate('putzglatt', rect(0, H - y0, L, H - y1).intersection(frei), 0.002, 0.002, c, sides=False)


def sockel(h, c):
    return lambda m, L, H, frei: m.plate('putzglatt', rect(0, B, L, B + h).intersection(frei), 0.002, 0.002, c, sides=False)


def wischer(farbe, saat, zahl=70):
    """Verwaschene Wolken in der Wandfarbe, nach unten kräftiger"""
    def male(m, L, H, frei):
        g = np.random.default_rng(saat)
        for _ in range(int(zahl * L)):
            x, y = g.uniform(0, L), B + 0.35 + abs(g.normal(0, 0.5))
            t = np.linspace(0, 6.283, 10)[:-1]
            r = g.uniform(0.008, 0.035) * g.uniform(0.6, 1.2, 9)
            q = Polygon(np.c_[x + 1.9 * r * np.cos(t), y + r * np.sin(t)]).buffer(0).intersection(frei)
            if not q.is_empty and q.geom_type == 'Polygon':
                m.plate('putzglatt', q, 0.0015, 0.0015, srgb(farbe) * g.uniform(0.94, 1.08), sides=False)
    return male


def alle(*teile):
    return lambda m, L, H, frei: [t(m, L, H, frei) for t in teile]


def blau(saat):
    return alle(wischer('#98bfdb', saat), sockel(0.3, '#2b2928'), band(0.17, 0.13, '#8c3b3c'))


F, FW = (0.76, 1.08), (0.7, 0.96)                   # Fenster zum Hof und Giebel, nach Westen
STUBE = Raum(9.54, 14.36, -0.4, -4.25, B, H, '#a3c6de', blau(1), wolken=0.2, saat=101,
             fenster={'v': [(1.495, 1.52, *F), (3.645, 1.52, *F)], 'r': [(0.9, 1.52, *F), (2.8, 1.52, *F)]}, tueren={'l': [(1.0, 0.82, 1.95)], 'h': [(4.06, 0.82, 1.95)]})
ELTERN = Raum(9.54, 14.36, -4.39, -8.05, B, H, '#a3c6de', blau(2), wolken=0.24, saat=102,
              fenster={'r': [(2.9, 1.52, *F), (1.05, 1.52, *F)], 'h': [(1.225, 1.52, *FW), (4.025, 1.52, *FW)]}, tueren={'v': [(0.76, 0.82, 1.95)]})
FLUR = Raum(7.7, 9.4, -0.4, -5.4, B, H, '#e9e8e3', None, wolken=0.05, saat=103,
            tueren={'v': [(0.865, 0.96, 2.2)], 'l': [(1.8, 0.82, 1.95), (4.5, 0.8, 1.95)], 'r': [(4.0, 0.82, 1.95)], 'h': [(0.85, 0.8, 1.95)]})
KUECHE = Raum(3.92, 7.56, -0.4, -4.25, B, H, '#eceae5', None, wolken=0.05, saat=104, fenster={'v': [(2.045, 1.52, *F)]}, tueren={'r': [(2.05, 0.82, 1.95)]})
KINDER = Raum(3.92, 7.56, -4.39, -8.05, B, H, '#9fcbe6', blau(5), wolken=0.26, saat=105, fenster={'h': [(2.645, 1.52, *FW)]}, tueren={'r': [(3.15, 0.8, 1.95)]})
SPEIS = Raum(7.7, 9.4, -5.54, -8.05, B, H, '#e4e2dc', None, wolken=0.09, saat=106, fenster={'h': [(0.965, 1.62, 0.56, 0.76)]}, tueren={'v': [(0.85, 0.8, 1.95)]})
STALL = Raum(-3.64, 3.6, -0.4, -8.05, SB, SH, '#dfdcd5', None, wolken=0.12, saat=107, decke_farbe='#dedbd4',
             fenster={'v': [(2.095, 1.47, 0.48, 0.68), (6.595, 1.47, 0.48, 0.68)], 'h': [(0.605, 1.52, 0.48, 0.61), (3.205, 1.52, 0.48, 0.61), (5.805, 1.52, 0.48, 0.61)]},
             tueren={'v': [(4.875, 0.92, 2.12)]})


def haengelampe(m: Model, x, z, unten=1.75):
    """Petroleumlampe mit weißem Schirm an drei Ketten"""
    if not m.visible:
        return
    y = unten
    m.lathe('gold', [(0, y), (0.03, y + 0.01), (0.09, y + 0.07), (0.07, y + 0.13), (0.03, y + 0.16)], (x, 0, z), '#8a6f3f', 16)
    m.lathe('glas', [(0.03, y + 0.16), (0.045, y + 0.22), (0.028, y + 0.32), (0.022, y + 0.46)], (x, 0, z), '#ffffff', 12)
    m.lathe('lack', [(0.19, y + 0.2), (0.17, y + 0.25), (0.08, y + 0.34), (0.05, y + 0.37)], (x, 0, z), '#ece9df', 24)
    m.lathe('lack', [(0.05, y + 0.365), (0.08, y + 0.335), (0.168, y + 0.245), (0.186, y + 0.2)], (x, 0, z), '#f6f1df', 24)
    if m.full:
        for a in (0.3, 2.4, 4.5):
            m.tube('metall', [(x + 0.2 * np.cos(a), y + 0.1, z + 0.2 * np.sin(a)), (x + 0.2 * np.cos(a), y + 0.4, z + 0.2 * np.sin(a)), (x, H - 0.25, z)], 0.005, '#6b5a3a', 5)
        m.tube('gold', [(x + 0.2 * np.cos(a), y + 0.1, z + 0.2 * np.sin(a)) for a in np.linspace(0, 6.283, 25)], 0.007, '#8a6f3f', 5, caps=False)
    m.tube('metall', [(x, H - 0.27, z), (x, H, z)], 0.012, '#5a4b33', 6)


def wanduhr(m: Model, u, y):
    m.box('holz', (u - 0.14, y - 0.32, 0), (u + 0.14, y + 0.3, 0.13), DUNKEL, bevel=0.012, skip='z-')
    if not m.full:
        return
    m.plate('holz', Polygon([(u - 0.19, y + 0.3), (u + 0.19, y + 0.3), (u + 0.1, y + 0.4), (u, y + 0.47), (u - 0.1, y + 0.4)]), 0.02, 0.12, DUNKEL)
    for s in (-1, 1):
        m.lathe('holz', [(0.016, y - 0.28), (0.022, y - 0.1), (0.013, y), (0.022, y + 0.1), (0.016, y + 0.27)], (u + s * 0.12, 0, 0.135), '#5d3c28', 8)
    kreis = lambda r: Polygon([(u + r * np.cos(a), y + 0.13 + r * np.sin(a)) for a in np.linspace(0, 6.283, 25)[:-1]])
    m.plate('lack', kreis(0.085), 0.131, 0.136, '#e8e2cf')
    m.plate('gold', kreis(0.095).difference(kreis(0.083)), 0.131, 0.142, '#a98a4a')
    for w, l in ((0.9, 0.045), (2.5, 0.065)):
        m.plate('lack', Polygon([(u - 0.004 * np.cos(w), y + 0.13 + 0.004 * np.sin(w)), (u + 0.004 * np.cos(w), y + 0.13 - 0.004 * np.sin(w)), (u + l * np.sin(w), y + 0.13 + l * np.cos(w))]).buffer(0.001), 0.142, 0.142, '#1d1a17', sides=False)
    m.tube('gold', [(u, y + 0.02, 0.135), (u, y - 0.18, 0.135)], 0.004, '#a98a4a', 5)
    m.lathe('gold', [(0, y - 0.2), (0.035, y - 0.21), (0.04, y - 0.225), (0, y - 0.24)], (u, 0, 0.14), '#b99a52', 14)


def spiegel(m: Model, u, y, b, h):
    m.box('holz', (u - b / 2, y - h / 2, 0), (u + b / 2, y + h / 2, 0.03), DUNKEL, bevel=0.01, skip='z-')
    if m.full:
        m.plate('metall', rect(u - b / 2 + 0.07, y - h / 2 + 0.07, u + b / 2 - 0.07, y + h / 2 - 0.07), 0.035, 0.035, '#a9b4ba', sides=False)
        for sx in (-1, 1):
            for sy in (-1, 1):
                m.box('holz', (u + sx * b / 2 - 0.05, y + sy * h / 2 - 0.05, 0), (u + sx * b / 2 + 0.05, y + sy * h / 2 + 0.05, 0.05), '#5a3a26', bevel=0.01)


def nachttopf(m: Model, x, z):
    if m.full:
        topf(m, x, B, z, 0.11, 0.12, '#e8e6df', griffe=False)


def nachtruhe(m: Model, x, z, y):
    """liegengelassenes Leinenhemd auf der Decke"""
    if m.full:
        kissen(m, x - 0.33, x + 0.33, y, z - 0.25, z + 0.25, 0.05, '#e3dcc8', 77, beule=1.6, seg=12)


def stube(m: Model):
    raum(m, STUBE, boden_farbe='#8a4538', leiste=None)
    # Ofenecke mit Vitrine und rotem Kanapee
    with an(m, STUBE, 'h', 0.42, 0.08):
        kachelofen(m, 0.56, 0.5, 1.5, '#5a2a24', 3)
        if m.visible:
            rohr(m, [(0, 1.5, 0.22), (0, 2.2, 0.22), (0, 2.26, 0.1), (0, 2.26, -0.1)])
    with an(m, STUBE, 'l', 2.55, 0.03):
        kommode(m, 1.1, 0.85, 0.52, '#6b4029')
        vitrine(m, 0.86, 0.88, 0.95, 0.32, '#754628')
    with an(m, STUBE, 'h', 2.05, 0.06):
        sofa(m, 1.95, '#a01f2b', '#c9a24e', holz='#a86a35', saat=9)
    # Eckbank unter den Fenstern, Tisch mit Nähmaschine und Kaffeemühle
    with an(m, STUBE, 'r', 1.45, 0.02):
        bank(m, 2.35, '#7d532f')
    with an(m, STUBE, 'v', 0.42, 0.02):
        bank(m, 2.2, '#7d532f')
    with m.at((13.1, B, -1.75), 90):
        tisch(m, 1.25, 0.8, 0.76, '#5a3a26', '#8a6a4c')
    if m.full:
        naehmaschine(m, 13.05, B + 0.76, -1.95)
        with m.at((13.2, B + 0.76, -1.3)):
            m.box('holz', (-0.07, 0, -0.07), (0.07, 0.13, 0.07), '#7a4a2c', bevel=0.006)
            m.lathe('metall', [(0.02, 0.13), (0.055, 0.17), (0.06, 0.2), (0.0, 0.2)], (0, 0, 0), '#6d665c', 12)
            m.tube('metall', [(0, 0.2, 0), (0, 0.24, 0), (0.11, 0.25, 0), (0.11, 0.28, 0)], 0.006, '#3a3633', 6)
    for x, z, w in ((12.35, -1.65, 90), (13.0, -2.75, 180)):
        with m.at((x, B, z), w):
            stuhl(m, '#6a4229')
    haengelampe(m, 13.05, -1.8)
    with an(m, STUBE, 'v', 2.57, boden=False):
        wanduhr(m, 0, 2.0)
    with an(m, STUBE, 'r', 1.85, boden=False):
        spiegel(m, 0, 1.95, 0.5, 0.68)
    with an(m, STUBE, 'r', 3.55, boden=False):
        kruzifix(m, 0, 2.15, 0.5)


def naehmaschine(m: Model, x, y, z):
    with m.at((x, y, z), 90):
        m.box('holz', (-0.2, 0, -0.1), (0.2, 0.05, 0.1), '#6a4027', bevel=0.006)
        c = '#1d1b1a'
        m.tube('metall', [(0.12, 0.05, 0), (0.12, 0.2, 0), (0.08, 0.25, 0), (-0.1, 0.25, 0), (-0.13, 0.22, 0)], 0.026, c, 10)
        m.box('metall', (-0.155, 0.12, -0.022), (-0.105, 0.27, 0.022), c, bevel=0.006)
        m.tube('metall', [(-0.13, 0.12, 0), (-0.13, 0.06, 0)], 0.005, '#c2bfb6', 6)
        m.tube('metall', [(0.16, 0.21 + 0.06 * np.cos(a), 0.06 * np.sin(a)) for a in np.linspace(0, 6.283, 17)], 0.009, '#8f8c84', 6, caps=False)


def eltern(m: Model):
    raum(m, ELTERN, boden_farbe='#8a4538', leiste=None)
    # Ehebett, Kopfende an der Wand zum Flur
    with m.at((9.58, B, -5.45), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
        bett(m, 1.8, 2.0, '#75492a', '#c3d0de', doppel=True, saat=121, kissen_farbe='#cdd8e4')
        nachtruhe(m, 0.5, 1.15, 0.68)
    with an(m, ELTERN, 'l', 1.96, boden=False):
        kruzifix(m, 0, 2.15, 0.5)
        bild(m, -0.5, 2.05, 0.3, 0.4, 'oval', saat=12)
        bild(m, 0.5, 2.05, 0.3, 0.4, 'oval', saat=13)
    with an(m, ELTERN, 'h', 2.62, 0.03):
        schrank(m, 1.25, 1.95, 0.55, '#5c3a26')
    with an(m, ELTERN, 'r', 1.95, 0.04):
        kommode(m, 0.75, 0.8, 0.45, '#6b4029')
        if m.full:
            topf(m, 0, 0.83, 0.22, 0.16, 0.09, '#e9e7e1', griffe=False)
    nachttopf(m, 11.75, -5.2)


def flur(m: Model):
    raum(m, FLUR, boden_farbe='#a08a72')
    with an(m, FLUR, 'r', 1.4, 0.03):                          # Truhe
        m.box('holz', (-0.55, 0.05, 0), (0.55, 0.5, 0.42), '#54708a', bevel=0.01)
        m.box('holz', (-0.58, 0.5, -0.01), (0.58, 0.55, 0.45), '#617d96', bevel=0.012)
        if m.full:
            for s in (-0.27, 0.27):
                m.plate('holz', rect(s - 0.2, 0.12, s + 0.2, 0.43), 0.421, 0.421, '#8a4a3a', sides=False)
                m.plate('holz', rect(s - 0.17, 0.15, s + 0.17, 0.4), 0.427, 0.427, '#c9b489', sides=False)
    with an(m, FLUR, 'l', 3.1, boden=False):                   # Hakenleiste mit Joppe und Hut
        m.box('holz', (-0.5, 2.05, 0), (0.5, 2.15, 0.025), '#5b4231', bevel=0.004)
        if m.full:
            for x in (-0.38, -0.13, 0.13, 0.38):
                m.tube('metall', [(x, 2.1, 0.02), (x, 2.08, 0.07), (x, 2.12, 0.09)], 0.007, '#2d2a27', 6)
            from innen import stoff
            stoff(m, -0.35, 0.02, 1.25, 2.08, 0.09, '#4b4a3c', 7, falten=3, tief=0.03)
            m.lathe('stoff', [(0.16, 2.12), (0.15, 2.125), (0.09, 2.13), (0.085, 2.22), (0.0, 2.24)], (0.3, 0, 0.13), '#3b3a34', 16)


def kueche(m: Model):
    raum(m, KUECHE, boden_farbe='#c7ab8a', leiste='#8f6a4c')
    # gemauerter Herd mit Kiste daneben
    with an(m, KUECHE, 'h', 2.35, 0.0):
        herd(m, 1.35, 0.8, 0.82, ziegel='#a4482f')
        if m.visible:
            rohr(m, [(-0.5, 0.82, 0.25), (-0.5, 2.15, 0.25), (-0.5, 2.22, 0.12), (-0.5, 2.22, -0.1)], 0.07)
        if m.full:
            topf(m, -0.1, 0.82, 0.5, 0.13, 0.12, '#25231f')
            topf(m, 0.25, 0.82, 0.3, 0.12, 0.13, '#8f2c26')
            topf(m, 0.42, 0.82, 0.58, 0.11, 0.1, '#2c4b93')
    with an(m, KUECHE, 'h', 3.32, 0.02):
        m.box('holz', (-0.26, 0, 0), (0.26, 0.42, 0.5), '#72906a', bevel=0.01)
        m.box('holz', (-0.28, 0.42, -0.01), (0.28, 0.46, 0.53), '#7f9c76', bevel=0.01)
    with an(m, KUECHE, 'h', 2.6, boden=False):                 # Löffelblech
        if m.full:
            m.plate('lack', Polygon([(-0.18, 1.6), (0.18, 1.6), (0.2, 2.05), (0.1, 2.12), (0, 2.18), (-0.1, 2.12), (-0.2, 2.05)]), 0.0, 0.012, '#dfe0dd')
            for x in (-0.11, 0, 0.11):
                m.tube('metall', [(x, 2.02, 0.03), (x, 1.72, 0.03)], 0.006, '#a9a7a0', 6)
                m.ball('metall', (x, 1.68, 0.035), 0.036, '#a9a7a0', 8)
    # Eckbank, Tisch, grüne Bank und Hocker
    with an(m, KUECHE, 'v', 1.2, 0.02):
        bank(m, 2.35, BLAUGRAU)
    with m.at((5.25, B, -1.3)):
        tisch(m, 1.35, 0.72, 0.76, '#5d7078', '#b09372')
        if m.full:
            m.lathe('holz', [(0, 0.76), (0.12, 0.765), (0.13, 0.8), (0.11, 0.8), (0.0, 0.775)], (-0.1, 0, 0), '#6b4a32', 16)
            tasse(m, 0.3, 0.76, 0.1, 0.045, 0.08, '#e6e3da')
            teller(m, 0.35, 0.76, -0.16, 0.11)
    with m.at((5.2, B, -2.0)):
        m.box('holz', (-0.6, 0.41, -0.14), (0.6, 0.45, 0.14), '#8ba07c', bevel=0.006)
        if m.visible:
            for x in (-0.48, 0.48):
                for z in (-1, 1):
                    m.tube('holz', [(x, 0.42, z * 0.06), (x * 1.08, 0, z * 0.17)], 0.018, '#7f9471', 7)
    # Anrichte und Tellerbord
    with an(m, KUECHE, 'l', 2.9, 0.03):
        tisch_anrichte(m)
    with an(m, KUECHE, 'l', 2.9, 0.0, boden=False):
        if m.visible:
            c = '#5f7078'
            for x in (-0.62, 0.59):
                m.box('holz', (x, 1.72, 0), (x + 0.03, 2.4, 0.12), c, bevel=0.004)
            for y in (1.76, 2.06, 2.36):
                m.box('holz', (-0.6, y, 0), (0.6, y + 0.025, 0.12), c, bevel=0.004)
                m.box('holz', (-0.6, y + 0.12, 0.1), (0.6, y + 0.14, 0.115), c)
        if m.full:
            for y in (1.785, 2.085):
                for i in range(4):
                    with m.at((-0.44 + i * 0.29, y + 0.115, 0.055), axes=((1, 0, 0), (0, 0.18, 0.98), (0, -0.98, 0.18))):
                        teller(m, 0, 0, 0, 0.115, '#e4e6e6')
    haengelampe_klein(m, 5.3, -1.6)


def tisch_anrichte(m: Model):
    m.box('holz', (-0.5, 0.62, 0), (0.5, 0.8, 0.5), BLAUGRAU, bevel=0.006, skip='z-')
    m.box('holz', (-0.53, 0.8, 0), (0.53, 0.835, 0.53), '#a58a6c', bevel=0.006)
    m.box('holz', (-0.48, 0.16, 0.03), (0.48, 0.19, 0.47), BLAUGRAU, bevel=0.004)
    for x in (-0.47, 0.42):
        for z in (0.02, 0.43):
            m.box('holz', (x, 0, z), (x + 0.05, 0.62, z + 0.05), BLAUGRAU)
    if m.full:
        m.ball('metall', (0, 0.71, 0.51), 0.016, '#3a3633', 8)
        topf(m, -0.25, 0.835, 0.25, 0.1, 0.05, '#2b2926')
        m.lathe('lack', [(0, 0.835), (0.08, 0.835), (0.075, 0.95), (0.045, 1.0), (0.05, 1.02), (0, 1.03)], (0.05, 0, 0.25), '#7d3a2c', 14)
        m.box('holz', (0.25, 0.835, 0.18), (0.39, 0.96, 0.32), '#6b4329', bevel=0.006)
        m.tube('metall', [(0.32, 0.96, 0.25), (0.32, 1.05, 0.25), (0.42, 1.06, 0.25)], 0.007, '#3a3633', 6)


def haengelampe_klein(m: Model, x, z):
    if m.visible:
        m.tube('metall', [(x, H, z), (x, H - 0.45, z)], 0.005, '#2a2622', 5)
        m.lathe('lack', [(0.02, H - 0.45), (0.05, H - 0.48), (0.17, H - 0.56), (0.175, H - 0.57)], (x, 0, z), '#54665a', 20)
        m.lathe('lack', [(0.172, H - 0.57), (0.05, H - 0.49), (0.0, H - 0.47)], (x, 0, z), '#eae7dc', 20)


def kinder(m: Model):
    raum(m, KINDER, boden_farbe='#8f3f33', leiste=None)
    # zwei Betten, dazwischen der Schrank mit dem Reisekorb
    with m.at((3.97, B, -7.1), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
        bett(m, 0.88, 1.75, '#7a4e2d', '#eee6e4', saat=131, kissen_farbe='#e2a9ae')
    with m.at((3.97, B, -4.44), axes=((0, 0, -1), (0, 1, 0), (1, 0, 0))):
        bett(m, 0.88, 1.75, '#75492a', '#e0a8ae', saat=132, kissen_farbe='#c9cfc9')
    with an(m, KINDER, 'l', 1.85, 0.03):
        schrank(m, 1.0, 1.85, 0.5, '#875632')
        if m.visible:
            korb(m, 0, 1.92, 0.25, 0.78, 0.36, 0.42)
    for u, s in ((0.55, 21), (3.2, 22)):
        with an(m, KINDER, 'l', u, boden=False):
            bild(m, 0, 2.0, 0.36, 0.48, 'oval', saat=s)
    gitterbett(m, 6.85, -7.65)
    kinderwagen(m, 5.45, -6.0, 60)
    nachttopf(m, 5.95, -7.6)
    if m.full:                                               # Flickenteppich
        g = np.random.default_rng(9)
        for i in range(26):
            m.box('stoff', (6.05 + i * 0.032, B, -6.95), (6.08 + i * 0.032, B + 0.012, -6.05 + g.uniform(-0.02, 0.02)), srgb(['#a99a84', '#8a5a4c', '#c9bda6', '#6d7580'][g.integers(4)]) * g.uniform(0.85, 1.1), skip='y-')


def korb(m: Model, x, y, z, b, h, t, farbe='#a8803f'):
    """Weidenkorb mit Deckel"""
    m.box('holz', (x - b / 2, y, z - t / 2), (x + b / 2, y + h, z + t / 2), srgb(farbe) * 0.7, bevel=0.02)
    if m.full:
        g = np.random.default_rng(4)
        for p, q in (((x - b / 2, z + t / 2), (x + b / 2, z + t / 2)), ((x + b / 2, z + t / 2), (x + b / 2, z - t / 2)), ((x - b / 2, z - t / 2), (x - b / 2, z + t / 2))):
            with m.facing(p, q) as L:
                for j in range(int(h / 0.035)):
                    for i in range(int(L / 0.075)):
                        if (i + j) % 2:
                            m.box('holz', (i * 0.075, y + j * 0.035 + 0.003, 0), (i * 0.075 + 0.07, y + j * 0.035 + 0.032, 0.008), srgb(farbe) * g.uniform(0.8, 1.2), skip='z-')
        m.tube('holz', [(x - b / 2, y + h * 0.7, z + t / 2 + 0.012), (x + b / 2, y + h * 0.7, z + t / 2 + 0.012)], 0.012, '#8a6632', 6)


def gitterbett(m: Model, x, z):
    """Kinderbett aus rotem Eisen mit Drahtgitter, Mitte x, z, lang in x"""
    rot, l, b = '#7f2627', 0.62, 0.3
    if not m.visible:
        m.box('metall', (x - l, B, z - b), (x + l, B + 0.85, z + b), rot)
        return
    with m.at((x, B, z)):
        kissen(m, -l + 0.03, l - 0.03, 0.36, -b + 0.02, b - 0.02, 0.13, '#e9e4dc', 141)
        kissen(m, -0.25, l - 0.08, 0.47, -b + 0.05, b - 0.05, 0.12, '#dcc9c9', 142, beule=0.8)
        kissen(m, -l + 0.05, -0.28, 0.47, -b + 0.05, b - 0.05, 0.13, '#e4d3d2', 143, beule=0.6)
        for sx in (-1, 1):
            for sz in (-1, 1):
                m.tube('metall', [(sx * l, 0, sz * b), (sx * l, 0.98, sz * b)], 0.011, rot, 6)
                m.ball('metall', (sx * l, 1.0, sz * b), 0.02, rot, 6)
            t = np.linspace(0, np.pi, 9)
            m.tube('metall', [(sx * l, 0.86 + 0.24 * np.sin(a), b * np.cos(a)) for a in t], 0.009, rot, 6, caps=False)
            if m.full:
                for s in (-1, 1):
                    q = np.linspace(0, 5.2, 14)
                    m.tube('metall', [(sx * l, 0.9 + (0.1 - 0.014 * a) * np.sin(a), s * 0.13 + (0.1 - 0.014 * a) * np.cos(a) * s) for a in q], 0.006, rot, 5, caps=False)
        for sz in (-1, 1):
            for y in (0.34, 0.82):
                m.tube('metall', [(-l, y, sz * b), (l, y, sz * b)], 0.01, rot, 6)
            m.tube('metall', [(0, 0.34, sz * b), (0, 0.82, sz * b)], 0.007, rot, 5)
            if m.full:                                       # Rautengitter
                for k in np.arange(-l - 0.48, l, 0.062):
                    for s in (1, -1):
                        a, e = max(k, -l), min(k + 0.48, l)
                        if e > a:
                            p = [(a, 0.34 + (a - k), sz * b), (e, 0.34 + (e - k), sz * b)]
                            m.tube('metall', [(s * u, v, w) for u, v, w in p], 0.0022, rot, 3, caps=False)


def kinderwagen(m: Model, x, z, yaw):
    """hochrädriger Wagen mit Verdeck, fährt nach +z"""
    if not m.visible:
        with m.at((x, B, z), yaw):
            m.box('stoff', (-0.24, 0, -0.45), (0.24, 1.0, 0.45), '#c4b083')
        return
    creme, grau, eisen = '#c9b68a', '#5b6a63', '#2b2a29'
    with m.at((x, B, z), yaw):
        for sz, r in ((-0.27, 0.27), (0.27, 0.22)):
            for sx in (-0.24, 0.24):
                m.tube('metall', [(sx, r + r * np.cos(a), sz + r * np.sin(a)) for a in np.linspace(0, 6.283, 21)], 0.009, eisen, 5, caps=False)
                if m.full:
                    for a in np.linspace(0, np.pi, 6)[:-1]:
                        m.tube('metall', [(sx, r + r * np.cos(a), sz + r * np.sin(a)), (sx, r - r * np.cos(a), sz - r * np.sin(a))], 0.003, eisen, 3, caps=False)
            m.tube('metall', [(-0.25, r, sz), (0.25, r, sz)], 0.009, eisen, 6)
        # Wanne: vorn und hinten hochgezogen
        t = np.linspace(-1, 1, 13)
        for s in (-1, 1):
            for a, e in zip(t, t[1:]):
                unten, oben = lambda u: 0.42 + 0.14 * abs(u) ** 2.5, lambda u: 0.72 + 0.05 * abs(u) ** 2
                p = [(s * 0.2, unten(a), a * 0.42), (s * 0.2, unten(e), e * 0.42), (s * 0.22, oben(e), e * 0.46), (s * 0.22, oben(a), a * 0.46)]
                m.quad('stoff', *(p if s < 0 else p[::-1]), creme)
                m.quad('stoff', *(p[::-1] if s < 0 else p), grau)
        for a, e in zip(t, t[1:]):
            u = lambda q: 0.42 + 0.14 * abs(q) ** 2.5
            m.quad('stoff', (-0.2, u(a), a * 0.42), (0.2, u(a), a * 0.42), (0.2, u(e), e * 0.42), (-0.2, u(e), e * 0.42), grau)
            m.quad('stoff', (-0.2, u(e), e * 0.42), (0.2, u(e), e * 0.42), (0.2, u(a), a * 0.42), (-0.2, u(a), a * 0.42), creme)
        for s in (-1, 1):
            q = ((-0.2, 0.56, s * 0.42), (0.2, 0.56, s * 0.42), (0.22, 0.77, s * 0.46), (-0.22, 0.77, s * 0.46))
            m.quad('stoff', *q, creme)
            m.quad('stoff', *q[::-1], grau)
        kissen(m, -0.18, 0.18, 0.55, -0.35, 0.36, 0.12, '#cdbfae', 151, beule=0.7)
        # Verdeck hinten: Viertelbogen aus Rippen
        w = np.linspace(0.05, 1.75, 8)
        rippe = lambda a, k: [(x_, 0.74 + 0.4 * np.sin(a) * hh, -0.2 - 0.3 * np.cos(a) * hh) for x_, hh in ((-0.22, 0.0), (-0.22, 0.75), (-0.15, 0.97), (0.0, 1.03), (0.15, 0.97), (0.22, 0.75), (0.22, 0.0))]
        for a, e in zip(w, w[1:]):
            p, q = rippe(a, 0), rippe(e, 0)
            for i in range(6):
                f = (p[i], p[i + 1], q[i + 1], q[i])
                m.quad('stoff', *f, creme)
                m.quad('stoff', *f[::-1], grau)
        m.tube('metall', [(-0.18, 0.72, -0.46), (-0.18, 0.95, -0.72), (0.18, 0.95, -0.72), (0.18, 0.72, -0.46)], 0.011, eisen, 6)


def speis(m: Model):
    raum(m, SPEIS, boden_farbe='#8a745c', leiste=None)
    # Regal links, Buttertisch rechts, Zentrifuge unter dem Fenster
    with an(m, SPEIS, 'l', 1.55, 0.02):
        for y in (0.15, 0.55, 0.95):
            m.box('holz', (-0.5, y, 0), (0.5, y + 0.03, 0.34), '#7a5b3f', bevel=0.004)
        for x in (-0.5, 0.47):
            m.box('holz', (x, 0, 0), (x + 0.03, 1.2, 0.34), '#6d5038')
        if m.full:
            g = np.random.default_rng(15)
            for y in (0.18, 0.58, 0.98):
                for x in np.arange(-0.36, 0.4, 0.25):
                    r = g.uniform(0.07, 0.11)
                    topf(m, x, y, 0.17, r, g.uniform(0.1, 0.2), ['#7d5a3c', '#8f9296', '#5e6670', '#b9b3a5'][g.integers(4)], griffe=g.random() > 0.5)
    with an(m, SPEIS, 'l', 1.55, boden=False):
        if m.full:                                           # Kupferkessel an der Wand
            with m.at((-0.1, 2.05, 0.02), axes=((1, 0, 0), (0, 0, 1), (0, -1, 0))):
                m.lathe('metall', [(0.21, 0.0), (0.2, 0.03), (0.12, 0.12), (0, 0.14)], (0, 0, 0), '#8f3f30', 20)
    with an(m, SPEIS, 'h', 0.95, 0.12):
        m.box('holz', (-0.2, 0.42, 0), (0.2, 0.46, 0.36), '#6b3a2a', bevel=0.006)
        for x in (-0.18, 0.14):
            for z in (0.02, 0.3):
                m.box('holz', (x, 0, z), (x + 0.04, 0.42, z + 0.04), '#6b3a2a')
        if m.full:
            m.lathe('metall', [(0.1, 0.46), (0.04, 0.5), (0.04, 0.66), (0.09, 0.68), (0.09, 0.78), (0.05, 0.8), (0.17, 0.9), (0.18, 0.98), (0.17, 0.98), (0.04, 0.88)], (0, 0, 0.18), '#4c5257', 18)
            m.tube('metall', [(0.09, 0.73, 0.2), (0.24, 0.7, 0.26)], 0.013, '#5f666b', 7)
            m.tube('metall', [(0.0, 0.56, 0.22), (0.0, 0.56, 0.32), (0.13, 0.62, 0.33), (0.13, 0.62, 0.4)], 0.009, '#3a3633', 6)
    # Bottiche
    for x, z, r, h in ((9.05, -7.6, 0.24, 0.42), (9.1, -7.05, 0.17, 0.3)):
        if m.visible:
            m.lathe('holz', [(r * 0.92, B), (r, B + h), (r - 0.025, B + h), (r * 0.88, B + 0.06), (0, B + 0.05)], (x, 0, z), '#6b5039', 18)
            for y in (0.18, 0.75):
                m.lathe('metall', [(r * (0.92 + 0.08 * y) + 0.003, B + h * y), (r * (0.92 + 0.08 * y) + 0.006, B + h * y + 0.03)], (x, 0, z), '#3b3834', 18)
        else:
            m.box('holz', (x - r, B, z - r), (x + r, B + h, z + r), '#6b5039')
    with an(m, SPEIS, 'r', 1.6, 0.03):
        kommode(m, 0.8, 0.78, 0.42, '#75553a', 2)
        if m.full:
            korb(m, 0.05, 0.82, 0.21, 0.5, 0.24, 0.3)


def pflaster(m: Model, r: Raum):
    """Stallboden aus grauen Klinkern mit Jaucherinne"""
    if not m.full:
        m.quad('stein', (r.x0, r.boden, r.vorn), (r.x1, r.boden, r.vorn), (r.x1, r.boden, r.hinten), (r.x0, r.boden, r.hinten), '#8f897f')
        return
    g = np.random.default_rng(160)
    m.quad('putzglatt', (r.x0, r.boden - 0.014, r.vorn), (r.x1, r.boden - 0.014, r.vorn), (r.x1, r.boden - 0.014, r.hinten), (r.x0, r.boden - 0.014, r.hinten), '#4d4841')
    b, l = 0.2, 0.36
    for j in range(int((r.vorn - r.hinten) / b) + 1):
        for i in range(-1, int((r.x1 - r.x0) / l) + 1):
            x, z = r.x0 + (i + 0.5 * (j % 2)) * l, r.vorn - j * b
            a, e, v, h = max(x + 0.008, r.x0), min(x + l - 0.008, r.x1), z - 0.007, max(z - b + 0.007, r.hinten)
            if e - a > 0.04 and v - h > 0.03 and not (-4.6 < (v + h) / 2 < -4.35):
                y = r.boden + g.uniform(-0.007, 0.004)
                m.quad('putzglatt', (a, y, v), (e, y, v), (e, y, h), (a, y, h), srgb(['#a29b8f', '#938c81', '#aea69a', '#8a8178', '#a3937f'][g.integers(5)]) * g.uniform(0.86, 1.1))


def stall(m: Model):
    r = STALL
    raum(m, r, 'keiner', leiste=None, gardine=False, decke=False)
    pflaster(m, r)
    # Preußische Kappen: flache Tonnen zwischen Eisenträgern, die auf einem Unterzug liegen
    n, stich = 6, 0.17
    w = (r.x1 - r.x0) / n
    if m.visible:
        for i in range(n):
            a = r.x0 + i * w
            k = 8 if m.full else 4
            t = np.linspace(0, 1, k + 1)
            for u, v in zip(t, t[1:]):
                y = lambda q: SH - stich + stich * 4 * q * (1 - q)
                hell = lambda q: 0.8 + 0.2 * np.sin(np.pi * q)
                for z0, z1 in zip(np.linspace(r.vorn, r.hinten, 9), np.linspace(r.vorn, r.hinten, 9)[1:]):
                    P = np.array([(a + u * w, y(u), z1), (a + v * w, y(v), z1), (a + v * w, y(v), z0), (a + u * w, y(u), z0)])[[0, 1, 2, 0, 2, 3]]
                    c = np.array([hell(q) for q in (u, v, v, u, v, u)])
                    m.tris('putzglatt', P, (0, 0, 1), P[:, [0, 2]], srgb('#dedbd4') * c[:, None])
            if i:
                m.box('putzglatt', (a - 0.05, SH - stich - 0.05, r.hinten), (a + 0.05, SH - stich + 0.02, r.vorn), '#c9c5bb', skip='y+z-z+')
        m.box('putzglatt', (r.x0, SH - stich - 0.24, -4.36), (r.x1, SH - stich - 0.04, -4.2), '#cfccc3', bevel=0.01, skip='x-x+')
        m.lathe('metall', [(0.11, SB), (0.11, SB + 0.05), (0.07, SB + 0.12), (0.055, SB + 0.2), (0.05, 2.2), (0.07, 2.25), (0.06, 2.3), (0.11, 2.42), (0.12, SH - stich - 0.24)], (0, 0, -4.28), '#a99d8c', 16)
    else:
        m.box('metall', (-0.08, SB, -4.36), (0.08, SH - 0.4, -4.2), '#a99d8c')
    # gemauerter Trog an der Westwand
    with an(m, r, 'h', 4.6):
        m.box('putzglatt', (-2.2, 0, 0), (0.4, 0.5, 0.6), '#c5c1b7', bevel=0.025, skip='z-')
        m.box('putzglatt', (0.4, 0, 0), (2.0, 0.36, 0.55), '#cbc7bd', bevel=0.025, skip='z-')
        if m.full:
            m.box('lack', (-2.05, 0.501, 0.12), (0.25, 0.503, 0.48), '#6f6a61')
            g = np.random.default_rng(161)
            for _ in range(130):                             # Heu im Trog
                x, z, a = g.uniform(-1.9, 0.1), g.uniform(0.17, 0.43), g.uniform(0, 3.14)
                d = g.uniform(0.06, 0.14)
                m.tube('holz', [(x - d * np.cos(a), 0.51 + g.uniform(0, 0.03), z - d * 0.4 * np.sin(a)), (x + d * np.cos(a), 0.51 + g.uniform(0, 0.05), z + d * 0.4 * np.sin(a))], 0.0028, srgb('#b59f5a') * g.uniform(0.7, 1.15), 3, caps=False)
    # Bretterverschläge für das Vieh
    g = np.random.default_rng(162)
    for (x0, zz0), (x1, zz1) in (((1.25, -0.42), (1.25, -3.1)), ((-2.55, -5.0), (-2.55, -8.0))):
        with m.facing((x0, zz0), (x1, zz1)) as L:
            with m.at((0, SB, 0)):
                if not m.visible:
                    m.box('holz', (0, 0, -0.05), (L, 1.12, 0.05), '#5d4a39')
                    continue
                for y, h in ((0.06, 0.3), (0.4, 0.28), (0.74, 0.3)):
                    m.box('holz', (0, y, -0.02), (L, y + h, 0.025), srgb('#5f4c3a') * g.uniform(0.85, 1.15), bevel=0.008)
                for u in (0.05, L / 2, L - 0.06):
                    m.box('holz', (u - 0.06, 0, -0.1), (u + 0.06, 1.2, -0.02), '#4a3a2d', bevel=0.012)
    # Bänke für die Besucher
    for i in range(3):
        with m.at((2.45, SB, -4.9 - i * 0.62)):
            m.box('holz', (-0.85, 0.42, -0.13), (0.85, 0.455, 0.13), '#a47c4c', bevel=0.006)
            for x in (-0.65, 0.65):
                m.box('holz', (x - 0.02, 0, -0.11), (x + 0.02, 0.42, 0.11), '#8a6640')
    # Zinkwannen und Wasserpumpe an der Wand zum Stadel
    for x, z, a, b, h, w_ in ((-3.05, -2.3, 0.42, 0.26, 0.3, 80), (-3.1, -3.4, 0.27, 0.27, 0.24, 0)):
        with m.at((x, SB, z), w_):
            wanne(m, a, b, h)
    if m.visible:
        with m.at((-3.35, SB, -1.45), 90):
            m.lathe('metall', [(0.1, 0), (0.1, 0.03), (0.045, 0.06), (0.045, 0.75), (0.07, 0.78), (0.07, 1.05), (0.05, 1.1), (0.0, 1.13)], (0, 0, 0), '#3c4a42', 14)
            m.tube('metall', [(0, 0.88, 0.05), (0, 0.9, 0.2), (0, 0.84, 0.24)], 0.025, '#3c4a42', 8)
            m.tube('metall', [(0, 1.1, 0), (0, 1.22, 0.02), (0, 1.25, -0.12), (0.0, 0.8, -0.2)], 0.014, '#2d3732', 7)
    # Infotafeln über dem Trog, ohne lesbaren Text
    if m.full:
        for u in (2.0, 4.5, 6.75):
            with an(m, r, 'h', u, boden=False):
                m.box('lack', (-0.24, 1.0, 0), (0.24, 1.95, 0.02), '#9d9ea1', skip='z-')
                m.plate('lack', rect(0.15, 1.85, 0.21, 1.91), 0.026, 0.026, '#2f7fb8', sides=False)
                for y in np.arange(1.12, 1.78, 0.032):
                    m.plate('lack', rect(-0.02, y, g.uniform(0.1, 0.2), y + 0.008), 0.026, 0.026, '#66676a', sides=False)
                for y in (1.2, 1.5):
                    m.plate('lack', rect(-0.2, y, -0.07, y + 0.17), 0.026, 0.026, '#55565a', sides=False)


def wanne(m: Model, a, b, h):
    if not m.visible:
        m.box('metall', (-a, 0, -b), (a, h, b), '#8f9a9f')
        return
    t = np.linspace(0, 2 * np.pi, 25)
    r = [(0.72, 0.01), (0.86, 0.35), (1.0, 1.0)]
    P = np.array([[(a * f * np.cos(q), h * y, b * f * np.sin(q)) for q in t] for f, y in r])
    N = np.array([[(np.cos(q) * b, -0.1, np.sin(q) * a) for q in t] for _ in r])
    N /= np.linalg.norm(N, axis=-1, keepdims=True)
    m.grid('metall', P, N, '#8f9a9f', t, [0, 0.1, 0.3])
    m.grid('metall', P[::-1] * np.array((0.98, 1, 0.98)), -N[::-1], '#7d888d', t, [0, 0.1, 0.3])
    with m.at((0, 0.015, 0), axes=((1, 0, 0), (0, 0, -1), (0, 1, 0))):
        m.plate('metall', Polygon([(a * 0.72 * np.cos(q), b * 0.72 * np.sin(q)) for q in t[:-1]]), 0, 0, '#6d777b', sides=False)
    m.tube('metall', [tuple(p) for p in P[-1]], 0.009, '#a3adb1', 6, caps=False)


def tueren(m: Model):
    for r, w in ((STUBE, 'l'), (STUBE, 'h'), (KUECHE, 'r'), (KINDER, 'r'), (SPEIS, 'v')):
        for u, b, h in r.tueren[w]:
            with m.facing(*r.wand(w)):
                zarge(m, u, b, h, r.boden, WAND, TUER)
                m.box('holz', (u - b / 2, r.boden - 0.05, -WAND - 0.01), (u + b / 2, r.boden + (0.006 if m.visible else 0), 0.01), '#6b4a34', skip='y-')
    tuerblatt(m, (9.58, -1.84), -8, 0.8, 1.93, B, TUER)                 # Stube
    tuerblatt(m, (14.02, -4.42), 82, 0.8, 1.93, B, TUER)               # Eltern, an die Giebelwand gelehnt
    tuerblatt(m, (7.5, -2.63), 172, 0.8, 1.93, B, '#aab0ac')            # Küche
    tuerblatt(m, (7.5, -5.32), 172, 0.78, 1.93, B, TUER)                # Kinder
    # Haustür und Stalltür nach innen offen, mit Laibung und Schwelle
    for r, farbe, bretter, angel, winkel in ((FLUR, '#4a3a30', False, 8.07, 94), (STALL, '#2f5a41', True, -0.83, 80)):
        u, b, h = r.tueren['v'][0]
        with m.facing(*r.wand('v')):
            if m.visible:
                m.rim('putzglatt', rect(u - b / 2, r.boden, u + b / 2, r.boden + h), -0.4, 0, '#d8d6cd', inward=True, skip_bottom=r.boden)
            m.box('stein', (u - b / 2, r.boden - 0.12, -0.44), (u + b / 2, r.boden, 0), '#8f897e', skip='y-')
        tuerblatt(m, (angel, -0.45), winkel, b - 0.04, h - 0.04, r.boden, farbe, bretter=bretter)


def bauen(m: Model):
    for raum_bauen in (stube, eltern, flur, kueche, kinder, speis, stall, tueren):
        raum_bauen(m)
    if m.lod == 2:                                           # Decke für die Kamera
        m.quad('holz', (-3.64, H, -8.05), (14.36, H, -8.05), (14.36, H, -0.4), (-3.64, H, -0.4), '#ffffff')
