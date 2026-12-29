"""Schild Getränke Glöckl, Hauptstraße 34: grüne Tafel auf zwei gestreiften Stangen am Gehweg, nach Straßenfotos von 2025. Schrift und Maße sind angenommen."""
from bau import Model
from geschaeft import aufsteller, schild
from ort import Ort

IDS = []
NUR_NAH = True
# Tafel quer zur Straße, damit sie aus beiden Fahrtrichtungen lesbar ist
ORT = Ort((-8.6, 5.4), (-7.2, 4.0), 0.55, mitte=(-7.9, 4.7))
GRUEN = '#1f6a3c'


def bauen(m: Model):
    for x in (-1.0, 1.0):
        for i in range(12 if m.full else 1):
            h = 3.0 / (12 if m.full else 1)
            m.tube('lack', [(x, i * h - (0.4 if i == 0 else 0), 0), (x, (i + 1) * h, 0)], 0.04, ('#f4f2ea', GRUEN)[i % 2], 8, caps=i == 11)
    m.box('lack', (-1.1, 1.75, -0.04), (1.1, 2.85, 0.04), '#d9dcd6')
    for s in (0, 180):
        with m.at((0, 0, 0), s):
            schild(m, -1.06, 1.79, 1.06, 2.81, GRUEN, 'Donaumoos\nGetränke\nGlöckl', '#f6f4ea', 0.62, 0.05, GRUEN, breite=1.5)
    aufsteller(m, 1.9, 0.7, 20, (GRUEN, '#f6f4ea'), 411)
