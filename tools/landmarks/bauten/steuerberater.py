"""Büroschild an der Hauptstraße 9: weiße Tafel zwischen Steinen nach Straßenfotos von 2025, Name aus Overture Maps. Maße und Gestaltung sind angenommen."""
from bau import Model
from geschaeft import mastschild
from ort import Ort

IDS = []
NUR_NAH = True
ORT = Ort((-258.4, -264.6), (-259.4, -265.6), 0.4, mitte=(-258.9, -265.1))


def bauen(m: Model):
    mastschild(m, 0, 0, 90, 1.5, 0.7, 1.7, '#f6f6f2', (('Seitz und Partner', 0.17), ('Steuerberater', 0.2), ('Hauptstraße 9', 0.12)), '#33475a', '#9aa0a2')
