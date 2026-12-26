"""Materialkacheln der Wahrzeichen: python tools/landmarks/texturen.py

Dächer, Bleche und Putz werden gerechnet, Stein und Holz kommen von Poly Haven (CC0).
Alle Farbkacheln sind auf Helligkeit um 1 normiert, die Farbe selbst steckt in den Eckpunkten der Modelle.
Normalen liegen im OpenGL-Sinn (y nach oben).
"""
import io
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ZIEL = Path(__file__).parents[2] / 'public/landmarks/tex'
N = 1024
rng = np.random.default_rng(7)


def noise(size, cells, octaves=4):
    """kachelbares Rauschen, 0..1"""
    out, amp, total = np.zeros((size, size)), 1.0, 0.0
    for o in range(octaves):
        c = cells * 2**o
        g = rng.random((c, c))
        t = np.arange(size) / size * c
        i = t.astype(int)
        f = t - i
        f = f * f * (3 - 2 * f)
        a, b = g[i % c][:, i % c], g[i % c][:, (i + 1) % c]
        d, e = g[(i + 1) % c][:, i % c], g[(i + 1) % c][:, (i + 1) % c]
        out += amp * ((a * (1 - f) + b * f) * (1 - f)[:, None] + (d * (1 - f) + e * f) * f[:, None])
        total += amp
        amp *= 0.5
    return out / total


def normal(height, meters):
    """Normalenbild aus Höhen in Metern; Zeile 0 ist oben"""
    px = np.array(meters) / height.shape[::-1]
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * px[0])
    dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) / (2 * px[1])
    n = np.stack([-dx, -dy, np.ones_like(dx)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def save(name, albedo, nrm):
    ZIEL.mkdir(parents=True, exist_ok=True)
    Image.fromarray((np.clip(albedo, 0, 1) * 255).round().astype(np.uint8)).save(ZIEL / f'{name}_a.webp', quality=82, method=6)
    Image.fromarray(((nrm * 0.5 + 0.5) * 255).round().astype(np.uint8)).save(ZIEL / f'{name}_n.webp', quality=88, method=6)
    print(name, sum((ZIEL / f'{name}_{s}.webp').stat().st_size for s in 'an') // 1024, 'KB')


def coords(w, h):
    x = (np.arange(N) + 0.5) / N * w
    y = (1 - (np.arange(N) + 0.5) / N) * h
    return np.meshgrid(x, y)


def finish(shade, tone, dirt=0.35):
    """Grauwert -> Farbe mit leichtem Farbstich je Ziegel"""
    moss = np.clip(noise(N, 6, 5) * 2.2 - 1.25, 0, 1) * dirt
    fine = 0.92 + 0.16 * noise(N, 64, 3)
    v = shade * fine * (1 - 0.45 * moss)
    a = np.stack([v * (1 + 0.02 * tone), v, v * (1 - 0.03 * tone)], -1)
    a = a * (1 - 0.35 * moss[..., None]) + np.array([0.5, 0.5, 0.42]) * 0.35 * moss[..., None]
    return a * 0.8


def biber():
    """Biberschwanz-Doppeldeckung: 18 cm breit, 16 cm sichtbar. Kachel 1,44 x 1,28 m"""
    W, H, w, h, t = 1.44, 1.28, 0.18, 0.16, 0.014
    x, y = coords(W, H)
    cols, rows = 8, 8
    best = np.full((N, N), -1e9)
    height, ident, edge = np.zeros((N, N)), np.zeros((N, N), int), np.zeros((N, N))
    for k in range(-1, rows + 2):
        off = (k % 2) * w / 2
        u = (x - off) / w
        c = np.floor(u).astype(int)
        lx = (u - c - 0.5) * w
        # Segmentschnitt: Unterkante am Rand 3,2 cm höher als in der Mitte
        unten = k * h + 0.032 * (np.abs(lx) / (w / 2)) ** 2.3
        inside = (y >= unten) & (np.abs(lx) < w / 2 - 0.0012)
        top = inside & (k > best)
        d = np.minimum(y - unten, w / 2 - np.abs(lx))
        height[top] = (t * (1 - (y - k * h) / (3 * h)) - 0.0025 * np.exp(-d / 0.003))[top]
        edge[top] = d[top]
        ident[top] = ((k % rows) * cols + (c % cols))[top]
        best[top] = k
    height[best < -1e8] = 0
    v = rng.normal(0, 1, rows * cols)
    tone = rng.normal(0, 1, rows * cols)
    # Schatten unter der Kante der darüberliegenden Reihe
    unter = np.zeros((N, N))
    for s in range(1, 9):
        unter = np.maximum(unter, (np.roll(height, s, 0) - height > 0.004) * (1 - s / 9))
    shade = (1 + 0.09 * v[ident]) * (1 - 0.5 * unter) * (0.72 + 0.28 * np.clip(edge / 0.004, 0, 1))
    save('biber', finish(shade, tone[ident]), normal(height + 0.0006 * noise(N, 64, 3), (W, H)))


def pfanne():
    """Falz- und Betonpfanne: 30 x 34 cm. Kachel 2,4 x 2,72 m"""
    W, H, w, h = 2.4, 2.72, 0.30, 0.34
    x, y = coords(W, H)
    c, r = np.floor(x / w).astype(int), np.floor(y / h).astype(int)
    fx, fy = x / w - c, y / h - r
    profil = 0.034 * np.exp(-(((fx - 0.2) / 0.13) ** 2)) + 0.022 * np.exp(-(((fx - 0.86) / 0.1) ** 2)) - 0.006 * np.exp(-(((fx - 0.53) / 0.2) ** 2))
    height = profil + 0.02 * (1 - fy) - 0.004 * np.exp(-fy * h / 0.004)
    fuge = np.exp(-(((fx - 0.02) * w / 0.004) ** 2))
    height -= 0.006 * fuge
    ident = (r % 8) * 8 + c % 8
    v, tone = rng.normal(0, 1, 64), rng.normal(0, 1, 64)
    oben = np.clip((fy - 0.88) / 0.12, 0, 1)
    shade = (1 + 0.06 * v[ident]) * (1 - 0.5 * oben) * (1 - 0.4 * fuge) * (0.88 + 0.12 * np.clip(profil / 0.02, 0, 1))
    save('pfanne', finish(shade, tone[ident], 0.45), normal(height + 0.0007 * noise(N, 64, 3), (W, H)))


def trapez():
    """Trapezblech, Rippen alle 20 cm in Gefällerichtung. Kachel 2 x 2 m"""
    x, _ = coords(2.0, 2.0)
    f = (x / 0.2) % 1
    flanke = np.clip(np.minimum((f - 0.1) / 0.1, (0.55 - f) / 0.1), 0, 1)
    v = (0.97 + 0.06 * noise(N, 4, 4)) * (0.86 + 0.14 * flanke)
    streifen = noise(N, 32, 2).mean(0, keepdims=True)
    v = v * (0.94 + 0.12 * streifen)
    save('trapez', np.repeat((v * 0.8)[..., None], 3, -1), normal(0.03 * flanke, (2.0, 2.0)))


def putz():
    """Rauputz mit Körnung und leichten Kellenspuren. Kachel 2 x 2 m"""
    korn = np.asarray(Image.fromarray((np.tile(rng.random((N, N)), (3, 3)) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.6)), float)[N:2 * N, N:2 * N] / 255
    korn = np.clip((korn - korn.mean()) / korn.std() * 0.25 + 0.5, 0, 1)
    wellen = noise(N, 8, 4)
    height = 0.0016 * korn + 0.004 * wellen
    v = (0.93 + 0.14 * noise(N, 3, 5)) * (0.9 + 0.12 * korn)
    save('putz', np.repeat((v * 0.8)[..., None], 3, -1), normal(height, (2.0, 2.0)))


def polyhaven(name, quelle, res='1k'):
    def lade(kind):
        url = f'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/{res}/{quelle}/{quelle}_{kind}_{res}.jpg'
        req = urllib.request.Request(url, headers={'User-Agent': 'asset-build'})
        return np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(req).read())).convert('RGB'), float) / 255

    a = lade('diff')
    lin = a**2.2
    # großflächige Helligkeit abziehen, damit sich die Kachel nicht verrät
    grob = np.asarray(Image.fromarray((np.tile(lin.mean(-1), (3, 3)) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(160)), float)[N:2 * N, N:2 * N] / 255
    lin = lin / np.maximum(grob, 0.02)[..., None]
    lin = lin / lin.mean((0, 1))
    grau = lin.mean(-1, keepdims=True)
    lin = (grau * 0.75 + lin * 0.25) * 0.6
    n = lade('nor_gl') * 2 - 1
    save(name, np.clip(lin, 0, 1) ** (1 / 2.2), n / np.linalg.norm(n, axis=-1, keepdims=True))


if __name__ == '__main__':
    biber()
    pfanne()
    trapez()
    putz()
    polyhaven('stein', 'concrete_floor_worn_001')
    polyhaven('holz', 'wood_planks_grey')
