"""Bauteile für Tankstellen: Zapfsäulen, Inseln, Dächer auf Stützen und Preismasten. Maße in Metern."""
import numpy as np
from shapely.geometry import box as rect

from bau import Model, lettering
from geschaeft import farbe, flaeche


def ziffern(m: Model, text, x, y, h, c='#ffb347', mat='schaufenster', breite=None):
    """leuchtende Ziffern einer Preisanzeige, kleine hochgestellte 9 am Ende"""
    lettering(m, text[:-1], x, y, h, c, 0.002, 'DejaVu Sans Mono', mat=mat, width=breite)
    b = breite or 0.82 * h * len(text[:-1])
    lettering(m, text[-1], x + b / 2 + h * 0.28, y + h * 0.42, h * 0.58, c, 0.002, 'DejaVu Sans Mono', mat=mat)


def zapfsaeule(m: Model, x, z, yaw, c='#f2f1ec', band='#c4232b', sorten=('Diesel', 'Super E10', 'Super'), nummer='1', saat=1):
    """Säule mit Anzeige und Zapfpistolen auf beiden Seiten"""
    r = np.random.default_rng(saat)
    n = len(sorten)
    b = 0.42 + 0.19 * n
    with m.at((x, 0.16, z), yaw):
        if not m.visible:
            m.box('lack', (-b / 2, 0, -0.26), (b / 2, 1.95, 0.26), '#ffffff')
            return
        m.box('lack', (-b / 2, 0.0, -0.25), (b / 2, 1.12, 0.25), '#d4d6d5', bevel=0.012)
        m.box('lack', (-b / 2, 0.0, -0.255), (b / 2, 0.14, 0.255), '#3c3f42')
        m.box('lack', (-b / 2, 1.12, -0.22), (b / 2, 1.78, 0.22), c, bevel=0.012)
        m.box('lack', (-b / 2 - 0.01, 1.78, -0.24), (b / 2 + 0.01, 2.02, 0.24), band, bevel=0.012)
        farben = ('#26282a', '#3f8a46', '#2f6fae', '#c9a227')
        for seite in (0, 180):
            with m.at((0, 0, 0), seite):
                flaeche(m, 'schaufenster', -b / 2 + 0.08, 1.2, b / 2 - 0.08, 1.7, 0.224, '#20262a')
                flaeche(m, 'schaufenster', -b / 2 + 0.14, 1.32, b / 2 - 0.14, 1.64, 0.229, '#8fa095')
                if m.full:
                    with m.at((0, 0, 0.234)):
                        for i, t in enumerate((f'{r.uniform(18, 88):05.2f}', f'{r.uniform(10, 48):05.2f}')):
                            lettering(m, t, 0.05, 1.51 - i * 0.14, 0.085, '#22302b', 0.001, 'DejaVu Sans Mono', mat='schaufenster')
                    with m.at((0, 0, 0.243)):
                        lettering(m, nummer, 0, 1.83, 0.13, '#f4f2ea', 0.002, mat='schaufenster')
                for i in range(n):
                    q = (i - (n - 1) / 2) * 0.21
                    g = farben[i % 4]
                    m.box('lack', (q - 0.085, 0.72, 0.25), (q + 0.085, 1.08, 0.262), '#2b2d2f', skip='z-')
                    if not m.full:
                        continue
                    with m.at((0, 0, 0.253)):
                        lettering(m, sorten[i], q, 0.63, 0.032, '#24272a', 0.001, width=0.15)
                    # Pistole im Halter und Schlauch
                    m.box('lack', (q - 0.03, 0.8, 0.262), (q + 0.03, 1.02, 0.33), g, bevel=0.01)
                    m.tube('stoff', [(q, 0.98, 0.33), (q, 1.0, 0.36), (q, 0.86, 0.38)], 0.022, g, 7)
                    m.tube('metall', [(q, 0.82, 0.3), (q, 0.76, 0.31)], 0.012, '#c3c6c7', 6)
                    ende = np.array((np.sign(q or 1) * (b / 2 + 0.02), 1.06, 0.14))
                    a = np.array((q, 0.86, 0.38))
                    P = []
                    for t in np.linspace(0, 1, 12):
                        p = a + (ende - a) * t
                        p[1] -= (0.62 + 0.05 * i) * 4 * t * (1 - t) * 0.9
                        p[2] += 0.12 * np.sin(np.pi * t)
                        P.append(tuple(p))
                    m.tube('stoff', P, 0.013, '#1f2022', 6)


def tankinsel(m: Model, x, z, yaw, laenge=4.6, breite=1.15, pfosten=True):
    """Betoninsel mit gelben Rammbügeln an beiden Enden, Eimer mit Wischer und Papierspender"""
    with m.at((x, 0, z), yaw):
        m.box('stein', (-laenge / 2, -0.4, -breite / 2), (laenge / 2, 0.16, breite / 2), '#b4b0a7', bevel=0.03)
        for s in (-1, 1):
            q = s * (laenge / 2 - 0.16)
            m.tube('lack', [(q, 0.1, -0.4), (q, 0.8, -0.4), (q, 0.92, -0.3), (q, 0.92, 0.3), (q, 0.8, 0.4), (q, 0.1, 0.4)], 0.038, '#d9b01e', 10)
        if not m.visible:
            return
        q = laenge / 2 - 0.55
        m.tube('lack', [(q, 0.16, 0), (q, 1.35, 0)], 0.03, '#8c9092', 8)
        m.box('lack', (q - 0.13, 1.0, -0.1), (q + 0.13, 1.38, 0.1), '#3a5f94', bevel=0.02)
        m.lathe('lack', [(0.1, 0.45), (0.13, 0.72), (0.12, 0.72), (0.09, 0.47)], (q, 0.1, 0.15), '#2f3234', 12)
        if m.full:
            m.tube('holz', [(q + 0.03, 0.6, 0.15), (q + 0.1, 1.15, 0.2)], 0.012, '#c5a26a', 5)
            flaeche(m, 'stoff', q - 0.07, 1.02, q + 0.07, 1.1, 0.104, '#f4f4f0')


def tankdach(m: Model, x0, x1, z0, z1, y0, y1, stuetzen, c='#dcdcd6', streifen=None, stuetze=(0.5, 0.35), sc='#c9c7bf', licht=(3, 3), blende=0.12):
    """Flachdach auf Stützen, `stuetzen` = Mittelpunkte (x, z), `streifen` = (Farbe, unten, oben) als Band um die Blende"""
    m.box('lack', (x0, y0, z0), (x1, y1, z1), c, bevel=0.015)
    if m.visible:
        m.box('boden', (x0 + 0.12, y1 - 0.02, z0 + 0.12), (x1 - 0.12, y1 + 0.012, z1 - 0.12), '#b9b6ad', skip='y-')
        flaeche_unten(m, x0 + 0.06, z0 + 0.06, x1 - 0.06, z1 - 0.06, y0 - 0.004, '#ecebe5')
        if streifen:
            f, a, b = streifen
            for lo, hi in (((x0 - 0.012, a, z0 - 0.012), (x1 + 0.012, b, z0)), ((x0 - 0.012, a, z1), (x1 + 0.012, b, z1 + 0.012)),
                           ((x0 - 0.012, a, z0), (x0, b, z1)), ((x1, a, z0), (x1 + 0.012, b, z1))):
                m.box('lack', lo, hi, f)
        nx, nz = licht
        for i in range(nx):
            for k in range(nz):
                x, z = x0 + (x1 - x0) * (i + 0.5) / nx, z0 + (z1 - z0) * (k + 0.5) / nz
                m.box('lack', (x - 0.24, y0 - 0.035, z - 0.24), (x + 0.24, y0 - 0.004, z + 0.24), '#9a9c9a', skip='y+')
                flaeche_unten(m, x - 0.2, z - 0.2, x + 0.2, z + 0.2, y0 - 0.04, '#fffdf2', 'schaufenster')
    for x, z in stuetzen:
        b, t = stuetze
        m.box('lack', (x - b / 2, -0.5, z - t / 2), (x + b / 2, y0, z + t / 2), sc, bevel=0.02)
        if m.visible:
            m.box('stein', (x - b / 2 - 0.04, -0.5, z - t / 2 - 0.04), (x + b / 2 + 0.04, 0.28, z + t / 2 + 0.04), '#8e8b84')


def flaeche_unten(m: Model, x0, z0, x1, z1, y, c, mat='putzglatt'):
    m.quad(mat, (x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), c)


def preismast(m: Model, x, z, yaw, kopf, reihen, b=1.7, h=4.6, unten=1.0, grund='#f1f1ec', kopfgrund='#c4232b', kopfschrift='#ffffff',
              neigung=0.0, bein='#9da1a2', fuss=None, ziffer='#ffb347', karten=False):
    """Preisanzeige: oben ein farbiges Feld mit Text (Zeilen in `kopf`), darunter je Reihe Sorte und Preis. Beide Seiten gleich.
    `neigung` legt die Tafel schräg, `fuss` = (Farbe, Zeilen) setzt unten ein weiteres Feld."""
    with m.at((x, 0, z), yaw):
        if not m.visible:
            m.box('lack', (-b / 2, 0, -0.15), (b / 2, h, 0.15), '#ffffff')
            return
        # schräg gestellte Achsen: nach oben wandert die Tafel zur Seite
        with m.at((0, 0, 0), axes=((1, 0, 0), (neigung, 1, 0), (0, 0, 1))):
            for q in (-b / 2 + 0.22, b / 2 - 0.22):
                m.box('metall', (q - 0.08, -0.5, -0.07), (q + 0.08, unten, 0.07), bein)
            m.box('lack', (-b / 2, unten, -0.13), (b / 2, h, 0.13), '#b9bcbb', bevel=0.02, skip='')
            hk = 0.36 * (h - unten) if len(kopf) > 1 else 0.24 * (h - unten)
            hf = 0.2 * (h - unten) if fuss else 0.06
            for seite in (0, 180):
                with m.at((0, 0, 0), axes=((1, 0, 0), (0, 1, 0), (0, 0, 1)) if not seite else ((-1, 0, 0), (0, 1, 0), (0, 0, -1))):
                    flaeche(m, 'schaufenster', -b / 2 + 0.04, unten + 0.04, b / 2 - 0.04, h - 0.04, 0.135, grund)
                    flaeche(m, 'schaufenster', -b / 2 + 0.04, h - hk, b / 2 - 0.04, h - 0.04, 0.14, kopfgrund)
                    with m.at((0, 0, 0.145)):
                        z1 = (hk - 0.04) / len(kopf)
                        for i, t in enumerate(kopf):
                            if m.full:
                                lettering(m, t, 0, h - 0.04 - z1 * (i + 0.76), z1 * 0.5, kopfschrift, 0.002, mat='schaufenster', width=min(b * 0.84, z1 * 0.42 * len(t)))
                    o, u = h - hk - 0.06, unten + hf
                    dy = (o - u) / len(reihen)
                    for i, (sorte, preis) in enumerate(reihen):
                        y = o - dy * (i + 1)
                        flaeche(m, 'schaufenster', -0.06 * b, y + 0.05 * dy, b / 2 - 0.1, y + 0.9 * dy, 0.14, '#121416')
                        if m.full:
                            with m.at((0, 0, 0.145)):
                                lettering(m, sorte, -b * 0.28, y + dy * 0.36, min(0.13, dy * 0.3), '#23272a', 0.002, mat='schaufenster', width=min(b * 0.36, 0.085 * len(sorte)))
                                ziffern(m, preis, b * 0.17, y + dy * 0.24, dy * 0.46, ziffer, breite=b * 0.4)
                    if fuss and m.full:
                        flaeche(m, 'schaufenster', -b / 2 + 0.04, unten + 0.04, b / 2 - 0.04, unten + hf - 0.04, 0.14, fuss[0])
                        with m.at((0, 0, 0.145)):
                            for i, t in enumerate(fuss[1]):
                                lettering(m, t, 0, unten + hf - (hf - 0.06) * (i + 0.8) / len(fuss[1]), min(0.3, (hf / len(fuss[1])) * 0.42), '#ffffff', 0.002, mat='schaufenster', width=min(b * 0.86, 0.2 * len(t)))
                    if karten and m.full:
                        for i, c in enumerate(('#2b4f94', '#c43a2d', '#e7b62c', '#3f7a45', '#24272a')):
                            flaeche(m, 'schaufenster', -b / 2 + 0.12 + i * 0.3, unten + 0.08, -b / 2 + 0.36 + i * 0.3, unten + 0.22, 0.142, c)


def luftstation(m: Model, x, z, yaw):
    """Luft und Wasser, mit aufgerolltem Schlauch"""
    with m.at((x, 0, z), yaw):
        m.box('lack', (-0.2, 0, -0.16), (0.2, 1.45, 0.16), '#dfe1df', bevel=0.02)
        if m.visible:
            m.box('lack', (-0.205, 1.1, -0.165), (0.205, 1.35, 0.165), '#2f6fae')
        if m.full:
            for i in range(3):
                w = np.linspace(-np.pi / 2, 1.5 * np.pi, 18)
                m.tube('stoff', [(0.17 * np.cos(a), 0.68 + 0.17 * np.sin(a), 0.19 + 0.022 * i) for a in w], 0.011, '#26282a', 5)
            with m.at((0, 0, 0.17)):
                lettering(m, 'LUFT', 0, 1.18, 0.1, '#ffffff', 0.002)


def automat(m: Model, x, z, yaw, c='#3d4247', titel='Karte', hoch=1.75):
    """Tankautomat mit Bildschirm und Tastenfeld"""
    with m.at((x, 0, z), yaw):
        m.box('lack', (-0.32, 0, -0.25), (0.32, hoch, 0.25), c, bevel=0.02)
        if m.visible:
            flaeche(m, 'schaufenster', -0.2, 1.2, 0.2, 1.46, 0.255, '#9db7c4')
            flaeche(m, 'lack', -0.16, 0.92, 0.04, 1.12, 0.255, '#c7cacb')
            flaeche(m, 'schaufenster', 0.1, 0.98, 0.22, 1.08, 0.255, '#4fae5e')
        if m.full:
            with m.at((0, 0, 0.256)):
                lettering(m, titel, 0, 1.56, 0.09, '#f2f2ee', 0.002)
