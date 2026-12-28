"""Hofschild Pferdesport Seitle, Neuburger Straße 29. Name aus Overture Maps; Stelle, Maße und Gestaltung sind angenommen."""
from bau import Model
from geschaeft import mastschild
from ort import Ort

IDS = []
NUR_NAH = True
ORT = Ort((-682.7, -654.3), (-683.7, -655.3), 0.65, mitte=(-683.2, -654.8))


def bauen(m: Model):
    mastschild(m, 0, 0, 90, 1.5, 0.9, 1.9, '#f3ecd8', (('Pferdesport', 0.2), ('Seitle', 0.24), ('Reitzubehör', 0.12)), '#5a3a22', '#6b4a30', 'DejaVu Serif')
