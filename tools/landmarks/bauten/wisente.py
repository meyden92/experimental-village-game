"""Wisente auf der Weide am Haus im Moos: fünf Tiere mit Winterfellresten im Frühjahr, ohne ihre Weide.

Gestalt, Farben und Haltungen nach Fotos von Calistemon (CC BY-SA 4.0, nur angesehen). Wo die Tiere stehen, ist erfunden.
Lokale Achsen wie die Welt: x nach Osten, z nach Süden. Ein Tier schaut in seinen eigenen Achsen nach +x.
"""
import fast_simplification
import numpy as np
from skimage.measure import marching_cubes

from bau import Model, srgb, unit
from ort import Ort
from plastik import ellipsoid, kapsel, weich

IDS = []
NUR_NAH = True
ORT = Ort((3595.0, 890.0), (3597.0, 890.0), -2.9, mitte=(3596.0, 890.0))
HORN, HAUT = '#2b2724', '#171312'
# Fellfarben: Rücken, Flanke, Beine und Bauch, Kopf, Mähnenkamm
FELL = ('#8a7a62', '#61513f', '#362b24', '#231c18', '#705a45')


class Haltung:
    """Wo Kopf und Füße eines Tieres stehen"""

    def __init__(self, scheitel=(2.05, 1.42), stirn=(0.34, -0.94), kopfdreh=0.0, fuesse=((1.27, 0.0), (1.2, 0.0), (0.1, 0.0), (0.02, 0.0)), liegt=False, schwanz=0.0):
        self.c = np.array((*scheitel, 0.0))
        self.f = unit(np.array((*stirn, 0.0)))
        self.n = np.array((-self.f[1], self.f[0], 0.0))
        self.q = np.array((0, 0, 1.0))
        a = np.radians(kopfdreh)
        if a:
            d = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
            drehpunkt = np.array((1.62, 0, 0))
            self.c = d @ (self.c - drehpunkt) + drehpunkt
            self.f, self.n, self.q = d @ self.f, d @ self.n, d @ self.q
        self.fuesse, self.liegt, self.schwanz = fuesse, liegt, schwanz
        self.ab = -0.66 if liegt else 0.0

    def kopf(self, a, b, z=0.0):
        """a entlang der Stirn nach unten, b nach vorn heraus"""
        return self.c + self.f * a + self.n * b + self.q * z

    def feld(self, P):
        d = np.array((0, self.ab, 0))
        e = lambda c, r: ellipsoid(P, np.array(c) + d, r)
        k = lambda a, b, ra, rb: kapsel(P, np.array(a) + d, np.array(b) + d, ra, rb)
        rumpf = [e((0.95, 1.15, 0), (0.64, 0.4, 0.34)), e((0.42, 1.18, 0), (0.42, 0.37, 0.29)), e((1.28, 1.24, 0), (0.42, 0.47, 0.31)),
                 k((0.3, 1.47, 0), (1.12, 1.6, 0), 0.1, 0.12), k((1.12, 1.6, 0), (1.55, 1.52, 0), 0.13, 0.12), e((1.42, 0.98, 0), (0.24, 0.32, 0.23)),
                 e((0.2, 1.2, 0), (0.24, 0.3, 0.22))]
        beine = []
        for i, (x, y) in enumerate(self.fuesse):
            z = 0.16 if i % 2 else -0.16
            if self.liegt:
                s = np.sign(z)
                if i < 2:
                    beine.append(weich([kapsel(P, (1.28, 0.42, z * 1.3), (1.5, 0.14, z * 1.7), 0.15, 0.085), kapsel(P, (1.5, 0.12, z * 1.7), (1.16, 0.07, z * 2.0), 0.07, 0.05)], 0.05))
                else:
                    beine.append(weich([ellipsoid(P, (0.32, 0.36, z * 1.5), (0.36, 0.33, 0.17)), kapsel(P, (0.56, 0.12, z * 2.1), (0.16, 0.08, z * 2.3), 0.085, 0.055), kapsel(P, (0.16, 0.08, z * 2.3), (0.44, 0.05, z * 2.6), 0.055, 0.045)], 0.06))
                continue
            if i < 2:
                knie = np.array((x * 0.62 + 1.24 * 0.38 + 0.03, 0.4 + y * 0.5, z * 0.95))
                teile = [ellipsoid(P, (1.25, 0.98, z * 1.35), (0.21, 0.34, 0.12)), kapsel(P, (1.22, 0.78, z * 1.05), knie, 0.125, 0.07),
                         kapsel(P, knie, (x, 0.13 + y, z * 0.95), 0.068, 0.046), kapsel(P, (x, 0.12 + y, z * 0.95), (x + 0.03, 0.06 + y, z * 0.95), 0.053, 0.062)]
            else:
                sprung = np.array((x * 0.75 - 0.01, 0.5 + y * 0.6, z))
                kniep = np.array((0.34 + x * 0.15, 0.88, z * 1.1))
                teile = [ellipsoid(P, (0.24, 1.08, z * 1.1), (0.24, 0.36, 0.14)), kapsel(P, kniep, sprung, 0.15, 0.068),
                         kapsel(P, sprung, (x + 0.02, 0.13 + y, z), 0.062, 0.044), kapsel(P, (x + 0.02, 0.12 + y, z), (x + 0.05, 0.06 + y, z), 0.05, 0.06)]
            beine.append(weich(teile, 0.05))
        K = self.kopf
        hals = kapsel(P, np.array((1.42, 1.27, 0)) + d, K(0.12, -0.2), 0.34, 0.19)
        kopf = weich([kapsel(P, K(0.06, -0.12), K(0.42, -0.085), 0.155, 0.08), ellipsoid(P, K(0.0, -0.1), (0.15, 0.15, 0.165)), kapsel(P, K(0.2, -0.2), K(0.4, -0.15), 0.105, 0.065),
                      ellipsoid(P, K(0.47, -0.075), (0.066, 0.066, 0.07)), kapsel(P, K(0.17, -0.055, -0.1), K(0.17, -0.055, 0.1), 0.045, 0.045)], 0.05)
        return weich([weich(rumpf, 0.13), *beine, weich([hals, kopf], 0.12)], 0.09)


def fellfarbe(h: Haltung, V, N, ton, rng):
    """Farbe je Punkt: heller Rücken, dunkle Beine, dunkler Kopf, rostiger Kamm; dazu die Flecken im Fellwechsel"""
    ruecken, flanke, bein, kopf, kamm = (srgb(c) * ton for c in FELL)
    y = V[:, 1] - h.ab
    x = V[:, 0]
    st = lambda v, a, b: np.clip((v - a) / (b - a), 0, 1)[:, None] ** 1.0
    w = sum(np.sin(V @ np.array(q) + p) for q, p in (((7.1, 3.3, 5.2), 1), ((-4.7, 9.1, 3.7), 2), ((11.3, -6.1, 8.9), 4), ((3.1, 14.7, -12.1), 0.5))) / 4
    c = bein + (flanke - bein) * st(y + 0.08 * w, 0.62, 1.0)
    oben = st(y + 0.12 * w, 1.12, 1.6) * (0.35 + 0.65 * st(-x, -1.25, -0.35))
    c = c + (ruecken - c) * oben
    c = c + (kamm - c) * st(y + 0.05 * w, 1.52, 1.68) * st(x, 0.7, 1.2) * 0.8
    if h.liegt:
        c = flanke * 0.8 + (ruecken - flanke * 0.8) * st(y + 0.15 * w, 0.75, 1.5)
    # Kopf dunkel, zum Scheitel hin rötlich
    a, b = (V - h.c) @ h.f, (V - h.c) @ h.n
    im = st(a - b * 0.15 + 0.02 * w, 0.0, 0.16) * st(b, -0.42, -0.2)
    c = c * (1 - im) + kopf * im
    c = c * (1 + 0.16 * w[:, None] + rng.normal(0, 0.05, (len(V), 1)))
    return np.clip(c, 0.004, 1)


def fellrichtung(h: Haltung, V, N):
    """Strich des Fells: am Rumpf nach hinten und unten, am Kopf zur Nase"""
    a = np.clip((V - h.c) @ h.f + 0.15, 0, 0.3) / 0.3 * (((V - h.c) @ h.n) > -0.36)
    d = np.array((-0.55, -0.8, 0)) * (1 - a[:, None]) + h.f * a[:, None]
    d = d - np.einsum('ij,ij->i', d, N)[:, None] * N
    return d / np.maximum(np.linalg.norm(d, axis=1), 1e-6)[:, None]


def rohr(m, mat, punkte, radien, farbe, seg):
    """Rohr mit wechselndem Radius, das einer Biegung folgt"""
    P = np.array(punkte, float)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    a = unit(np.cross(T[0], (0, 0, 1.0) if abs(T[0][2]) < 0.8 else (0, 1.0, 0)))
    w = np.linspace(0, 2 * np.pi, seg + 1)
    ringe, N = [], []
    for p, t, r in zip(P, T, radien):
        a = unit(a - (a @ t) * t)
        n = np.outer(np.cos(w), a) + np.outer(np.sin(w), np.cross(t, a))
        ringe.append(p + n * r)
        N.append(n)
    m.grid(mat, np.stack(ringe), np.stack(N), farbe, w * radien[0], np.arange(len(P)) * 0.05)


def tier(m: Model, x, z, yaw, h: Haltung, gross=1.0, ton=1.0, saat=1, y=0.0, horn=1.0):
    lo, hi = np.array((-0.25, -0.02, -0.62)), np.array((max(h.kopf(0.6, 0.1)[0], 2.0) + 0.3, 1.95 + h.ab, 0.62))
    lo[2] = min(lo[2], h.kopf(0.5, 0)[2] - 0.35)
    hi[2] = max(hi[2], h.kopf(0.5, 0)[2] + 0.35)
    rng = np.random.default_rng(saat)
    r = np.radians(yaw)
    achsen = ((np.cos(r), 0, -np.sin(r)), (0, 1, 0), (np.sin(r), 0, np.cos(r)))
    if m.lod == 2:
        with m.at((x, y, z), axes=achsen):
            m.box('stein', (0.05, 0, -0.21 * gross), (1.62 * gross, (1.5 + h.ab) * gross, 0.21 * gross), '#ffffff', skip='y-')
        return
    # Größe über die Punkte, damit die Achsen rechtwinklig bleiben
    s = 0.024 if m.full else 0.07
    n = np.ceil((hi - lo) / s).astype(int) + 1
    g = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * s for i in range(3)], indexing='ij'), -1)
    def feld(P):
        d = h.feld(P)
        # filzige Strähnen an Hals und Schulter
        vorn = np.clip((P[..., 0] - 0.95) / 0.35, 0, 1) * np.clip((P[..., 1] - h.ab - 0.7) / 0.25, 0, 1)
        return d - vorn * 0.011 * np.sin(P[..., 0] * 47 + 3 * np.sin(P[..., 1] * 13)) * np.sin(P[..., 1] * 21 + P[..., 2] * 31) - 0.004 * np.sin(P[..., 0] * 29 + P[..., 2] * 23) * np.sin(P[..., 1] * 31)
    v, f, *_ = marching_cubes(feld(g), 0.0, spacing=(s,) * 3)
    v, f = fast_simplification.simplify((v + lo).astype(np.float32), f.astype(np.int32), 0.8 if m.full else 0.6)
    v = v.astype(float)
    e = s * 0.5
    N = np.stack([feld(v + e * np.eye(3)[i]) - feld(v - e * np.eye(3)[i]) for i in range(3)], -1)
    N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
    a, b, c = (v[f[:, i]] for i in range(3))
    falsch = (np.cross(b - a, c - a) * N[f].sum(1)).sum(1) < 0
    f[falsch] = f[falsch][:, ::-1]
    F = fellfarbe(h, v, N, ton, rng)
    falten = np.clip(feld(v + N * 0.07) / 0.07, 0, 1)
    F *= (0.45 + 0.55 * falten - 0.18 * np.clip(-N[:, 1], 0, 1))[:, None]
    with m.at((x, y, z), axes=achsen):
        q = f.reshape(-1)
        m.tris('putzglatt', v[q] * gross, N[q], np.c_[v[q][:, 0] * 2, v[q][:, 1] * 2], F[q])
        if m.full:
            haare(m, h, feld, v, f, N, ton, rng, gross)
        anbauten(m, h, gross, ton, rng, horn)


def haare(m: Model, h: Haltung, feld, v, f, N, ton, rng, gross):
    """Büschel als schmale Dreiecke entlang des Strichs, lang an Bart, Kehle, Kamm und Vorderbeinen"""
    a, b, c = (v[f[:, i]] for i in range(3))
    A = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    k = 10800
    # vorn und am Kopf dichter
    mitte = (a + b + c) / 3
    gewicht = A * (1 + 1.3 * np.clip((mitte[:, 0] - 0.9) / 0.4, 0, 1) + 1.2 * (np.linalg.norm(mitte - h.kopf(0.22, -0.1), axis=1) < 0.34))
    i = rng.choice(len(f), k, p=gewicht / gewicht.sum())
    u, w = rng.random(k), rng.random(k)
    u, w = np.where(u + w > 1, 1 - u, u), np.where(u + w > 1, 1 - w, w)
    P = a[i] + (b[i] - a[i]) * u[:, None] + (c[i] - a[i]) * w[:, None]
    n = N[f[i]].mean(1)
    n /= np.linalg.norm(n, axis=1)[:, None]
    y = P[:, 1] - h.ab
    ka, kb = (P - h.c) @ h.f, (P - h.c) @ h.n
    im_kopf = (ka > -0.12) & (kb > -0.34)
    gesicht = im_kopf & (ka > 0.12) & (kb > -0.16)
    lang = rng.uniform(0.035, 0.07, k)
    vorn = np.clip((P[:, 0] - 0.95) / 0.4, 0, 1)
    lang += vorn * rng.uniform(0.0, 0.05, k)
    kehle = (P[:, 0] > 1.3) & (n[:, 1] < -0.25) & ~gesicht & (y > 0.5)
    bart = im_kopf & (kb < -0.17) & (ka > 0.18) & (n[:, 1] < 0.3)
    kamm = (y > 1.55) & (P[:, 0] > 0.9)
    schopf = im_kopf & (ka < 0.05)
    lang = np.where(kehle, rng.uniform(0.11, 0.22, k), lang)
    lang = np.where(bart, rng.uniform(0.1, 0.2, k), lang)
    lang = np.where(kamm | schopf, rng.uniform(0.05, 0.1, k), lang)
    lang = np.where(gesicht, rng.uniform(0.022, 0.038, k), lang)
    lang = np.where((y < 0.6) & ~im_kopf & (not h.liegt), rng.uniform(0.02, 0.045, k), lang)
    d = fellrichtung(h, P, n)
    haengt = (kehle | bart)[:, None]
    d = np.where(haengt, d * 0.35 + np.array((0, -1.0, 0)), d) + rng.normal(0, 0.22, (k, 3))
    hoch = np.where(kamm | schopf, 0.7, np.where(haengt[:, 0], 0.1, np.where(gesicht, 0.2, 0.26)))
    d = d + n * hoch[:, None]
    d /= np.linalg.norm(d, axis=1)[:, None]
    q = np.cross(d, n)
    q /= np.maximum(np.linalg.norm(q, axis=1), 1e-6)[:, None]
    breit = np.clip(lang * 0.085, 0.0032, 0.0085)[:, None]
    fuss = P - n * 0.006
    spitze = fuss + d * lang[:, None]
    spitze[:, 1] = np.maximum(spitze[:, 1], 0.02)
    F = fellfarbe(h, P, n, ton, rng) * np.where(lang > 0.08, rng.uniform(0.72, 1.3, k), rng.uniform(0.88, 1.16, k))[:, None]
    L, R = fuss - q * breit, fuss + q * breit
    dreieck = np.stack([L, R, spitze], 1)
    zur = np.einsum('ij,ij->i', np.cross(R - L, spitze - L), n) < 0
    dreieck[zur] = dreieck[zur][:, (1, 0, 2)]
    nn = unit(n + np.array((0, 0.12, 0)))
    # kurzes Fell nur leicht schattiert, sonst wirkt der Rücken gefleckt
    tief = np.where(lang > 0.08, 0.76, 0.95)[:, None]
    fc = np.stack([F * tief, F * tief, F * 1.12], 1)
    beide = haengt[:, 0] | kamm | schopf
    alle = np.concatenate([dreieck, dreieck[beide][:, ::-1]])
    nor = np.concatenate([np.repeat(nn[:, None], 3, 1), np.repeat(nn[beide][:, None], 3, 1)])
    col = np.concatenate([fc, fc[beide][:, ::-1]])
    alle = alle.reshape(-1, 3) * gross
    m.tris('putzglatt', alle, nor.reshape(-1, 3), alle[:, :2] * 2, col.reshape(-1, 3))


def ei(m: Model, mitte, achsen, radien, farbe, mat='putzglatt', seg=14):
    """Ellipsoid mit freien Achsen"""
    w, u = np.meshgrid(np.linspace(0, 2 * np.pi, seg + 1), np.linspace(-np.pi / 2, np.pi / 2, seg // 2 + 2))
    k = np.stack([np.cos(u) * np.cos(w), np.cos(u) * np.sin(w), np.sin(u)], -1)
    A = np.array([unit(a) for a in achsen])
    if np.linalg.det(A) < 0:
        k[..., 1] *= -1
        k = k[:, ::-1]
        w = w[:, ::-1]
    P = np.array(mitte) + (k * radien) @ A
    N = (k / radien) @ A
    N /= np.linalg.norm(N, axis=-1, keepdims=True)
    q = len(P) // 2
    if np.cross(P[q, 1] - P[q, 0], P[q + 1, 0] - P[q, 0]) @ N[q, 0] < 0:
        P, N = P[:, ::-1], N[:, ::-1]
    m.grid(mat, P, N, farbe, np.arange(P.shape[1]) * 0.03, np.arange(P.shape[0]) * 0.03)


def anbauten(m: Model, h: Haltung, g, ton, rng, horn):
    """Hörner, Ohren, Augen, Nase, Hufe und Schwanz"""
    voll = m.full
    dunkel = srgb(FELL[3]) * ton
    for s in (-1, 1):
        t = np.linspace(0, 1, 9 if voll else 4)
        # seitlich heraus, dann nach oben und mit der Spitze nach innen
        P = [h.kopf(0.03 - 0.02 * horn - 0.27 * horn * q ** 1.5, -0.1 + 0.05 * np.sin(q * np.pi), s * (0.12 + horn * (0.17 * np.sin(q * 2.35)))) * g for q in t]
        rohr(m, 'lack', P, [0.036 * g * (1 - q ** 1.8) * (0.7 + 0.3 * horn) + 0.003 for q in t], HORN, 12 if voll else 5)
        # Ohr: flaches Blatt, die dunkle Muschel zeigt nach vorn und unten
        o, e = h.kopf(0.12, -0.18, s * 0.12), h.kopf(0.1, -0.21, s * 0.34)
        d = unit(e - o)
        nach = unit(h.n + h.f * 0.45)
        quer = np.cross(d, nach)
        c = (o * 0.45 + e * 0.55)
        ei(m, c * g, (d, quer, nach), np.array((0.12, 0.062, 0.024)) * g, dunkel * 1.25, seg=12 if voll else 6)
        if voll:
            ei(m, (c + unit(nach) * 0.012 + d * 0.008) * g, (d, quer, nach), np.array((0.095, 0.042, 0.018)) * g, '#17110e', seg=10)
            for i in range(60):
                q = rng.uniform(-0.8, 1.0)
                a = c + d * 0.115 * q + quer * rng.choice((-1, 1)) * 0.058 * np.sqrt(max(0.0, 1 - q * q))
                b = a + d * rng.uniform(0.02, 0.06) + np.array((0, -rng.uniform(0.02, 0.07), 0)) + rng.normal(0, 0.01, 3)
                w = unit(np.cross(b - a, nach)) * 0.0035
                f = dunkel * rng.uniform(0.8, 1.9)
                m.tris('putzglatt', np.array([a - w, a + w, b]) * g, nach, np.zeros((3, 2)), f)
                m.tris('putzglatt', np.array([b, a + w, a - w]) * g, -nach, np.zeros((3, 2)), f)
            # Auge unter dem Wulst, mit dunklem Lid
            auge = h.kopf(0.172, -0.035, s * 0.127)
            aus = unit(h.q * s + h.n * 0.55)
            # bis an die Haut herausrücken
            weg = np.linspace(-0.05, 0.12, 60)
            innen = h.feld(auge + weg[:, None] * aus) < 0
            auge = auge + aus * (weg[np.nonzero(innen)[0][-1]] if innen.any() else 0)
            ei(m, auge * g, (h.f, np.cross(h.f, aus), aus), np.array((0.026, 0.036, 0.018)) * g, '#120d0b', seg=12)
            ei(m, (auge + aus * 0.007) * g, (h.f, np.cross(h.f, aus), aus), np.array((0.014, 0.02, 0.014)) * g, '#0a0706', 'lack', 12)
    if voll:
        # breiter Nasenspiegel mit zwei Nüstern
        nase = h.kopf(0.497, -0.052)
        ei(m, nase * g, (h.f, h.n, h.q), np.array((0.046, 0.05, 0.064)) * g, HAUT, seg=16)
        for s in (-1, 1):
            ei(m, (nase + h.f * 0.026 + h.n * 0.032 + h.q * s * 0.034) * g, (h.f + h.n * 0.3, h.n, h.q), np.array((0.013, 0.014, 0.018)) * g, '#050404', seg=8)
        ei(m, h.kopf(0.47, -0.13) * g, (h.f, h.n, h.q), np.array((0.05, 0.035, 0.05)) * g, HAUT, seg=10)
    if not h.liegt:
        for i, (x, y) in enumerate(h.fuesse):
            z = (0.16 if i % 2 else -0.16) * (0.95 if i < 2 else 1)
            x = x + (0.035 if i < 2 else 0.055)
            for r in (-1, 1) if voll else (0,):
                P = [(x - 0.02, 0.09 + y, z + r * 0.022), (x + 0.02, 0.045 + y, z + r * 0.027), (x + 0.04, 0.0 + y, z + r * 0.03)]
                rohr(m, 'lack', np.array(P) * g, [0.04 * g, 0.043 * g, 0.046 * g], '#1f1a17', 8 if voll else 5)
    # Schwanz mit langer Quaste
    a = np.array((0.0, 1.4 + h.ab, 0))
    hin = np.array((-0.05 - 0.55 * h.schwanz, -0.62 * (1 - 0.6 * h.schwanz), 0.05))
    if h.liegt:
        hin = np.array((-0.12, -0.5, 0.12))
    bogen = lambda q: (a + hin * q + np.array((-0.08 * np.sin(q * np.pi), 0, 0)))
    t = np.linspace(0, 1, 6 if voll else 3)
    rohr(m, 'putzglatt', [bogen(q) * g for q in t], [0.034 * g * (1 - 0.5 * q) for q in t], srgb(FELL[1]) * ton * 0.8, 8 if voll else 4)
    if voll:
        ende = unit(hin + np.array((0, -0.25, 0)))
        for i in range(150):
            q = 0.35 + 0.65 * np.sqrt(rng.random())
            p = bogen(q) + rng.normal(0, 0.012, 3)
            d = unit(ende + rng.normal(0, 0.16, 3))
            e = p + d * rng.uniform(0.12, 0.3)
            e[1] = max(e[1], 0.02)
            n = unit(rng.normal(0, 1, 3) * (1, 0.2, 1))
            w = unit(np.cross(d, n)) * 0.006
            nn = unit(np.cross(w, d))
            c = srgb('#2e2019') * ton * rng.uniform(0.6, 1.8)
            m.tris('putzglatt', np.array([p - w, p + w, e]) * g, nn, np.zeros((3, 2)), c)
            m.tris('putzglatt', np.array([e, p + w, p - w]) * g, -nn, np.zeros((3, 2)), c)


def bauen(m: Model):
    steht = Haltung()
    grast = Haltung((2.27, 0.9), (0.42, -0.9), 0, ((1.42, 0.0), (1.1, 0.0), (0.2, 0.0), (-0.1, 0.0)))
    schaut = Haltung((2.02, 1.5), (0.4, -0.92), 48, ((1.22, 0.0), (1.3, 0.0), (0.05, 0.0), (0.14, 0.0)), schwanz=0.45)
    liegt = Haltung((2.0, 0.86), (0.45, -0.89), -22, liegt=True)
    jung = Haltung((1.98, 1.5), (0.5, -0.87), 25, ((1.3, 0.0), (1.2, 0.0), (0.15, 0.0), (0.0, 0.0)))
    y = 0.0
    tier(m, -2.5, 2.5, 172, steht, 1.04, 0.92, 1, y)
    tier(m, 2.4, -3.2, 25, grast, 0.95, 1.12, 2, y)
    tier(m, 5.6, 3.2, 118, schaut, 0.98, 1.0, 3, y)
    tier(m, -6.6, -2.4, -28, liegt, 0.97, 1.15, 4, y)
    tier(m, 0.2, 5.4, 205, jung, 0.66, 1.3, 5, y, 0.45)
