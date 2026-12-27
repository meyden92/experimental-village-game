"""Bauteile für Supermärkte: Attika, Module auf dem Flachdach, Wagenunterstand, Werbemast, Plakatrahmen und Ladetor. Maße in Metern."""
import json

import numpy as np
from shapely.geometry import box as rect

from amtlich import DATEN
from bau import Model, lettering
from geschaeft import einkaufswagen, flaeche, plakat


def attika(m: Model, w, c, hoch=0.35, tief=0.75, blech='#8d9090', vor=0.05):
    """Band am oberen Wandrand, das über das Flachdach hinaussteht"""
    o = w.oben
    m.box('lack', (-vor, o - tief, -0.22), (w.laenge + vor, o + hoch, vor), c)
    m.box('metall', (-vor - 0.02, o + hoch, -0.25), (w.laenge + vor + 0.02, o + hoch + 0.05, vor + 0.03), blech)


def flachsolar(m: Model, ort, eintraege, y):
    """Module auf dem Flachdach, Felder aus daten/*-module.json: Mitte, Spalten, Reihen, Maße und Lücken"""
    if not m.visible:
        return
    for e in eintraege:
        x, z = ort.lokal(*e['at'])
        b, t = e['w'] + e['gap'][0], e['h'] + e['gap'][1]
        L, H = e['cols'] * b, e['rows'] * t
        if not m.full:
            m.box('glas', (x - L / 2, y + 0.1, z - H / 2), (x + L / 2, y + 0.24, z + H / 2), '#ffffff', skip='y-')
            continue
        for r in range(e['rows']):
            z0 = z - H / 2 + r * t
            for s in range(e['cols']):
                x0 = x - L / 2 + s * b
                a = [(x0, y + 0.12, z0 + e['h']), (x0 + e['w'], y + 0.12, z0 + e['h']), (x0 + e['w'], y + 0.3, z0), (x0, y + 0.3, z0)]
                m.quad('glas', *a, '#ffffff')
                m.quad('metall', a[3], a[2], (x0 + e['w'], y, z0 - 0.04), (x0, y, z0 - 0.04), '#b9bec0')


def dachfelder(name):
    return json.loads((DATEN / f'{name}-module.json').read_text())


def wagenbox(m: Model, x, z, yaw, breite=2.4, tiefe=5.0, reihen=2, griff='#c5231d', rahmen='#8f9597', giebel=True, wagen=9):
    """Unterstand aus getöntem Acrylglas in einem Metallrahmen, offen nach +z, mit eingestellten Wagen"""
    b, t = breite / 2, tiefe / 2
    with m.at((x, 0, z), yaw):
        for sx in (-b, b):
            for sz in (-t, 0.0, t):
                m.box('metall', (sx - 0.03, -0.3, sz - 0.03), (sx + 0.03, 2.1, sz + 0.03), rahmen)
        if not m.visible:
            for sx in (-b, b):
                m.box('glas', (sx - 0.02, 0.2, -t), (sx + 0.02, 2.0, t), '#ffffff')
        else:
            for sx in (-b, b):
                m.box('glas', (sx - 0.008, 1.12, -t), (sx + 0.008, 1.95, t), '#ffffff')
                for y in (0.28, 1.1, 1.95, 2.08):
                    m.box('metall', (sx - 0.022, y, -t), (sx + 0.022, y + 0.04, t), rahmen)
            m.box('glas', (-b, 1.12, -t - 0.008), (b, 1.95, -t + 0.008), '#ffffff')
        f = 0.42 if giebel else 0.0
        for s in (-1, 1):
            P = [(s * (b + 0.12), 2.1, -t - 0.15), (s * (b + 0.12), 2.1, t + 0.15), (0, 2.1 + f, t + 0.15), (0, 2.1 + f, -t - 0.15)]
            if s > 0:
                P = P[::-1]
            m.quad('glas', *P, '#ffffff')
            m.quad('glas', *P[::-1], '#ffffff')
            if m.full:
                for q in np.linspace(-t, t, 5):
                    m.tube('metall', [(s * b, 2.09, q), (0, 2.08 + f, q)], 0.018, rahmen, 5)
        for i in range(reihen):
            q = -b + breite * (i + 0.5) / reihen
            n = max(2, wagen - 3 * i)
            if m.visible:
                einkaufswagen(m, q, t - 0.75 - 0.3 * (n - 1), 0, n, griff)
        if m.full:
            for i in range(reihen):
                q = -b + breite * (i + 0.5) / reihen
                for s in (-0.36, 0.36):
                    m.tube('metall', [(q + s, 0.12, -t + 0.1), (q + s, 0.12, t + 0.1)], 0.02, rahmen, 6)


def werbemast(m: Model, x, z, yaw, b, unten, h, grund, zeilen, neigung=0.0, bein='#7c8183', rand='#c9cbc8'):
    """hohe Leuchttafel auf zwei Stützen, beidseitig. zeilen = (Text, Schriftfarbe, Höhe in m, Mitte y)"""
    with m.at((x, 0, z), yaw):
        with m.at((0, 0, 0), axes=((1, 0, 0), (neigung, 1, 0), (0, 0, 1))):
            for q in (-b * 0.3, b * 0.3):
                m.box('metall', (q - 0.09, -0.5, -0.09), (q + 0.09, unten + 0.05, 0.09), bein)
            m.box('lack', (-b / 2, unten, -0.14), (b / 2, h, 0.14), rand)
            if not m.visible:
                return
            for s in (1, -1):
                with m.at((0, 0, 0), axes=((s, 0, 0), (0, 1, 0), (0, 0, s))):
                    flaeche(m, 'schaufenster', -b / 2 + 0.04, unten + 0.04, b / 2 - 0.04, h - 0.04, 0.146, grund)
                    if m.full:
                        with m.at((0, 0, 0.152)):
                            for t, c, hh, y in zeilen:
                                if t == '>':            # Pfeil zur Einfahrt
                                    m.quad('schaufenster', (-0.42, y - 0.09, 0), (0.1, y - 0.09, 0), (0.1, y + 0.09, 0), (-0.42, y + 0.09, 0), c)
                                    m.quad('schaufenster', (0.1, y - 0.26, 0), (0.45, y, 0), (0.45, y, 0), (0.1, y + 0.26, 0), c)
                                else:
                                    lettering(m, t, 0, y - hh / 2, hh, c, 0.003, mat='schaufenster', width=min(b * 0.86, hh * 0.92 * len(t)))


def plakatrahmen(m: Model, x, y, b, h, saat, farben=('#d9382c', '#f2c417')):
    """Wechselrahmen mit Angebotsplakat an der Wand"""
    m.box('metall', (x - b / 2 - 0.05, y - 0.05, 0), (x + b / 2 + 0.05, y + h + 0.05, 0.05), '#a9adaf', skip='z-')
    plakat(m, x - b / 2, y, b, h, np.random.default_rng(saat), farben, 0.055)


def rolltor(c='#b9bdbb'):
    def build(m: Model, f):
        x0, y0, x1, y1 = f.bounds
        m.plate('lack', f, 0, 0, c, sides=False)
        if m.full:
            for y in np.arange(y0, y1 - 0.05, 0.16):
                m.box('lack', (x0 + 0.02, y + 0.008, 0), (x1 - 0.02, y + 0.152, 0.02), c, skip='z-x-x+')
            for s in (x0, x1 - 0.09):
                m.box('metall', (s, y0, 0), (s + 0.09, y1, 0.05), '#7f8486')
    return build


def rampe(m: Model, x0, x1, z0, z1, h=1.05):
    """Laderampe vor dem Tor mit Gummipuffern"""
    m.box('stein', (x0, -0.6, z0), (x1, h, z1), '#a6a199')
    if m.visible:
        m.box('metall', (x0, h - 0.1, z1), (x1, h, z1 + 0.04), '#5e6365')
        for q in np.linspace(x0 + 0.4, x1 - 0.4, 3):
            m.box('stoff', (q - 0.13, h - 0.55, z1), (q + 0.13, h - 0.12, z1 + 0.12), '#26282a')

