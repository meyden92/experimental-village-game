"""Gebäude aus den amtlichen LoD2-Flächen (daten/*.json): Wände und Dächer genau nach Vermessung,

Öffnungen und Zierrat nach Regeln je Wand. Daten: Bayerische Vermessungsverwaltung, CC BY 4.0.
"""
import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box as rect

from bau import Model, downpipe, gutter, ridge, roof, unit

DATEN = Path(__file__).parent / 'daten'
GRUND = -1.2


@dataclass
class Wand:
    haus: str
    nr: int
    p0: tuple
    p1: tuple
    umriss: Polygon
    laenge: float
    unten: float
    oben: float            # niedrigste obere Ecke, also Traufhöhe
    spitze: float
    aussen: tuple          # Normale in lokalen Achsen (x, z)
    gelaende: bool = True  # steht auf dem Boden
    frei: object = None    # Funktion(u, y) -> ist vor der Wand an dieser Stelle Luft?

    @property
    def blick(self):
        """'v', 'r', 'h' oder 'l': wohin die Wand zeigt"""
        x, z = self.aussen
        return ('v' if z > 0 else 'h') if abs(z) > abs(x) else ('r' if x > 0 else 'l')


@dataclass
class Bau:
    ort: object
    waende: list = field(default_factory=list)
    daecher: list = field(default_factory=list)      # (haus, Punkte, Überstand je Kante)
    grund: list = field(default_factory=list)


def newell(P):
    Q = np.roll(P, -1, 0)
    return np.array([((P[:, 1] - Q[:, 1]) * (P[:, 2] + Q[:, 2])).sum(), ((P[:, 2] - Q[:, 2]) * (P[:, 0] + Q[:, 0])).sum(),
                     ((P[:, 0] - Q[:, 0]) * (P[:, 1] + Q[:, 1])).sum()])


def putzen(P, eps=0.02):
    """doppelte und auf einer Geraden liegende Punkte entfernen"""
    P = [p for i, p in enumerate(P) if np.linalg.norm(p - P[i - 1]) > eps]
    out = []
    for i, p in enumerate(P):
        a, b = P[i - 1], P[(i + 1) % len(P)]
        d = b - a
        if np.linalg.norm(np.cross(d, p - a)) / max(np.linalg.norm(d), 1e-9) > eps or np.dot(p - a, b - p) < 0:
            out.append(p)
    return np.array(out)


def _verbinden(waende):
    """Wände, die LoD2 am First oder an Nachbarn teilt, wieder zusammensetzen"""
    geaendert = True
    while geaendert:
        geaendert = False
        for a in waende:
            for b in waende:
                if a is b or a.haus != b.haus or np.dot(a.aussen, b.aussen) < 0.999:
                    continue
                if np.hypot(a.p1[0] - b.p0[0], a.p1[1] - b.p0[1]) > 0.08 or abs(a.unten - b.unten) > 0.3:
                    continue
                u = a.umriss.union(affinity.translate(b.umriss, a.laenge, 0)).buffer(0.02, join_style='mitre').buffer(-0.02, join_style='mitre')
                if not isinstance(u, Polygon):
                    continue
                a.umriss, a.p1, a.laenge = u, b.p1, float(np.hypot(b.p1[0] - a.p0[0], b.p1[1] - a.p0[1]))
                a.oben, a.spitze = min(a.oben, b.oben), max(a.spitze, b.spitze)
                waende.remove(b)
                geaendert = True
                break
            if geaendert:
                break
    return waende


def laden(name, ort, nur=None, punkte=None, luftig=()) -> Bau:
    """punkte: Funktion(Ring in lokalen Achsen) -> Ring, um Ausreißer der amtlichen Umrisse zu glätten.

    luftig: Endungen offener Vordächer, sie verdecken keine Fenster
    """
    bau = Bau(ort)
    roh = json.loads((DATEN / f'{name}.json').read_text())
    daecher = []
    for haus, flaechen in roh.items():
        if nur and haus not in nur:
            continue
        nr = 0
        for art, ringe in flaechen:
            P = np.array([(*ort.lokal(x, z), y - ort.y0) for x, y, z in ringe[0]])[:, [0, 2, 1]]
            if art == 'G':
                bau.grund.append(Polygon(P[:, [0, 2]]).buffer(0))
                continue
            if punkte:
                P = punkte(P)
            P = putzen(P) if len(P) > 2 else P
            if len(P) < 3:
                continue
            n = newell(P)
            if np.linalg.norm(n) < 0.02:
                continue
            n = unit(n)
            if art == 'R' and n[1] > 0.05:
                daecher.append((haus, P))
                continue
            h = unit((n[0], 0, n[2]))
            t = np.array((h[2], 0, -h[0]))                      # nach rechts, von außen gesehen
            u = P @ t
            i0 = P[u.argmin()]
            a = np.array((i0[0], i0[2]))
            uu = u - u.min()
            umriss = Polygon(np.c_[uu, P[:, 1]]).buffer(0)
            if umriss.is_empty or umriss.area < 0.05 or not isinstance(umriss, Polygon):
                continue
            L = float(uu.max())
            oben = [y for x, y in umriss.exterior.coords if y > P[:, 1].min() + 0.5]
            w = Wand(haus, nr, tuple(a), tuple(a + L * t[[0, 2]]), umriss, L, float(P[:, 1].min()), float(min(oben)) if oben else 0.0,
                     float(P[:, 1].max()), (float(h[0]), float(h[2])))
            w.gelaende = w.unten < 0.9
            bau.waende.append(w)
            nr += 1
    bau.waende = _verbinden(bau.waende)
    for w in bau.waende:
        w.frei = _frei(bau, w, [d for d in daecher if not d[0].endswith(tuple(luftig) or ('-',))])
    bau.daecher = [(h, P, _raender(P, daecher, bau.waende)) for h, P in daecher]
    return bau


def _dachhoehe(daecher, x, z):
    y = -np.inf
    for _, P in daecher:
        if Polygon(P[:, [0, 2]]).buffer(0.01).contains(Point(x, z)):
            n = newell(P)
            y = max(y, P[0, 1] - (n[0] * (x - P[0, 0]) + n[2] * (z - P[0, 2])) / n[1])
    return y


def _frei(bau, w, daecher):
    def pruefe(u, y):
        x = w.p0[0] + (w.p1[0] - w.p0[0]) * u / w.laenge + w.aussen[0] * 0.5
        z = w.p0[1] + (w.p1[1] - w.p0[1]) * u / w.laenge + w.aussen[1] * 0.5
        return _dachhoehe(daecher, x, z) < y
    return pruefe


def _raender(P, daecher, waende):
    """je Kante: True, wenn das Dach dort frei endet"""
    frei = []
    for i in range(len(P)):
        a, b = P[i], P[(i + 1) % len(P)]
        m = (a + b) / 2
        ok = True
        for _, Q in daecher:
            if Q is P:
                continue
            for k in range(len(Q)):
                c, d = Q[k], Q[(k + 1) % len(Q)]
                e = d - c
                t = np.clip(np.dot(m - c, e) / max(np.dot(e, e), 1e-9), 0, 1)
                if np.linalg.norm(c + t * e - m) < 0.12:
                    ok = False
        n = unit(newell(P))
        aus = unit(np.cross(b - a, n))
        for w in waende:
            # steigt gleich hinter der Kante eine höhere Wand auf?
            q = m + aus * 0.05
            u = (q[0] - w.p0[0]) * (w.p1[0] - w.p0[0]) / w.laenge + (q[2] - w.p0[1]) * (w.p1[1] - w.p0[1]) / w.laenge
            d = (q[0] - w.p0[0]) * w.aussen[0] + (q[2] - w.p0[1]) * w.aussen[1]
            if abs(d) < 0.25 and w.umriss.buffer(-0.02).contains(Point(u, m[1] + 0.35)):
                ok = False
        frei.append(ok)
    return frei


def versetzen(P, d):
    """Vieleck in seiner Ebene je Kante um d nach außen schieben"""
    n = unit(newell(P))
    u = unit(P[1] - P[0])
    v = np.cross(n, u)
    F = np.c_[(P - P[0]) @ u, (P - P[0]) @ v]
    k = len(F)
    L = []
    for i in range(k):
        a, b = F[i], F[(i + 1) % k]
        t = (b - a) / np.linalg.norm(b - a)
        q = np.array((t[1], -t[0]))
        L.append((a + q * d[i], t))
    out = []
    for i in range(k):
        (a, s), (b, t) = L[i - 1], L[i]
        det = s[0] * t[1] - s[1] * t[0]
        if abs(det) < 0.05:
            out.append((a + s * ((b - a) @ s) + b) / 2 if abs(d[i - 1] - d[i]) < 1e-6 else b)
        else:
            w = b - a
            out.append(a + s * ((w[0] * t[1] - w[1] * t[0]) / det))
    out = np.array(out)
    if not Polygon(out).is_valid:
        return P
    return P[0] + np.outer(out[:, 0], u) + np.outer(out[:, 1], v)


def waende_bauen(m: Model, bau: Bau, farbe, regel=None, zier=None, mat='putz', nur=None):
    """regel(w) -> [(Umriss, Füllung, Tiefe)], zier(m, w, löcher) baut zusätzliche Teile in der Wandebene"""
    for w in bau.waende:
        if nur and not nur(w):
            continue
        u = w.umriss
        if w.gelaende:
            u = u.union(rect(0, GRUND, w.laenge, w.unten + 0.01)).buffer(0)
            if not isinstance(u, Polygon):
                u = max(u.geoms, key=lambda g: g.area)
        innen = w.umriss.buffer(-0.12)
        loecher = []
        for loch in (regel(w) if regel else ()):
            f = loch[0]
            x0, y0, x1, y1 = f.bounds
            tief = y0 <= w.unten + 0.3
            if not (innen.buffer(0.13).contains(f) if tief else innen.contains(f)):
                continue
            if w.frei((x0 + x1) / 2, y0 + 0.3) and w.frei(x0, y0 + 0.3) and w.frei(x1, y0 + 0.3):
                loecher.append(loch)
        with m.facing(w.p0, w.p1):
            m.wall(u, loecher, farbe(w) if callable(farbe) else farbe, mat(w) if callable(mat) else mat)
            if zier and m.visible:
                zier(m, w, [l[0] for l in loecher])


def daecher_bauen(m: Model, bau: Bau, stil, boden=0.0):
    """stil(haus, Punkte, Neigung) -> dict(farbe, mat, traufe, ortgang, t, rinne, grat, unter) oder None"""
    fertig = []
    for haus, P, frei in bau.daecher:
        n = unit(newell(P))
        s = stil(haus, P, float(np.degrees(np.arccos(n[1]))))
        if not s:
            continue
        k = len(P)
        waagrecht = [abs(P[i][1] - P[(i + 1) % k][1]) < 0.12 * np.linalg.norm(P[i] - P[(i + 1) % k]) for i in range(k)]
        tief = P[:, 1].min()
        flach = n[1] > 0.995
        d = [0.0 if not frei[i] else (s['traufe'] if waagrecht[i] else s['ortgang']) for i in range(k)]
        Q = versetzen(P, d)
        # Ziegelreihen folgen der längsten Traufe
        traufen = [i for i in range(k) if waagrecht[i] and (P[i][1] + P[(i + 1) % k][1]) / 2 < tief + 0.8]
        lang = max(traufen or range(k), key=lambda i: np.linalg.norm(Q[i] - Q[(i + 1) % k]))
        roof(m, Q, s['farbe'], s['mat'], t=s.get('t', 0.14), soffit=s.get('unter', '#cfc8ba'), soffit_mat=s.get('untermat', 'holz'),
             eave=(lang, (lang + 1) % k))
        if s.get('rinne') and m.visible and not flach:
            for i in traufen:
                if not frei[i]:
                    continue
                a, b = Q[i], Q[(i + 1) % k]
                L = np.linalg.norm(b - a)
                if L < 0.8:
                    continue
                aus = np.cross(unit(b - a), (0, 1, 0))
                gutter(m, a + aus * 0.06 - (0, 0.05, 0), b + aus * 0.06 - (0, 0.05, 0), s['rinne'])
                if L > 3 and s.get('fallrohr', True):
                    p = b - unit(b - a) * 0.35 + aus * 0.06 - (0, 0.12, 0)
                    downpipe(m, p, aus, s['traufe'] + 0.0, boden, s['rinne'], 0.045)
        if s.get('grat'):
            for i in range(k):
                a, b = P[i], P[(i + 1) % k]
                if frei[i] or np.linalg.norm(b - a) < 0.8:
                    continue
                schl = tuple(sorted((tuple(np.round(a, 1)), tuple(np.round(b, 1)))))
                if schl in fertig:
                    continue
                # nur Kanten, von denen das Dach beiderseits abfällt
                mitte, innen = (a + b) / 2, np.cross(n, b - a)
                innen = unit(innen)
                if innen[1] < -0.12:
                    fertig.append(schl)
                    ridge(m, Q[i] + (0, 0.04, 0), Q[(i + 1) % k] + (0, 0.04, 0), s['farbe'])


def reihe(w: Wand, abstand, rand=0.6):
    """gleichmäßige Achsen über die Wandlänge"""
    nutz = w.laenge - 2 * rand
    if nutz < abstand * 0.45:
        return []
    n = max(1, round(nutz / abstand))
    return [rand + nutz * (i + 0.5) / n for i in range(n)]


def liste(bau: Bau):
    for w in bau.waende:
        if w.laenge > 0.6:
            print(f'{w.haus[-9:]} {w.nr:3} {w.blick} L{w.laenge:6.2f} y{w.unten:6.2f} {w.oben:6.2f} {w.spitze:6.2f}  ({w.p0[0]:.1f},{w.p0[1]:.1f})->({w.p1[0]:.1f},{w.p1[1]:.1f})')
