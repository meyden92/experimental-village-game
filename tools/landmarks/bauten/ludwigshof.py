"""Pension Ludwigshof, Hauptstraße 17. Umriss und Dach: LoD2, Dachfarben nach dem Luftbild, Hochbeet aus Holz, Parkplatz und die Werbetafel
an der Zufahrt nach Straßenfotos von 2025. Fassade und Schilder sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening
from kleinladen import *
from ort import Ort

from markt import werbemast

IDS = {'DEBY_LOD2_3961732': 'Pension Ludwigshof'}
ORT = Ort((-175.16, -190.25), (-166.84, -182.23), 0.75)
NUR_NAH = True
WAND, GRUEN = '#efe7d4', '#3d5f45'


def regel(w):
    hoehen = (1.0, 4.0, 6.9) if w.blick in 'vh' else (1.0, 4.0)
    r = [(opening('rect', x, y, 1.15, 1.4), gardine, 0.15) for x in reihe(w, 2.85) for y in hoehen if y < 6 or 2.5 < x < 9]
    if w.blick == 'v':
        r = [q for q in r if q[0].bounds[1] > 3 or not 4.4 < q[0].centroid.x < 7.2] + [(opening('rect', 5.78, 0.03, 1.4, 2.35), tuer('#6a4a38'), 0.25)]
        r = [q for q in r if q[0].bounds[1] > 0.5 or q[0].bounds[0] > 5]
    return r


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#938a7b', '#f8f3e6'):
        return
    if w.blick == 'v':
        vordach(m, 4.7, 6.9, 2.75, 1.2, 0.14, '#d9d3c4', GRUEN)
        schild(m, 2.6, 3.08, 9.0, 3.72, '#f6f0df', 'Pension Ludwigshof', GRUEN, 0.5, 0.06, '#b5a98e', 'DejaVu Serif', 5.0)
        leuchten(m, 4.75, 6.8)


def bauen(m: Model):
    bau = laden('ludwigshof', ORT)
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach('#75645a' if P[:, 0].mean() < 0 else '#a07a6a'))
    schornstein(m, -0.9, -6.4, 8.6, 11.0)
    # Holzeinfassung des Beets an der Straßenkante aus dem Luftbild, bepflanzt wird es vom Spiel
    with m.at((-6.1, 0.42, 7.0), 15.7):
        for x0, z0, x1, z1 in ((-0.1, 0, 8.6, 0.1), (-0.1, -1.6, 0, 0), (8.5, -1.6, 8.6, 0)):
            for k in range(3 if m.full else 1):
                m.box('holz', (x0, k * 0.17, z0), (x1, k * 0.17 + (0.16 if m.full else 0.5), z1), ('#80603f', '#74563a', '#86664a')[k])
        for i in range(6 if m.visible else 0):
            x = i * 1.7
            m.box('holz', (x - 0.05, 0, 0.1), (x + 0.05, 0.55, 0.18), '#65492f')
    # rot-gelbe Werbetafel der Spielothek an der Einfahrt nebenan
    werbemast(m, -16.4, 8.8, 90, 1.7, 1.0, 3.3, '#c3281f', (('SPIELOTHEK', '#f7d02c', 0.2, 2.6), ('geöffnet', '#f7d02c', 0.14, 2.1), ('>', '#f7d02c', 0, 1.55)))
