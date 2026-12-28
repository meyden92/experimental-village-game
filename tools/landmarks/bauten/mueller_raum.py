"""Müller, Räume zum Wohlfühlen (Raumausstatter), Neuburger Straße 31. Umriss und Dach: LoD2 (vier fehlende Dachflächen in
daten/mueller-raum.json von Hand ergänzt), Dachfarbe nach dem Luftbild, JOKA-Schild an der
Straße nach Straßenfotos von 2025, Name aus Overture Maps. Schaufenster, Tore und Schriftbild sind angenommen."""
from shapely.geometry import box as rect

from amtlich import daecher_bauen, laden, reihe, waende_bauen
from bau import Model, opening, railing
from kleinladen import *
from ort import Ort

from markt import rolltor, werbemast

IDS = {'DEBY_LOD2_3961931': 'Müller, Räume zum Wohlfühlen'}
ORT = Ort((-718.29, -660.94), (-732.74, -675.03), 0.92)
NUR_NAH = True
WAND, GRUEN, DACH = '#f0ebdf', '#4c6b3a', '#a8644a'


def regel(w):
    L = w.laenge
    if not w.gelaende:
        return []
    if w.blick == 'v' and w.p0[1] > -1:
        if L > 15:
            return [(rect(x, 0.35, x + 3.6, 2.75), schaufenster('#54483e', 3, 2.25, saat=551 + i, plakate=int(i == 0), farben=(GRUEN, '#efe6cf')), 0.18) for i, x in enumerate((0.7, 4.7, 11.8, 15.8))] + \
                [(rect(8.9, 0.04, 11.2, 2.75), schaufenster('#54483e', 2, 2.25, saat=555, art='buero', tuer=1), 0.24)]
        if w.p0[0] < 0:
            return [(rect(1.6, 0.35, 5.6, 2.75), schaufenster('#54483e', 3, 2.25, saat=556), 0.18), (rect(6.4, 0.35, 10.4, 2.75), schaufenster('#54483e', 3, 2.25, saat=557), 0.18), (opening('rect', 6.0, 4.6, 1.4, 1.5), gardine, 0.15)]
        return [(rect(1.2, 0.04, 5.0, 3.2), rolltor('#c8c4b8'), 0.15), (rect(6.6, 0.35, 10.6, 2.75), schaufenster('#54483e', 3, 2.25, saat=558, art='buero'), 0.18), (opening('rect', 6.0, 4.6, 1.4, 1.5), gardine, 0.15)]
    return [(opening('rect', x, 1.3, 1.5, 1.1), gewerbe, 0.14) for x in reihe(w, 4.0)] if L > 10 else []


def zier(m, w, loecher):
    if not sockel(m, w, loecher, '#8f8778', None):
        return
    if w.blick == 'v' and w.laenge > 15:
        schild(m, 4.6, 3.0, 15.6, 3.7, '#f7f3e8', 'Müller · Räume zum Wohlfühlen', GRUEN, 0.46, 0.1, '#b0a68f', breite=9.0)
        leuchten(m, 8.6, 11.5)


def bauen(m: Model):
    bau = laden('mueller-raum', ORT)
    bau.waende = [w for w in bau.waende if w.gelaende]     # Innenwände des LoD2 stehen sonst über das Dach
    waende_bauen(m, bau, lambda w: WAND, regel, zier)
    daecher_bauen(m, bau, lambda haus, P, neigung: ziegeldach(DACH))
    schornstein(m, -14.7, -12.0, 7.0, 9.2)
    schornstein(m, 13.2, -10.5, 5.8, 8.9)
    x, z = ORT.lokal(-703.2, -677.2)
    werbemast(m, x, z, 90, 1.2, 1.3, 2.9, '#f6f4ec', (('JOKA', '#c3281f', 0.34, 2.3), ('Müller', GRUEN, 0.2, 1.75), ('Raumausstattung', GRUEN, 0.1, 1.48)))
    aufsteller(m, 2.9, 1.8, 12, (GRUEN, '#f7f3e8'), 559)
    kuebel(m, -1.6, 0.8, 0, 560, 1.3)
    # Hofschild des Nachbarn Pferdesport Seitle, Neuburger Straße 29, Name aus Overture Maps, Stelle angenommen
    x, z = ORT.lokal(-683.2, -654.8)
    with m.at((x, -0.27, z)):
        mastschild(m, 0, 0, 90, 1.5, 0.9, 1.9, '#f3ecd8', (('Pferdesport', 0.2), ('Seitle', 0.24), ('Reitzubehör', 0.12)), '#5a3a22', '#6b4a30', 'DejaVu Serif')
