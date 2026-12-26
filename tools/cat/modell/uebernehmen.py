"""Übernimmt das gebaute Modell nach public/cat. Aufruf: uebernehmen.py <Bauordner>"""
import shutil, sys
from PIL import Image
src = sys.argv[1]
shutil.copy(f'{src}/katze_roh.glb', 'public/cat/cat.glb')
Image.open(f'{src}/farbe.png').convert('RGB').save('public/cat/coat.webp', quality=90)
Image.open(f'{src}/normal.png').convert('RGB').save('public/cat/normal.webp', quality=90)
Image.open(f'{src}/auge.png').convert('RGB').resize((512, 512), 3).save('public/cat/eye.webp', quality=92)
