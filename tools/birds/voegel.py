"""Baut Haussperling (Männchen, Weibchen) und Amsel: python3 tools/birds/voegel.py public/birds [voegel.blend]

Braucht das Paket bpy (pip install bpy numpy scikit-image). Maße in Zentimetern für den Sperling, 14,5 cm lang,
Spannweite 23 cm; die Amsel entsteht aus denselben Formen mit eigenen Maßen, 25 cm lang, Spannweite 36 cm.
Achsen beim Modellieren wie im Spiel: x links, y oben, z vorn. Der Vogel steht, der Rumpf zeigt schräg nach oben.
Angelegte und ausgebreitete Flügel sind getrennte Teile an eigenen Knochen; das Spiel blendet mit deren Größe um.
"""
import sys

import bpy
import bmesh  # erst nach bpy zu finden
import numpy as np
from skimage.measure import marching_cubes

OUT = sys.argv[1]
BLEND = sys.argv[2] if len(sys.argv) > 2 else None
A = np.array
bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(h):
    c = A([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def step(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * np.asarray(t)[..., None]


# ---------------------------------------------------------------- Form
def tilt(angle):
    """Achsen eines um x gekippten Körpers: seitlich, oben, vorn"""
    c, s = np.cos(angle), np.sin(angle)
    return A([[1, 0, 0], [0, c, -s], [0, s, c]])


def ellipsoid(p, c, r, axes=np.eye(3)):
    q = ((p - A(c)) @ axes.T) / A(r)
    k = np.linalg.norm(q, axis=-1)
    return (k - 1) * min(r)


def capsule(p, a, b, ra, rb):
    a, b = A(a, float), A(b, float)
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[..., None] * ab), axis=-1) - (ra + (rb - ra) * t)


def melt(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


LEAN = tilt(np.radians(32))
RUMP = A([0, 4.5, -2.7])
SHOULDER = A([1.35, 7.5, 1.9])

SPECIES = {
    'spatz': dict(scale=1.0, bill=1.15, thick=0.52, tail=5.4, leg=0.74, head=1.0, chord=5.0, span=11.0),
    'spaetzin': dict(scale=1.0, bill=1.12, thick=0.5, tail=5.4, leg=0.74, head=0.97, chord=5.0, span=11.0),
    # Größere Art: alles in Sperlingsmaßen, am Ende mal 1,62
    'amsel': dict(scale=1.62, bill=1.95, thick=0.33, tail=6.6, leg=0.98, head=0.84, chord=4.8, span=10.6),
}


def build(name):
    k = SPECIES[name]
    rnd = np.random.default_rng(3)
    lift = (k['leg'] - 1) * 4.2
    up = A([0, lift, 0])
    r = k['head']
    H = A([0, 9.35, 3.15])

    def trunk(p):
        d = ellipsoid(p, (0, 6.15, 0.35), (2.05, 2.15, 3.75), LEAN)
        d = melt(d, ellipsoid(p, (0, 6.5, 1.75), (1.9, 1.95, 2.1), LEAN), 0.8)
        d = melt(d, capsule(p, (0, 7.6, 2.0), H, 1.5 * r, 1.25 * r), 0.9)
        return melt(d, capsule(p, (0, 5.2, -2.0), (0, 4.2, -4.0), 1.15, 0.5), 1.2)

    def skull(p):
        d = ellipsoid(p, H, (1.32 * r, 1.36 * r, 1.55 * r))
        cheek = np.minimum(ellipsoid(p, H + A([0.5, -0.35, 0.35]) * r, (0.85 * r, 0.8 * r, 0.95 * r)), ellipsoid(p, H + A([-0.5, -0.35, 0.35]) * r, (0.85 * r, 0.8 * r, 0.95 * r)))
        return melt(d, cheek, 0.4)

    root = H + A([0, -0.12, 1.25]) * r

    def bill(p):
        q = p - root
        t = np.clip(q[..., 2] / k['bill'], -0.4, 1)
        # Oben gewölbt, unten fast gerade
        wide = k['thick'] * np.maximum(1 - np.maximum(t, 0), 0.0) ** 0.8 + 0.035
        y = q[..., 1] + 0.16 * np.maximum(t, 0) ** 2
        d = np.sqrt((q[..., 0] / 0.82) ** 2 + (y / 1.0) ** 2) - wide
        return np.maximum(d * 0.8, np.maximum(q[..., 2] - k['bill'], -q[..., 2] - 0.5))

    def fold(p, s):
        """Angelegter Flügel: flache Schale von der Schulter bis über den Bürzel"""
        axes = tilt(np.radians(24))
        turn = np.radians(9 * s)
        yaw = A([[np.cos(turn), 0, -np.sin(turn)], [0, 1, 0], [np.sin(turn), 0, np.cos(turn)]])
        d = ellipsoid(p, (1.72 * s, 6.55, -0.35), (0.42, 1.55, 3.6), axes @ yaw)
        return melt(d, ellipsoid(p, (1.15 * s, 4.95, -3.3), (0.26, 0.55, 2.4), axes @ yaw), 0.6)

    def thigh(p, s):
        return melt(ellipsoid(p, (1.0 * s, 4.55, 0.35), (0.75, 1.15, 0.95)), capsule(p, (1.0 * s, 4.0, 0.3), (1.0 * s, 2.45, -0.3), 0.42, 0.2), 0.3)

    pieces = []

    def shell(field, lo, hi, pitch, paint, weigh, cut=None):
        axes = [np.arange(a, b, pitch) for a, b in zip(lo, hi)]
        grid = np.stack(np.meshgrid(*axes, indexing='ij'), -1)
        v, f, _, _ = marching_cubes(field(grid), 0, spacing=(pitch,) * 3)
        v += A(lo)
        # Auf die Fläche ziehen und Normalen aus dem Feld nehmen
        g = np.stack([field(v + A(d) * 0.03) - field(v - A(d) * 0.03) for d in np.eye(3)], -1)
        n = g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)
        if np.einsum('ij,ij->i', v[f[:, 0]], np.cross(v[f[:, 1]], v[f[:, 2]])).sum() < 0:
            f = f[:, ::-1]
        pieces.append((v, f, n, paint(v, n), weigh(v)))

    BONES = {
        'root': ((0, 4.4, 0.2), None), 'body': ((0, 4.8, 0.2), 'root'), 'neck': ((0, 7.7, 2.1), 'body'), 'head': (tuple(H + A([0, -0.4, -0.3])), 'neck'),
        'tail': ((0, 4.6, -3.3), 'body'),
        'legL': ((1.0, 4.4, 0.3), 'root'), 'legR': ((-1.0, 4.4, 0.3), 'root'),
        'footL': ((1.0, 2.35, -0.35), 'legL'), 'footR': ((-1.0, 2.35, -0.35), 'legR'),
        'foldL': ((1.5, 7.3, 1.9), 'body'), 'foldR': ((-1.5, 7.3, 1.9), 'body'),
        'wingL': (tuple(SHOULDER), 'body'), 'wingR': (tuple(SHOULDER * A([-1, 1, 1])), 'body'),
        'handL': (tuple(SHOULDER + A([k['span'] * 0.42, 0, 0.5])), 'wingL'), 'handR': (tuple(SHOULDER * A([-1, 1, 1]) + A([-k['span'] * 0.42, 0, 0.5])), 'wingR'),
    }
    names = list(BONES)

    def only(bone):
        def weigh(v):
            w = np.zeros((len(v), len(names)))
            w[:, names.index(bone)] = 1
            return w
        return weigh

    def soft(v):
        w = np.zeros((len(v), len(names)))
        d = np.stack([ellipsoid(v, (0, 6.0, 0), (2.2, 2.2, 3.4), LEAN) + 0.4, capsule(v, (0, 7.7, 2.1), H - A([0, 0.7, 0.2]), 0.9, 0.9), np.minimum(skull(v), bill(v))], -1)
        e = np.exp(-((np.maximum(d, -0.3) + 0.3) / 0.55) ** 2) + 1e-9
        e /= e.sum(1, keepdims=True)
        for i, b in enumerate(('body', 'neck', 'head')):
            w[:, names.index(b)] = e[:, i]
        return w

    # ------------------------------------------------------------ Farben
    C = {c: srgb(h) for c, h in dict(
        crown='#6c675f', nape='#573a2a', cheek='#a9a396', bib='#17130f', belly='#9b9385', back='#665039', streak='#1d150f', rump='#77716a',
        bar='#d8d0c0', edge='#7a634c', quill='#2f2620', leg='#a5745e', bill='#221d1a',
        brow='#b59b76', dun='#7b6247', pale='#a3937c', dunbill='#9c7a55',
        black='#0e0d0d', sheen='#1d1b1e', gold='#d98a12', horn='#3a2a20').items()}

    def noise(p, f, seed):
        """Weiches Rauschen aus ein paar schrägen Wellen"""
        g = np.random.default_rng(seed)
        out = 0
        for _ in range(5):
            d = g.normal(size=3)
            out = out + np.sin(p @ (d / np.linalg.norm(d)) * f * g.uniform(0.7, 1.4) + g.uniform(0, 6))
        return out / 5

    def scales(p, size, seed=0):
        """Schuppenmuster der Federn, 0 in der Mitte, 1 am Rand. Reihen quer zum Körper"""
        along = p @ LEAN[2]
        a = np.arctan2(p[..., 0], (p - A([0, 6.2, 0.3])) @ LEAN[1])
        row = np.floor(along / size)
        u = a * 2.2 / size + 0.5 * (row % 2)
        fu, fv = u - np.floor(u) - 0.5, along / size - row
        return step(np.sqrt((fu * 1.7) ** 2 + (1 - fv) ** 2 * 0.9), 0.55, 1.0)

    def plumage(p, n):
        back = step(n @ LEAN[1], 0.0, 0.55)
        q = (p - H) / r
        on_head = step(q[:, 1] * 0.8 + q[:, 2] * 0.35, -1.5, -0.9) * step(q[:, 2], -1.9, -1.2)
        if name == 'amsel':
            c = mix(C['black'], C['sheen'], 0.5 + 0.5 * noise(p, 2.2, 1))
            return c
        lines = step(np.sin(p[:, 0] * 6.5 + 0.35 * noise(p, 1.5, 4)) + 0.3 * noise(p, 5, 2), 0.25, 0.7)
        if name == 'spatz':
            c = mix(C['belly'], mix(C['back'], C['streak'], lines), back)
            rump = step(-(p @ LEAN[2]), -2.4, -1.0) * back
            c = mix(c, C['rump'], rump)
            crown = step(q[:, 1], 0.42, 0.62) * step(-np.abs(q[:, 0]), -0.95, -0.62)
            side = step(q[:, 1], -0.15, 0.25) * step(-q[:, 2], -0.55, -0.1)
            # Kastanienbraun vom Auge bis in den Nacken, Scheitel grau, Wange hell, Latz schwarz
            h = mix(C['cheek'], C['nape'], np.clip(side + step(-q[:, 2], 0.5, 0.95), 0, 1))
            h = mix(h, C['crown'], crown * step(q[:, 2], -1.25, -0.8))
            mask = step(-np.hypot((q[:, 1] - 0.1) * 1.5, (q[:, 2] - 1.05) * 0.62), -0.3, -0.14)
            h = mix(h, C['bib'], mask)
            c = mix(c, h, on_head)
            chest = np.hypot(p[:, 0] / (0.75 + 0.35 * step(-p[:, 1], -8.2, -7.0)), 0)
            bib = step(-chest, -1.15, -0.8) * step(p[:, 1], 6.7, 7.3) * step(-p[:, 1], -9.15, -8.85) * step(n[:, 2], 0.0, 0.35)
            c = mix(c, C['bib'], np.clip(bib * 1.25 + 0.1 * noise(p, 6, 8) * bib, 0, 1))
        else:
            c = mix(C['pale'], mix(C['dun'], C['streak'], lines * 0.8), back)
            h = mix(C['pale'], C['dun'], step(q[:, 1], 0.1, 0.5) + step(-q[:, 2], 0.4, 1.0))
            brow = step(-np.abs(q[:, 1] - 0.42 - 0.1 * q[:, 2]), -0.24, -0.1) * step(np.abs(q[:, 0]), 0.45, 0.75) * step(-q[:, 2], -0.8, -0.4)
            h = mix(h, C['brow'], brow)
            c = mix(c, h, on_head)
        return c * (1.03 - 0.1 * scales(p, 0.5) * (1 - on_head * 0.8))[:, None] * (1 + 0.06 * noise(p, 9, 5))[:, None]

    def skin(p, n):
        c = plumage(p, n)
        beak = {'spatz': C['bill'], 'spaetzin': C['dunbill'], 'amsel': C['gold']}[name]
        on = step(-(bill(p) - skull(p)), -0.02, 0.06) * step(p[:, 2] - root[2], -0.12, 0.05)
        q = p - root
        gape = step(-np.abs(q[:, 1] + 0.1 + 0.05 * q[:, 2]), -0.07, -0.02)
        return mix(c, beak * (1 - 0.55 * gape[:, None]), on)

    shell(lambda p: np.minimum(melt(trunk(p), skull(p), 0.55), bill(p)), (-2.6, 3.0, -5.0), (2.6, 11.2, 6.7), 0.19, skin, soft)

    def flakes(count):
        """Deckfedern: kleine Rauten, die zum Schwanz hin übereinander liegen und den Umriss auflösen"""
        v, f, _, _, _ = pieces[0]
        tri = v[f]
        area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
        pick = rnd.choice(len(f), count, p=area / area.sum())
        root_ = (tri[pick] * rnd.dirichlet((1, 1, 1), count)[..., None]).sum(1)
        root_ = root_[(bill(root_) - skull(root_)) > 0.12]
        eyes = np.minimum(*(np.linalg.norm(root_ - H - A([1.03 * s, 0.2, 0.68]) * r, axis=1) for s in (1, -1)))
        root_ = root_[eyes > 0.38]
        field = lambda p: melt(trunk(p), skull(p), 0.55)
        n = np.stack([field(root_ + A(d) * 0.03) - field(root_ - A(d) * 0.03) for d in np.eye(3)], -1)
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        flow = -LEAN[2] + A([0, -0.15, 0])
        flow = flow - n * (n @ flow)[:, None] + rnd.normal(0, 0.09, root_.shape)
        flow /= np.linalg.norm(flow, axis=1, keepdims=True)
        head = step(-np.linalg.norm(root_ - H, axis=1), -2.2 * r, -1.5 * r)
        size = (0.95 - 0.55 * head) * rnd.uniform(0.75, 1.2, len(root_))
        side = np.cross(flow, n) * (size * 0.3)[:, None]
        size = size[:, None]
        rise = rnd.uniform(0.05, 0.12, (len(root_), 1))
        quad = np.stack([root_ - n * 0.03, root_ + flow * size * 0.6 + side + n * size * rise, root_ + flow * size * 0.6 - side + n * size * rise, root_ + flow * size + n * size * rise * 1.1], 1)
        k_ = np.arange(len(root_))[:, None] * 4
        tone = plumage(root_, n) * rnd.uniform(0.86, 1.14, (len(root_), 1))
        tones = np.stack([tone * 0.78, tone, tone, tone * (1.14 if name != 'amsel' else 1.35)], 1)
        w = np.repeat(soft(root_), 4, 0)
        faces = np.concatenate([k_ + A([[0, 1, 2]]), k_ + A([[1, 3, 2]])])
        v4 = quad.reshape(-1, 3)
        g = np.cross(v4[faces[:, 1]] - v4[faces[:, 0]], v4[faces[:, 2]] - v4[faces[:, 0]])
        n4 = np.repeat(n, 4, 0)
        turned = np.einsum('ij,ij->i', g, n4[faces[:, 0]]) < 0
        faces[turned] = faces[turned][:, ::-1]
        pieces.append((v4, faces, n4, tones.reshape(-1, 3), w))

    FLAKES = len(pieces)
    flakes(4200)

    def folded(s):
        def paint(p, n):
            if name == 'amsel':
                return np.tile(C['black'], (len(p), 1))
            along = (p - A([1.72 * s, 6.55, -0.35])) @ tilt(np.radians(24))[2]
            top, cov = (C['nape'], C['back']) if name == 'spatz' else (C['dun'], C['dun'])
            c = mix(C['quill'] * 0.8, cov * 0.8, step(along, -1.6, 0.4))
            return mix(c, top, step(along, 0.8, 1.7)) * rnd.uniform(0.85, 1.1, (len(p), 1))
        return paint

    for side, s in (('L', 1), ('R', -1)):
        shell(lambda p, s=s: fold(p, s), sorted_lo(s), sorted_hi(s), 0.19, folded(s), only('fold' + side))
        shell(lambda p, s=s: thigh(p, s), (min(0.0, 2.2 * s), 2.1, -1.2), (max(0.0, 2.2 * s), 6.1, 1.7), 0.22,
              lambda p, n: mix(plumage(p, n * A([1, -1, 1])) if name != 'amsel' else plumage(p, n), C['belly'] if name == 'spatz' else C['pale'], 0.8 if name != 'amsel' else 0.0), only('leg' + side))

    # ------------------------------------------------------------ Beine und Zehen
    def tube(a, b, ra, rb, tone, bone, sides=7):
        a, b = A(a, float), A(b, float)
        d = (b - a) / np.linalg.norm(b - a)
        u = np.cross(d, [1.0, 0.1, 0]); u /= np.linalg.norm(u)
        w = np.cross(d, u)
        t = np.linspace(0, 2 * np.pi, sides, endpoint=False)
        ring = np.outer(np.cos(t), u) + np.outer(np.sin(t), w)
        v = np.concatenate([a + ring * ra, b + ring * rb, [b + d * rb]])
        f = []
        for i in range(sides):
            j = (i + 1) % sides
            f += [(i, j, i + sides), (j, j + sides, i + sides), (i + sides, j + sides, 2 * sides)]
        n = np.concatenate([ring, ring, [d]])
        f = A(f)
        if np.einsum('ij,ij->i', np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]), n[f[:, 0]]).sum() < 0:
            f = f[:, ::-1]
        pieces.append((v, f, n, np.tile(tone, (len(v), 1)) * rnd.uniform(0.85, 1.1, (len(v), 1)), only(bone)(v)))

    leg = C['horn'] if name == 'amsel' else C['leg']
    thin = 0.85 if name == 'amsel' else 1.0
    for side, s in (('L', 1), ('R', -1)):
        # Der Lauf reicht bei der hochbeinigen Amsel tiefer; am Ende steht sie wieder auf null.
        foot = A([1.05 * s, 0.14 - lift, 0.35])
        tube((1.0 * s, 2.5, -0.35), foot, 0.17 * thin, 0.13 * thin, leg, 'foot' + side)
        for turn, long in ((-22, 1.25), (3, 1.55), (28, 1.2), (180, 1.05)):
            a = np.radians(turn * s)
            tip = foot + A([np.sin(a) * long, -0.03, np.cos(a) * long])
            tube(foot, tip, 0.12 * thin, 0.075 * thin, leg, 'foot' + side, 6)
            tube(tip, tip + A([np.sin(a) * 0.3, -0.05, np.cos(a) * 0.3]), 0.06 * thin, 0.012, C['quill'], 'foot' + side, 5)

    # ------------------------------------------------------------ Federn: gewölbte Streifen, beidseitig
    def feather(a, b, width, tone, edge, weigh, up_axis, bow=0.0, tipround=0.75, barb=0.0):
        a, b = A(a, float), A(b, float)
        rows, cols = 6, 3
        d = b - a
        long = np.linalg.norm(d); d = d / long
        side = np.cross(up_axis, d); side /= np.linalg.norm(side)
        lift_ = np.cross(d, side)
        v, c = [], []
        for i in range(rows):
            t = i / (rows - 1)
            half = width * 0.5 * (0.55 + 0.45 * step(A(t), 0.0, 0.35)) * (1 - step(A(t), tipround, 1.02) * 0.82)
            for j in range(cols):
                x = j / (cols - 1) * 2 - 1
                v.append(a + d * long * t + side * half * x + lift_ * (bow * np.sin(np.pi * t) - 0.12 * width * x * x))
                shade = mix(tone, edge, step(A(abs(x)), 0.45, 0.95))
                c.append(shade * (0.8 if j == 1 else 1.0) * (1 - barb * (i % 2)))
        v, c = A(v), A(c)
        f = []
        for i in range(rows - 1):
            for j in range(cols - 1):
                q = i * cols + j
                f += [(q, q + cols, q + 1), (q + 1, q + cols, q + cols + 1)]
        f = A(f)
        n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]).mean(0)
        if n @ A(up_axis) < 0:
            f = f[:, ::-1]; n = -n
        n = np.tile(n / np.linalg.norm(n), (len(v), 1))
        w = weigh(v)
        gap = n * 0.012
        pieces.append((v + gap, f, n, c, w))
        pieces.append((v - gap, f[:, ::-1], -n, c * 1.15 + 0.01, w))

    # Schwanz: zwölf Federn, leicht gefächert und überlappend
    drop = np.radians(-24 if name != 'amsel' else -14)
    for i in range(12):
        x = (i - 5.5) / 5.5
        fan = x * np.radians(9)
        a = A([x * 0.35, 4.55 + 0.05 * (1 - abs(x)), -3.2])
        long = k['tail'] * (1 - (0.05 if name != 'amsel' else 0.07) * (1 - abs(x) * (1 if name != 'amsel' else -1)))
        b = a + long * A([np.sin(fan), np.sin(drop) * 1.0, -np.cos(drop) * np.cos(fan)])
        tone, edge = (C['black'], C['sheen'] * 1.6) if name == 'amsel' else (C['quill'], C['dun'])
        feather(a, b, 1.0 if name != 'amsel' else 1.15, tone, edge, only('tail'), A([x * 0.12, 1, 0]), bow=0.12)

    # Angelegter Flügel: Schwingen und drei Reihen Decken, wie Dachziegel übereinander
    lay = tilt(np.radians(24))
    dark, edge, cov, top = {'spatz': (C['quill'], C['edge'], C['back'], C['nape']), 'spaetzin': (C['quill'], C['dun'] * 1.25, C['dun'], C['dun']),
                            'amsel': (C['black'], C['sheen'] * 1.9, C['sheen'], C['sheen'])}[name]
    for side, s in (('L', 1), ('R', -1)):
        def on(along, across, out):
            """Punkt auf der Flügelschale: längs nach vorn, quer nach oben, `out` darüber"""
            q = A([1.72 * s, 6.55, -0.35]) + lay[2] * along + lay[1] * across
            for _ in range(12):
                d = float(fold(q[None], s)[0]) - out
                q = q + A([s * -d, 0, 0]) * 0.8
            return A([np.clip(q[0] * s, 0.35 + out, 2.3) * s, q[1], q[2]])
        put = only('fold' + side)
        def plume(a0, c0, a1, c1, out, width, tone, rim, tipround=0.7):
            a, b = on(a0, c0, out), on(a1, c1, out + 0.05)
            m = on((a0 + a1) / 2, (c0 + c1) / 2, out + 0.03)
            axis = A([s, 0.35, 0.1])
            axis = axis / np.linalg.norm(axis)
            feather(a, b, width, tone, rim, put, axis, bow=float((m - (a + b) / 2) @ axis), tipround=tipround)
        for i in range(6):  # Handschwingen, reichen bis über den Bürzel
            plume(-1.2 - 0.2 * i, -0.75 + 0.1 * i, -5.7 + 0.42 * i, -0.62 + 0.17 * i, 0.04 + 0.025 * i, 0.62, dark, edge)
        for i in range(6):  # Armschwingen und Schirmfedern
            plume(0.5, -0.95 + 0.3 * i, -3.5 + 0.12 * i, -0.65 + 0.27 * i, 0.16 + 0.03 * i, 0.78, dark * (1 + 0.25 * i), edge)
        for row, (a0, long, width, tone, rim, count) in enumerate(((1.5, 1.75, 0.62, dark, edge, 8), (2.2, 1.35, 0.6, cov, C['bar'] if name == 'spatz' else mix(cov, C['bar'], 0.35) if name == 'spaetzin' else edge, 8), (3.0, 1.2, 0.62, top, top * 1.25, 7))):
            for i in range(count):
                c0 = -1.15 + 2.1 * i / (count - 1)
                plume(a0 - 0.1 * abs(i - count / 2) * (row == 2), c0 * (0.8 if row == 2 else 1), a0 - long, c0 * 0.98 - 0.08, 0.34 + 0.05 * row + 0.012 * i, width, tone, rim, 0.45)

    # Ausgebreiteter Flügel, liegt waagrecht. Handschwingen am Handknochen, Armschwingen am Arm
    span = k['span']
    for side, s in (('L', 1), ('R', -1)):
        base = SHOULDER * A([s, 1, 1])
        wrist = base + A([span * 0.42 * s, 0.0, 0.5])
        hand = base + A([span * 0.62 * s, 0.0, 0.1])
        def arm(v, s=s, side=side):
            w = np.zeros((len(v), len(names)))
            t = step((v[:, 0] * s - base[0] * s) / span, 0.36, 0.5)
            w[:, names.index('hand' + side)] = t
            w[:, names.index('wing' + side)] = 1 - t
            return w
        dark, edge, cov = {'spatz': (C['quill'], C['edge'], C['back']), 'spaetzin': (C['quill'], C['dun'], C['dun']), 'amsel': (C['black'], C['sheen'] * 1.8, C['sheen'])}[name]
        N1, N2 = 9, 9
        for i in range(N2):  # Armschwingen
            t = i / (N2 - 1)
            a = base + (wrist - base) * (0.02 + 0.95 * t) + A([0, 0.02 * i * 0.3, -0.25])
            feather(a, a + A([0.10 * k['chord'] * s * (t - 0.3), -0.05, -k['chord'] * (0.80 + 0.08 * t)]), 1.15, dark, edge, arm, A([0, 1, 0]), bow=0.18)
        for i in range(N1):  # Handschwingen, fächern nach außen
            t = i / (N1 - 1)
            ang = np.radians(8 + 66 * t ** 0.9)
            a = wrist + (hand - wrist) * t + A([0, 0.05 + 0.012 * i, -0.2 + 0.1 * t])
            long = k['chord'] * (0.93 + 0.32 * np.sin(np.pi * (0.25 + 0.6 * t)))
            feather(a, a + long * A([np.sin(ang) * s, -0.01, -np.cos(ang)]), 1.3 - 0.35 * t, dark, edge, arm, A([0, 1, 0]), bow=0.15, tipround=0.72)
        for row, (depth, wide, count, tone) in enumerate(((2.35, 0.95, 14, dark), (1.45, 0.85, 14, cov), (0.8, 0.8, 13, C['nape'] if name == 'spatz' else cov))):
            for i in range(count):  # Decken in drei Reihen, die mittlere mit heller Binde
                t = i / (count - 1)
                line = base + (wrist - base) * min(t / 0.62, 1) + (hand - wrist) * max(0, (t - 0.62) / 0.38)
                ang = np.radians(max(0, (t - 0.55) / 0.45) * 58)
                a = line + A([0, 0.1 + 0.06 * row, 0.05 + 0.12 * row])
                tip = C['bar'] if row == 1 and name != 'amsel' else edge
                feather(a, a + depth * A([np.sin(ang) * s, -0.02, -np.cos(ang)]), wide, tone, tip, arm, A([0, 1, 0]), bow=0.1, tipround=0.5)
        # Arm: ein dünner, gefiederter Wulst an der Vorderkante
        def bone(p, a=base, b=wrist, c=hand):
            return np.minimum(capsule(p, a, b, 0.52, 0.3), capsule(p, b, c + (c - b) * 0.6, 0.3, 0.1))
        lo = np.minimum.reduce([base, wrist, hand + (hand - wrist) * 0.6]) - 0.8
        hi = np.maximum.reduce([base, wrist, hand + (hand - wrist) * 0.6]) + 0.8
        shell(bone, lo, hi, 0.2, lambda p, n: np.tile(cov if name != 'spatz' else C['nape'], (len(p), 1)) * (1 + 0.1 * noise(p, 6, 3))[:, None], arm)

    # ------------------------------------------------------------ Augen
    for s in (1, -1):
        c0 = H + A([1.03 * s, 0.2, 0.68]) * r
        ring = C['gold'] if name == 'amsel' else C['quill']
        for rad, off, tone in ((0.29 if name == 'amsel' else 0.27, 0.0, ring), (0.23, 0.10, srgb('#060505'))):
            t, a = np.meshgrid(np.linspace(0, np.pi, 8), np.linspace(0, 2 * np.pi, 12, endpoint=False), indexing='ij')
            d = np.stack([np.sin(t) * np.cos(a), np.cos(t), np.sin(t) * np.sin(a)], -1).reshape(-1, 3)
            f = []
            for i in range(7):
                for j in range(12):
                    q, m = i * 12 + j, i * 12 + (j + 1) % 12
                    f += [(q, m, q + 12), (m, m + 12, q + 12)]
            v = c0 + A([off * s, 0, off * 0.25]) + d * rad
            pieces.append((v, A(f), d, np.tile(tone, (len(d), 1)), only('head')(d)))

    # ------------------------------------------------------------ Zusammenfügen
    size = k['scale'] * 0.01
    small = sum(len(piece[1]) for piece in pieces[:FLAKES])
    fluff = range(small, small + len(pieces[FLAKES][1]))
    ff, count = [], 0
    for v, f, *_ in pieces:
        ff.append(np.asarray(f) + count)
        count += len(v)
    vv, nn, cc, ww = (np.concatenate([piece[i] for piece in pieces]) for i in (0, 2, 3, 4))
    ff = np.concatenate(ff)
    vv = vv + up

    def world(p):
        p = np.asarray(p, float)
        return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata((world(vv) * size).tolist(), [], ff.tolist())
    mesh.update()
    bird = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(bird)
    layer = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    layer.data.foreach_set('color', np.c_[np.clip(cc, 0, 1), np.ones(len(cc))].ravel())
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    mesh.normals_split_custom_set_from_vertices(world(nn).tolist())
    mesh.materials.append(bpy.data.materials.new(name))
    for i, b in enumerate(names):
        group = bird.vertex_groups.new(name=b)
        for j in np.nonzero(ww[:, i] > 0.004)[0]:
            group.add([int(j)], float(ww[j, i]), 'REPLACE')
    arm_ = bpy.data.objects.new('geruest-' + name, bpy.data.armatures.new('geruest-' + name))
    bpy.context.collection.objects.link(arm_)
    bpy.context.view_layer.objects.active = arm_
    bpy.ops.object.mode_set(mode='EDIT')
    for b, (at, parent) in BONES.items():
        bone_ = arm_.data.edit_bones.new(b)
        bone_.head = world(A(at) + up) * size
        bone_.tail = world(A(at) + up + [0, 0.8, 0]) * size
        if parent:
            bone_.parent = arm_.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    bird.parent = arm_
    bird.modifiers.new('geruest', 'ARMATURE').object = arm_
    # Ab ein paar Metern steht eine grobe Fassung am selben Gerüst.
    far = bird.copy()
    far.data = bird.data.copy()
    far.name = far.data.name = name + '-fern'
    bpy.context.collection.objects.link(far)
    bpy.context.view_layer.objects.active = far
    # ohne die Deckfedern, die beim Vereinfachen nur zerreißen
    edit = bmesh.new()
    edit.from_mesh(far.data)
    edit.faces.ensure_lookup_table()
    bmesh.ops.delete(edit, geom=[edit.faces[i] for i in fluff], context='FACES')
    edit.to_mesh(far.data)
    edit.free()
    thin_ = far.modifiers.new('dezimieren', 'DECIMATE')
    thin_.ratio = 8000 / len(far.data.polygons)
    bpy.ops.object.modifier_move_to_index(modifier=thin_.name, index=0)
    bpy.ops.object.modifier_apply(modifier=thin_.name)
    bpy.ops.object.select_all(action='DESELECT')
    far.select_set(True)
    bird.select_set(True)
    arm_.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB', export_yup=True, use_selection=True,
                              export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
    print(name, 'Dreiecke', len(ff), 'fern', len(far.data.polygons), 'Punkte', len(vv))
    return arm_


def sorted_lo(s):
    return (min(0.2 * s, 2.7 * s), 3.2, -6.6)


def sorted_hi(s):
    return (max(0.2 * s, 2.7 * s), 9.2, 3.9)


for i, species in enumerate(SPECIES):
    build(species).location.x = i * 0.3
if BLEND:
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
