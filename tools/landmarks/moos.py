"""Bauteile der alten Mooshäuser: einzeln gelegte Biberschwänze, Bretterwände, Brettläden, Staketenzaun."""
import numpy as np
from shapely import affinity
from shapely.geometry import LineString, Polygon, box as rect
from shapely.ops import unary_union
from shapely import contains_xy

from bau import Model, bars, downpipe, gutter, lettering, polygons, ring, sill, srgb, unit
from amtlich import newell


def ziegel(m: Model, P, ton, first=None, breite=0.2, reihe=0.24, sack=0.0, saat=1, flechte=0.25, traufe=(0, 1), lauf=None, rand='#5b4f45'):
    """Dachfläche P (gegen den Uhrzeigersinn von außen) aus einzelnen Biberschwänzen, jeder etwas anders in Lage und Farbe.

    ton: Liste von Farben. lauf: Richtung der Traufe, wenn keine Kante ihr folgt. sack: so tief hängt die Fläche in der Mitte des Firsts durch. rand: Farbe von Mörtel oder Brett an der Giebelkante. Fern bleibt eine glatte Fläche.
    """
    from bau import roof

    P = np.asarray(P, float)
    grund = np.mean([srgb(c) for c in ton], 0)
    if not m.full:
        if m.visible:
            roof(m, P, grund, 'biber', t=0.1, eave=traufe)
        else:
            m.quad('stein', *P, '#ffffff') if len(P) == 4 else [m.tris('stein', [P[0], P[i], P[i + 1]], unit(newell(P)), np.zeros((3, 2)), '#ffffff') for i in range(1, len(P) - 1)]
        return
    n = unit(newell(P))
    u = unit(lauf if lauf is not None else P[traufe[1]] - P[traufe[0]])
    v = np.cross(n, u)
    o = P[traufe[0]]
    F = np.c_[(P - o) @ u, (P - o) @ v]
    # Lattung und Schalung darunter, tief genug für den Durchhang
    tief = 0.035 + sack
    roof(m, P - n * tief, '#4a3a30', 'holz', t=0.07, eave=traufe, soffit='#5a4a3c')
    rng = np.random.default_rng(saat)
    poly = Polygon(F)
    u0, v0, u1, v1 = poly.bounds
    reihen, spalten = int(np.ceil((v1 - v0) / reihe)), int(np.ceil((u1 - u0) / breite)) + 1
    R, C = np.meshgrid(np.arange(reihen), np.arange(spalten), indexing='ij')
    cu = (u0 + (C + (R % 2) * 0.5) * breite).ravel()
    cv = (v0 + R * reihe).ravel()
    innen = contains_xy(poly.buffer(0.004), np.clip(cu, u0 + 0.03, u1 - 0.03), cv + reihe * 0.55)
    b = breite * 0.485
    # Reststücke am Rand schmaler als 3 cm weglassen
    innen &= np.minimum(cu + b, u1 + 0.01) - np.maximum(cu - b, u0 - 0.01) > 0.03
    cu, cv = cu[innen], cv[innen]
    k = len(cu)
    links, rechts = np.maximum(cu - b, u0 - 0.01), np.minimum(cu + b, u1 + 0.01)
    lang = reihe * 1.35
    dreh, hub, vor = rng.normal(0, 0.012, k), np.abs(rng.normal(0, 0.004, k)), rng.normal(0, 0.006, k)
    # Umriss: oben gerade, unten Segmentbogen
    form = [(-1, lang), (-1, 0.03), (-0.45, 0.0), (0.45, 0.0), (1, 0.03), (1, lang)]
    mitte, halb = (links + rechts) / 2, (rechts - links) / 2
    U = np.stack([mitte + a * halb for a, _ in form], 1)
    V = np.stack([cv + h + vor for _, h in form], 1)
    U = U + (V - cv[:, None]) * dreh[:, None]
    V = np.minimum(V, v1 + 0.0)
    H = 0.016 + hub[:, None] + 0.022 * (1 - (V - cv[:, None]) / reihe)          # liegt unten auf der nächsten Reihe
    hang = sack * np.sin(np.pi * np.clip((U - u0) / (u1 - u0), 0, 1)) * np.clip((V - v0) / (v1 - v0), 0, 1)
    top = o + U[..., None] * u + V[..., None] * v + H[..., None] * n - hang[..., None] * np.array((0, 1, 0))
    dick = top - n * 0.016
    pal = np.array([srgb(c) for c in ton])
    farbe = pal[rng.integers(0, len(pal), k)] * rng.uniform(0.72, 1.22, (k, 1))
    alt = rng.random(k) < flechte
    farbe[alt] = farbe[alt] * 0.55 + srgb('#a59c80') * rng.uniform(0.2, 0.5, (alt.sum(), 1))
    # Flechten und Ruß stehen in Flecken, nicht gleichmäßig verteilt
    fleck = sum(np.sin(cu * a + cv * b + rng.uniform(0, 6)) for a, b in ((0.9, 1.7), (-2.3, 1.1), (3.7, 2.9), (-5.1, 4.3))) / 4
    grauer = np.clip(0.36 + 0.7 * fleck, 0.12, 0.75)[:, None]
    farbe = farbe * (1 - grauer) + farbe.mean(1, keepdims=True) * np.array((1.04, 1.0, 0.92)) * grauer
    ecke = farbe[:, None, :] * rng.uniform(0.8, 1.15, (k, len(form), 1))
    ecke[:, (0, 5)] *= 0.72
    ecke[:, 2:4] *= 0.86
    s = len(form)
    fan = np.array([(0, i, i + 1) for i in range(1, s - 1)])
    nn = unit(n + v * 0.09)
    uv = np.stack([U + rng.uniform(0, 3, (k, 1)), V + rng.uniform(0, 3, (k, 1))], -1)
    q = fan.ravel()
    m.tris('putzglatt', top[:, q].reshape(-1, 3), nn, uv[:, q].reshape(-1, 2), ecke[:, q].reshape(-1, 3))
    # Giebelkante: bis auf die Schalung zu, sonst scheint der Himmel zwischen den Reihen durch
    c = srgb(rand)
    for i, j, grenze, s in ((1, 0, links < u0 + 0.05, -1), (5, 4, rechts > u1 - 0.05, 1)):
        a, d, ab = top[grenze, i], top[grenze, j], n * (tief + 0.09)
        nr = u * s
        dreiecke = np.stack([a, d, d - ab, a, d - ab, a - ab], 1).reshape(-1, 3, 3)
        # Umlaufsinn nach der Normalen richten
        falsch = np.einsum('ij,j->i', np.cross(dreiecke[:, 1] - dreiecke[:, 0], dreiecke[:, 2] - dreiecke[:, 0]), nr) < 0
        dreiecke[falsch] = dreiecke[falsch][:, ::-1]
        if len(dreiecke):
            w = dreiecke.reshape(-1, 3)
            m.tris('putzglatt', w, nr, np.stack([w @ v, w @ n], 1), c)
    # durchgehendes Brett darunter, bei Dächern mit zwei Giebelkanten
    if len(P) == 4 and traufe == (0, 1) and lauf is None:
        for a, d, r in ((P[0], P[3], -1), (P[1], P[2], 1)):
            e = [q + u * r * 0.006 - h * n for q, h in ((a, tief + 0.09), (d, tief + 0.09), (d, -0.004), (a, -0.004))]
            m.quad('putzglatt', *(e if np.cross(e[1] - e[0], e[2] - e[0]) @ (u * r) > 0 else e[::-1]), c)
    # Unterkanten
    for i in range(1, 4):
        a, c, d, e = dick[:, i], dick[:, i + 1], top[:, i + 1], top[:, i]
        nr = unit(np.array(-v) + u * (i - 2) * 0.35)
        m.tris('putzglatt', np.stack([a, c, d, a, d, e], 1).reshape(-1, 3), nr, np.stack([uv[:, i], uv[:, i + 1], uv[:, i + 1] + 0.02] * 2, 1).reshape(-1, 2), np.repeat(farbe * 0.42, 6, 0))


def kern(m: Model, x0, z0, x1, z1, h):
    """Unsichtbarer Block im Haus, 0,5 m hinter den Wänden: Er hält im Himmelslicht-Feld den Himmel ab.

    Wände und Dach selbst sind deshalb aus 'putzglatt' und 'holz', die das Feld nicht sieht. Säßen sie darin, stünden
    unter der Traufe harte dunkle Streifen, so fein wie das Raster des Feldes. Auf Kalkweiß fällt das auf.
    """
    if m.full:
        m.box('stein', (x0 + 0.5, 0, z0 + 0.5), (x1 - 0.5, h, z1 - 0.5), '#6b655b', skip='y-')


def first(m: Model, a, b, ton, sack=0.0, r=0.105, saat=3):
    """Firstziegel, die dem Durchhang folgen; Mörtel in den Fugen"""
    a, b = np.array(a, float), np.array(b, float)
    if not m.visible:
        return
    if not m.full:
        m.tube('putzglatt', [a, b], r * 0.9, ton[0], 5)
        return
    rng = np.random.default_rng(saat)
    L = np.linalg.norm(b - a)
    n = max(1, round(L / 0.36))
    pos = lambda s: a + (b - a) * s / L - np.array((0, sack * np.sin(np.pi * np.clip(s / L, 0, 1)), 0))
    pal = np.array([srgb(c) for c in ton])
    ang = np.linspace(-0.55, np.pi + 0.55, 10)
    for i in range(n):
        s0, s1 = i * L / n, (i + 1) * L / n + 0.035
        p, q = pos(s0), pos(s1)
        t = unit(q - p)
        side = unit(np.cross(t, (0, 1, 0)))
        up = np.cross(side, t)
        N = np.outer(np.cos(ang), side) + np.outer(np.sin(ang), up)
        dy = np.array((0, rng.normal(0, 0.006) - r * 0.3, 0))
        c = pal[rng.integers(0, len(pal))] * rng.uniform(0.75, 1.15)
        c = c * 0.45 + c.mean() * np.array((1.04, 1.0, 0.92)) * 0.5
        ringe = np.stack([p + N * r, q + N * r * 1.13]) + dy
        m.grid('putzglatt', ringe, np.stack([N, N]), c, ang * r, [s0, s1])
        m.grid('putzglatt', np.stack([q + N * r * 1.13, q + N * (r * 1.13 - 0.018)]) + dy, np.stack([t + N * 0] * 2), c * 0.45, ang * r, [0, 0.02])
    for e, s in ((pos(0), -1), (pos(L), 1)):
        t = unit(b - a) * s
        side = unit(np.cross(t, (0, 1, 0)))
        N = np.outer(np.cos(ang), side) + np.outer(np.sin(ang), (0, 1, 0))
        for i in range(len(ang) - 1):
            p = [e - (0, 0.04, 0) + t * 0.012, e + N[i] * r * 0.98 - (0, 0.03, 0) + t * 0.012, e + N[i + 1] * r * 0.98 - (0, 0.03, 0) + t * 0.012]
            if np.cross(p[1] - p[0], p[2] - p[0]) @ t < 0:
                p = p[::-1]
            m.tris('putzglatt', p, t, np.zeros((3, 2)), '#8f887a')


def bretter(m: Model, umriss, farbe='#8d877c', breite=(0.13, 0.21), saat=1, dicke=0.024, fuge=0.006, vor=0.0, streu=0.22, leisten=False, unten=0.03):
    """Senkrechte Bretterwand in der aktuellen Fassadenebene, jedes Brett mit eigener Farbe und Lage"""
    if not isinstance(umriss, Polygon):
        umriss = rect(umriss[0], umriss[2], umriss[1], umriss[3])
    c = srgb(farbe) if isinstance(farbe, str) else np.asarray(farbe)
    if not m.full:
        m.plate('holz', umriss, 0, vor + dicke, c, sides=m.visible)
        return
    m.plate('holz', umriss, 0, vor + 0.002, c * 0.12, sides=False)
    rng = np.random.default_rng(saat)
    x0, y0, x1, y1 = umriss.bounds
    x = x0
    while x < x1 - 0.02:
        b = rng.uniform(*breite)
        if x1 - x - b < 0.07:
            b = x1 - x
        s = umriss.intersection(rect(x + fuge / 2, y0 + rng.uniform(0, unten), x + b - fuge / 2, y1))
        z = vor + rng.uniform(0, 0.008)
        f = c * rng.uniform(1 - streu, 1 + streu) * (1 + rng.normal(0, 0.025, 3))
        m.plate('holz', affinity.translate(s, 0, 0), z, z + dicke, f)
        if leisten:
            m.plate('holz', umriss.intersection(rect(x - 0.022, y0, x + 0.022, y1)), z + dicke, z + dicke + 0.016, f * 0.92)
        x += b


def fenster(rahmen='#eeece4', sprossen=(0.34, 0.67), gardine=0.0, fluegel=(0.5,)):
    """Zweiflügliges Holzfenster mit Sprossen, etwas verzogen gestrichen"""
    from bau import window

    return window(rahmen, fluegel, sprossen, mullion=0.085, sprosse=0.03, fw=0.05, curtain=gardine or None)


def laeden(m: Model, f, farbe, breite=0.3, riegel=True, saat=0):
    """Aufgeklappte Brettläden mit zwei Querleisten, Bändern, Ring und schräg vorgelegtem Riegel"""
    if not m.visible:
        return
    x0, y0, x1, y1 = f.bounds
    rng = np.random.default_rng(saat)
    c = srgb(farbe)
    for s, a in ((-1, x0 - breite - 0.02), (1, x1 + 0.02)):
        if not m.full:
            m.box('lack', (a, y0 - 0.03, 0), (a + breite, y1 + 0.03, 0.04), farbe, skip='z-')
            continue
        # steht nie ganz an der Wand an
        w = rng.uniform(2, 9) * s
        halt = x0 - 0.02 if s < 0 else x1 + 0.02
        with m.at((halt, 0, 0.03), -w):
            lo = -breite if s < 0 else 0.0
            n = 3
            for i in range(n):
                q = (lo + breite * i / n + 0.002, lo + breite * (i + 1) / n - 0.002)
                m.box('holz', (q[0], y0 - 0.03, 0), (q[1], y1 + 0.03, 0.022), c * rng.uniform(0.88, 1.1), bevel=0.003)
            for y in (y0 + 0.09, y1 - 0.09):
                m.box('holz', (lo + 0.015, y - 0.035, 0.022), (lo + breite - 0.015, y + 0.035, 0.042), c * 0.95, bevel=0.005)
                m.box('metall', (-0.16 if s < 0 else 0.0, y - 0.012, 0.042), (0.0 if s < 0 else 0.16, y + 0.012, 0.047), '#2b2d2c')
            mx, my = lo + breite / 2, (y0 + y1) / 2 + 0.02
            t = np.linspace(0, 2 * np.pi, 9)
            m.tube('metall', [(mx + 0.02 * np.cos(q), my + 0.02 * np.sin(q), 0.028) for q in t], 0.004, '#2b2d2c', 4, caps=False)
    if m.full and riegel:
        y = y0 + (y1 - y0) * 0.36
        m.tube('holz', [(x0 - 0.08, y - 0.05, 0.1), (x1 + 0.06, y + 0.06, 0.1)], 0.014, '#6d6457', 5)


def fensterblock(m: Model, f, lade, saat=0, breite=0.3, putz='#f1efe8', riegel=True):
    """Putzfasche, Bank und Läden um ein Fenster"""
    if m.visible:
        m.plate('putzglatt', ring(f, 0.05), 0, 0.012, putz)
        sill(m, f, putz, out=0.05, over=0.05, t=0.045, mat='putzglatt', depth=0.05)
    if lade:
        laeden(m, f, lade, breite, riegel, saat)


def brettertor(farbe='#33513a', saat=5, tuer=None, baender=True):
    """Tor aus senkrechten Brettern, wahlweise mit eingeschnittener Schlupftür tuer = (x0, y0, x1, y1)"""
    def build(m: Model, shape):
        x0, y0, x1, y1 = shape.bounds
        bretter(m, shape, farbe, (0.14, 0.2), saat, streu=0.1, fuge=0.005)
        if not m.full:
            return
        c = srgb(farbe)
        if tuer:
            t = rect(*tuer)
            m.plate('lack', ring(t, 0.012), 0.02, 0.036, '#10130f')
        if baender:
            for y in (y0 + 0.28, y1 - 0.3):
                m.box('metall', (x0 + 0.02, y - 0.025, 0.034), (x0 + min(0.9, (x1 - x0) * 0.6), y + 0.025, 0.042), '#1d1f1e')
        hx = x1 - 0.12
        m.box('metall', (hx - 0.05, y0 + 0.98, 0.03), (hx + 0.05, y0 + 1.03, 0.06), '#2b2d2c')
        m.plate('holz', ring(shape.buffer(-0.05, join_style='mitre'), 0.05), 0.0, 0.03, c * 0.8)

    return build


def risse(m: Model, x0, x1, y0, y1, zahl, saat=1, farbe='#a7a297', nur=None):
    """feine Putzrisse, 1 mm vor der Wand. nur: Wandfläche ohne Öffnungen"""
    if not m.full:
        return
    rng = np.random.default_rng(saat)
    for _ in range(zahl):
        x, y, w = rng.uniform(x0, x1), rng.uniform(y0, y1), rng.uniform(-0.5, 0.5) + (np.pi / 2 if rng.random() < 0.5 else 0)
        p = [(x, y)]
        for _ in range(rng.integers(5, 11)):
            w += rng.normal(0, 0.45)
            x, y = x + 0.07 * np.cos(w), y + 0.07 * np.sin(w)
            p.append((x, y))
        s = LineString(p).buffer(rng.uniform(0.0015, 0.003), 1).intersection(rect(x0, y0, x1, y1) if nur is None else nur)
        m.plate('putzglatt', s, 0, 0.0015, farbe, sides=False)


def abplatzer(m: Model, x0, x1, y0, y1, zahl, saat=1, farbe='#cfcabd', gross=0.11, nur=None):
    """Stellen, an denen die Kalkschlämme ab ist"""
    if not m.full:
        return
    rng = np.random.default_rng(saat)
    for _ in range(zahl):
        x, y = rng.uniform(x0, x1), y0 + (y1 - y0) * rng.random() ** 2
        t = np.linspace(0, 2 * np.pi, 13)[:-1]
        r = rng.uniform(0.02, gross) * (1 + 0.45 * rng.normal(0, 1, 12))
        s = Polygon(np.c_[x + r * np.cos(t) * 1.4, y + r * np.sin(t)]).buffer(0).simplify(0.006)
        m.plate('putzglatt', s.intersection(rect(x0, y0, x1, y1) if nur is None else nur), 0, 0.0012, farbe, sides=False)


def staketen(m: Model, punkte, h=1.12, farbe='#b59a70', saat=1, pfosten=2.4, luecken=(), boden=lambda x, z: 0.0, alt=0.0):
    """Staketenzaun aus gehobelten Latten entlang der Punkte (x, z). luecken: Nummern der Felderzüge, die offen bleiben"""
    rng = np.random.default_rng(saat)
    neu, grau = srgb(farbe), srgb('#8a8478')
    for i, (a, b) in enumerate(zip(punkte, punkte[1:])):
        if i in luecken:
            continue
        g = boden((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        with m.facing(a, b) as L:
            if m.lod == 2:
                m.box('holz', (0, g - 0.4, -0.05), (L, g + h, 0.05), farbe)
                continue
            felder = max(1, round(L / pfosten))
            c = neu * (1 - alt) + grau * alt
            for k in range(felder + 1):
                x = L * k / felder
                m.box('holz', (x - 0.055, g - 0.4, -0.13), (x + 0.055, g + h - 0.02, -0.03), c * rng.uniform(0.85, 1.0), bevel=0.012)
            for y in (0.27, h - 0.24):
                m.box('holz', (0, g + y - 0.04, -0.03), (L, g + y + 0.04, 0.0), c * 0.94, bevel=0.006)
            if not m.full:
                # fern: jede dritte Latte, dafür breiter
                n = max(1, round(L / 0.34))
                for k in range(n):
                    x = L * (k + 0.5) / n
                    m.box('holz', (x - 0.055, g + 0.06, 0), (x + 0.055, g + h, 0.02), c, skip='y-')
                continue
            n = max(1, round(L / 0.112))
            for k in range(n):
                x = L * (k + 0.5) / n + rng.normal(0, 0.004)
                t = g + h + rng.normal(0, 0.012)
                f = c * rng.uniform(0.82, 1.16)
                r = 0.021
                w = np.linspace(-np.pi / 2, np.pi / 2, 4)
                prof = [(x + r * np.sin(q), 0.001 + r * 0.95 * np.cos(q)) for q in w]
                lo, hi = g + 0.05 + rng.uniform(0, 0.03), t
                for (xa, za), (xb, zb) in zip(prof, prof[1:]):
                    m.quad('holz', (xa, lo, za), (xb, lo, zb), (xb, hi, zb), (xa, hi, za), f)
                m.quad('holz', (x + r, lo, 0), (x - r, lo, 0), (x - r, hi, 0), (x + r, hi, 0), f * 0.9)
                m.quad('holz', (x - r, hi, 0), (x - r * 0.5, hi, r), (x + r * 0.5, hi, r), (x + r, hi, 0), f * 1.1)


def infotafel(m: Model, x, z, yaw, titel, boden=0.0):
    """Edelstahltafel zwischen zwei verzinkten U-Pfosten, wie vor jedem Haus im Museum"""
    with m.at((x, boden, z), yaw):
        if not m.visible:
            m.box('metall', (-0.33, -0.3, -0.03), (0.33, 1.05, 0.03), '#ffffff')
            return
        for s in (-1, 1):
            m.box('metall', (s * 0.27, -0.3, -0.035), (s * 0.335, 1.05, 0.035), '#8e979c', bevel=0.004)
        m.box('metall', (-0.27, 0.3, -0.006), (0.27, 1.03, 0.006), '#b9b5a8')
        if m.full:
            with m.at((0, 0, 0.007)):
                lettering(m, titel, -0.02, 0.72, 0.034, '#26282a', 0.0008)
                for i in range(2):
                    m.plate('lack', rect(-0.17, 0.655 - i * 0.028, 0.1 - i * 0.05, 0.661 - i * 0.028), 0, 0.0008, '#55585a', sides=False)


def dielenweg(m: Model, a, b, saat=1, breite=0.42, boden=0.03):
    """Bretter, die im Garten zwischen den Beeten liegen"""
    if not m.visible:
        return
    rng = np.random.default_rng(saat)
    with m.facing(a, b) as L:
        x = 0.0
        while x < L - 0.4:
            l = min(rng.uniform(2.6, 3.8), L - x)
            for s in (-1, 1) if m.full else (0,):
                z = s * breite * 0.26 + rng.normal(0, 0.01)
                w = breite * (0.24 if m.full else 0.5)
                m.box('holz', (x + 0.02, boden - 0.05, z - w), (x + l - 0.02, boden + rng.uniform(0, 0.012), z + w), srgb('#a98f68') * rng.uniform(0.75, 1.1), bevel=0.005)
            x += l
