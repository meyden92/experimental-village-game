"""Baukasten für die Ausstattung: Quader, Drehkörper, Rohre und Flächen als ein Mesh.

Einheit Meter, y oben, Vorderseite +z, Boden y = 0, wie im Spiel. Jede Ecke trägt
Farbe und Material (Texturebene, Rauheit, Metall, Einfärbbarkeit). Die Stufe q
bestimmt die Feinheit: 0 nah, 1 mittel, 2 fern. Kleinteile fallen von selbst weg.
"""
import json
import math
import struct
import numpy as np

# Texturebenen: Name -> (Nummer, Meter je Wiederholung). textures.py füllt sie.
LAYERS = {
    'plain': (0, 0.5), 'wood': (1, 0.9), 'veneer': (2, 0.8), 'metal': (3, 0.6), 'concrete': (4, 1.4),
    'plaster': (5, 0.6), 'brick': (6, 1.0), 'fabric': (7, 0.5), 'bark': (8, 0.7), 'stone': (9, 1.3),
    'rust': (10, 1.0), 'block': (11, 1.6), 'logs': (12, 1.0), 'soil': (13, 0.6), 'signs': (14, 1.0),
    'chainlink': (15, 0.4), 'rodmesh': (16, 0.4), 'net': (17, 0.32), 'leaves': (18, 1.0), 'glass': (0, 1.0),
}


def srgb(hexcolor):
    v = [int(hexcolor[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v]


def rotation(rx=0, ry=0, rz=0):
    ax, ay, az = (math.radians(a) for a in (rx, ry, rz))
    cx, sx, cy, sy, cz, sz = math.cos(ax), math.sin(ax), math.cos(ay), math.sin(ay), math.cos(az), math.sin(az)
    x = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return y @ x @ z


def place(at=(0, 0, 0), rot=(0, 0, 0)):
    m = np.eye(4)
    m[:3, :3] = rotation(*rot)
    m[:3, 3] = at
    return m


# Rauheit als Kennzeichen: Alles darunter bekommt im Spiel Wellen statt Staub, siehe WATER in materials.ts.
WATER = 0.016

class Mesh:
    def __init__(self, q=0):
        self.q = q
        # cut: Laub und Stoff, beidseitig; veil: Gitter und Folien, durchscheinend (Einfärbbarkeit = Deckung);
        # car: Lack mit Klarlack; cloth: Wäsche und Fahnen, die im Wind schwingen
        self.parts = {'kit': [], 'cut': [], 'veil': [], 'car': [], 'cloth': []}
        self.stack = [np.eye(4)]
        self.boxes = []  # Kollision: (Mitte, Größe, Drehung y, kletterbar)
        self.seed = 1
        self.mat('plain', '#808080')

    # Material und Lage ---------------------------------------------------------
    def mat(self, layer, color='#bcbcbc', rough=0.8, metal=0.0, tint=0.0):
        self.layer, self.color, self.rough, self.metal, self.tint = layer, color, rough, metal, tint
        return self

    def push(self, at=(0, 0, 0), rot=(0, 0, 0)):
        self.stack.append(self.stack[-1] @ place(at, rot))
        return self

    def pop(self):
        self.stack.pop()
        return self

    def solid(self, at, size, ry=0, climb=False):
        """Kollisionsquader, Mitte und Größe."""
        m = self.stack[-1]
        c = m @ np.array([*at, 1])
        yaw = math.degrees(math.atan2(m[0, 2], m[2, 2]))
        self.boxes.append([round(float(v), 3) for v in (*c[:3], *size)] + [round(yaw + ry, 1), int(climb)])
        return self

    def _small(self, dims):
        a = sorted(dims, reverse=True)
        if self.q == 1:
            return a[0] < 0.035
        if self.q == 2:
            return a[0] < 0.12 or a[1] < 0.022
        return False

    def add(self, p, n, uv, idx, part='kit', raw_uv=False, hang=None):
        """hang: nur für `cloth`, je Ecke der Abstand (m, höchstens 1) von der Stelle, an der der Stoff fest ist"""
        p, n, uv, idx = np.asarray(p, float), np.asarray(n, float), np.asarray(uv, float), np.asarray(idx, int)
        m = self.stack[-1]
        p = p @ m[:3, :3].T + m[:3, 3]
        n = n @ m[:3, :3].T
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        number, scale = LAYERS[self.layer] if isinstance(self.layer, str) else (self.layer, 1)
        if not raw_uv:
            self.seed = (self.seed * 48271) % 2147483647
            uv = uv / scale + [(self.seed % 997) / 997, (self.seed % 991) / 991]
        k = len(p)
        color = np.tile(srgb(self.color) if isinstance(self.color, str) else self.color, (k, 1))
        mat = np.tile([number, self.rough, self.metal, self.tint], (k, 1))
        if hang is not None:
            mat[:, 2] = hang
        self.parts[part].append((p, n, uv, color, mat, idx.reshape(-1, 3)))
        return self

    # Körper ---------------------------------------------------------------------
    def box(self, size, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.004, grain=None):
        """Quader um seine Mitte. grain: Achse der Maserung, sonst die längste."""
        if self._small(size):
            return self
        self.push(at, rot)
        h = np.array(size, float) / 2
        grain = int(np.argmax(size)) if grain is None else grain
        b = min(bevel, *(h * 0.45)) if self.q == 0 else 0
        P, N, UV, I = [], [], [], []
        corner = {}
        for axis in range(3):
            u, v = [(1, 2), (2, 0), (0, 1)][axis]
            for s in (1, -1):
                base = len(P)
                for du, dv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    q = np.zeros(3)
                    q[axis], q[u], q[v] = s * h[axis], du * (h[u] - b), dv * (h[v] - b)
                    nn = np.zeros(3)
                    nn[axis] = s
                    sign = [0, 0, 0]
                    sign[axis], sign[u], sign[v] = s, du, dv
                    corner[(axis, *sign)] = len(P)
                    P.append(q)
                    N.append(nn)
                    g, o = (u, v) if u == grain else (v, u) if v == grain else (u, v) if size[u] >= size[v] else (v, u)
                    UV.append([q[g], q[o] + axis * 0.37])
                f = [0, 1, 2, 0, 2, 3]
                I += [base + i for i in (f if s > 0 else f[::-1])]
        if b > 0:
            def tri(a, bb, c):
                normal = np.cross(P[bb] - P[a], P[c] - P[a])
                I.extend([a, bb, c] if normal @ (P[a] + P[bb] + P[c]) > 0 else [a, c, bb])
            for a1, a2, a3 in ((0, 1, 2), (1, 2, 0), (2, 0, 1)):
                for s1 in (1, -1):
                    for s2 in (1, -1):
                        q = []
                        for a, s3 in ((a1, -1), (a1, 1), (a2, 1), (a2, -1)):
                            sign = [0, 0, 0]
                            sign[a1], sign[a2], sign[a3] = s1, s2, s3
                            q.append(corner[(a, *sign)])
                        tri(q[0], q[1], q[2])
                        tri(q[0], q[2], q[3])
            for s in np.ndindex(2, 2, 2):
                sign = [1 - 2 * i for i in s]
                tri(*(corner[(a, *sign)] for a in range(3)))
        self.add(P, N, UV, I)
        return self.pop()

    def lathe(self, profile, seg=16, at=(0, 0, 0), rot=(0, 0, 0), crease=35, arc=360):
        """Drehkörper um y aus (Radius, Höhe), von unten außen nach oben."""
        pr = np.array(profile, float)
        ext = [pr[:, 0].max() * 2, pr[:, 0].max() * 2, np.ptp(pr[:, 1])]
        if self._small(ext):
            return self
        seg = max(5 if self.q else 6, int(seg / (1, 1.7, 2.6)[self.q]))
        self.push(at, rot)
        d = np.diff(pr, axis=0)
        length = np.hypot(d[:, 0], d[:, 1])
        keep = length > 1e-7
        normals = np.stack([d[:, 1], -d[:, 0]], 1) / np.maximum(length, 1e-9)[:, None]
        P, N, UV, I = [], [], [], []
        rmax = pr[:, 0].max()
        angles = np.radians(np.linspace(0, arc, seg + 1))
        cos_crease = math.cos(math.radians(crease))
        dist = np.concatenate([[0], np.cumsum(length)])
        for i in range(len(d)):
            if not keep[i]:
                continue
            ends = []
            for j, other in ((i, i - 1), (i + 1, i + 1)):
                n = normals[i]
                if 0 <= other < len(d) and keep[other] and normals[other] @ n > cos_crease:
                    n = n + normals[other]
                    n = n / np.linalg.norm(n)
                ends.append((pr[j], n, dist[j]))
            base = len(P)
            for (r, y), n, t in ends:
                for a in angles:
                    c, s = math.cos(a), math.sin(a)
                    P.append([r * s, y, r * c])
                    N.append([n[0] * s, n[1], n[0] * c])
                    flat = abs(n[1]) > 0.7
                    UV.append([r * s, r * c] if flat else [t, a * rmax])
            w = seg + 1
            for k in range(seg):
                a, b2, c2, e = base + k, base + k + 1, base + w + k, base + w + k + 1
                if ends[0][0][0] > 1e-6:
                    I += [a, b2, e]
                if ends[1][0][0] > 1e-6:
                    I += [a, e, c2]
        self.add(P, N, UV, I)
        return self.pop()

    def cyl(self, r, h, at=(0, 0, 0), rot=(0, 0, 0), seg=12, bevel=0.003, r2=None):
        """Zylinder, at ist die Mitte der Unterseite."""
        t = r if r2 is None else r2
        b = min(bevel, r * 0.4, t * 0.4, h * 0.3) if self.q == 0 else 0
        pr = [(0, 0), (r - b, 0), (r, b), (t, h - b), (t - b, h), (0, h)] if b else [(0, 0), (r, 0), (t, h), (0, h)]
        return self.lathe(pr, seg, at, rot, crease=50 if b else 35)

    def ball(self, r, at=(0, 0, 0), seg=12, squash=1.0):
        k = max(3, seg // (2, 3, 4)[self.q])
        return self.lathe([(r * math.sin(math.pi * i / k), -r * squash * math.cos(math.pi * i / k)) for i in range(k + 1)],
                          seg, at, crease=100)

    def tube(self, points, r, seg=6, closed=False, at=(0, 0, 0), rot=(0, 0, 0)):
        """Rohr entlang einer Linie."""
        pts = np.array(points, float)
        if self._small([np.ptp(pts, axis=0).max(), 2 * r, 2 * r]):
            return self
        if self.q and len(pts) > 6:
            keep = list(range(0, len(pts), 2 * self.q))
            if keep[-1] != len(pts) - 1 and not closed:
                keep.append(len(pts) - 1)
            pts = pts[keep]
        seg = max(3, seg - self.q * 2)
        self.push(at, rot)
        n = len(pts)
        tang = np.roll(pts, -1, 0) - np.roll(pts, 1, 0) if closed else np.gradient(pts, axis=0)
        tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-9)
        up = np.array([0, 1, 0]) if abs(tang[0][1]) < 0.9 else np.array([1, 0, 0])
        P, N, UV, I = [], [], [], []
        dist = 0
        rings = list(range(n)) + ([0] if closed else [])
        side = np.cross(tang[0], up)
        for k, i in enumerate(rings):
            if k:
                dist += np.linalg.norm(pts[i] - pts[rings[k - 1]])
            side = side - tang[i] * (side @ tang[i])
            side /= max(np.linalg.norm(side), 1e-9)
            other = np.cross(tang[i], side)
            for j in range(seg + 1):
                a = 2 * math.pi * j / seg
                nn = side * math.cos(a) + other * math.sin(a)
                P.append(pts[i] + nn * r)
                N.append(nn)
                UV.append([dist, a * r])
        w = seg + 1
        for k in range(len(rings) - 1):
            for j in range(seg):
                a, b, c, d = k * w + j, k * w + j + 1, (k + 1) * w + j, (k + 1) * w + j + 1
                I += [a, b, d, a, d, c]
        self.add(P, N, UV, I)
        return self.pop()

    def rod(self, a, b, r, seg=6):
        return self.tube([a, b], r, seg)

    def extrude(self, outline, depth, at=(0, 0, 0), rot=(0, 0, 0)):
        """Konvexer Umriss in x/y (gegen den Uhrzeigersinn), Dicke in z um die Mitte."""
        o = np.array(outline, float)
        if self._small([*np.ptp(o, axis=0), depth]):
            return self
        self.push(at, rot)
        k = len(o)
        P, N, UV, I = [], [], [], []
        for s in (1, -1):
            base = len(P)
            for x, y in o:
                P.append([x, y, s * depth / 2])
                N.append([0, 0, s])
                UV.append([y, x] if np.ptp(o[:, 1]) > np.ptp(o[:, 0]) else [x, y])
            for i in range(1, k - 1):
                I += [base, base + i, base + i + 1] if s > 0 else [base, base + i + 1, base + i]
        for i in range(k):
            a, b = o[i], o[(i + 1) % k]
            e = b - a
            n = np.array([e[1], -e[0], 0]) / max(np.hypot(*e), 1e-9)
            base = len(P)
            length = np.hypot(*e)
            for q, z, u in ((a, 1, 0), (a, -1, 0), (b, -1, length), (b, 1, length)):
                P.append([*q, z * depth / 2])
                N.append(n)
                UV.append([u, z * depth / 2])
            I += [base, base + 1, base + 2, base, base + 2, base + 3]
        self.add(P, N, UV, I)
        return self.pop()

    def loft(self, sections, at=(0, 0, 0), rot=(0, 0, 0), crease=40, caps=(True, True)):
        """Hülle aus Rechtecken mit runden Ecken: (y, halbe Breite, halbe Tiefe, Radius), von unten nach oben."""
        steps = (5, 2, 1)[self.q]
        self.push(at, rot)

        def ring(y, w, d, r):
            pts, out = [], []
            for k, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
                for i in range(steps + 1):
                    a = math.radians(90 * k + 90 * i / steps)
                    c, s = math.cos(a), math.sin(a)
                    pts.append([sx * (w - r) + r * c, y, sz * (d - r) + r * s])
                    out.append([c, s])
            return np.array(pts), np.array(out)

        rings = [ring(*q) for q in sections]
        n = len(rings[0][0])
        slopes = []
        for (y0, w0, d0, _), (y1, w1, d1, _) in zip(sections, sections[1:]):
            run, rise = ((w1 - w0) + (d1 - d0)) / 2, y1 - y0
            size = max(math.hypot(run, rise), 1e-9)
            slopes.append((rise / size, -run / size))
        limit = math.cos(math.radians(crease))
        P, N, UV, I = [], [], [], []
        for i, (s, t) in enumerate(slopes):
            base = len(P)
            for j, other in ((i, i - 1), (i + 1, i + 1)):
                e, u = s, t
                if 0 <= other < len(slopes) and slopes[other][0] * s + slopes[other][1] * t > limit:
                    e, u = e + slopes[other][0], u + slopes[other][1]
                size = math.hypot(e, u)
                pts, out = rings[j]
                around = 0
                for k in range(n + 1):
                    p, o = pts[k % n], out[k % n]
                    if k:
                        around += np.linalg.norm(p - pts[k - 1])
                    P.append(p)
                    N.append([o[0] * e / size, u / size, o[1] * e / size])
                    UV.append([p[1], around])
            w = n + 1
            for k in range(n):
                a, b, c, d = base + k, base + k + 1, base + w + k, base + w + k + 1
                I += [a, d, b, a, c, d]
        for j, sign, wanted in ((0, -1, caps[0]), (-1, 1, caps[1])):
            if wanted:
                base = len(P)
                for p in rings[j][0]:
                    P.append(p)
                    N.append([0, sign, 0])
                    UV.append([p[0], p[2]])
                for k in range(1, n - 1):
                    I += [base, base + k + 1, base + k] if sign > 0 else [base, base + k, base + k + 1]
        self.add(P, N, UV, I)
        return self.pop()

    def quad(self, corners, uv=None, part='kit', normal=None):
        """Viereck gegen den Uhrzeigersinn. uv: [u0, v0, u1, v1] in der Texturebene, sonst Meter."""
        c = np.array(corners, float)
        n = np.cross(c[1] - c[0], c[3] - c[0])
        n = n / np.linalg.norm(n) if normal is None else np.array(normal, float)
        if uv is None:
            w, h = np.linalg.norm(c[1] - c[0]), np.linalg.norm(c[3] - c[0])
            coords, raw = [[0, 0], [w, 0], [w, h], [0, h]], False
        else:
            u0, v0, u1, v1 = uv
            coords, raw = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]], True
        return self.add(c, [n] * 4, coords, [0, 1, 2, 0, 2, 3], part, raw)

    # Ergebnis --------------------------------------------------------------------
    def merged(self, part):
        if not self.parts[part]:
            return None
        cols = [[] for _ in range(6)]
        base = 0
        for p, n, uv, color, mat, idx in self.parts[part]:
            for c, v in zip(cols, (p, n, uv, color, mat, idx + base)):
                c.append(v)
            base += len(p)
        return [np.concatenate(c) for c in cols]


def write_glb(path, meshes):
    """meshes: {Name: {'kit'|'cut'|'veil'|'car': (p, n, uv, color, mat, idx)}}. Quantisiert, daher klein."""
    blob = bytearray()
    views, accessors, gmeshes, nodes = [], [], [], []
    materials = ['kit', 'cut', 'veil', 'car', 'scan', 'scancut', 'cloth']

    def push(array, component, kind, target, normalized=False, minmax=False, stride=None):
        while len(blob) % 4:
            blob.append(0)
        data = array.tobytes()
        view = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), 'target': target}
        if stride:
            view['byteStride'] = stride
        views.append(view)
        blob.extend(data)
        a = {'bufferView': len(views) - 1, 'componentType': component, 'count': len(array), 'type': kind}
        if normalized:
            a['normalized'] = True
        if minmax:
            a['min'], a['max'] = [float(v) for v in array.min(0)], [float(v) for v in array.max(0)]
        accessors.append(a)
        return len(accessors) - 1

    for name, parts in meshes.items():
        prims = []
        for part, data in parts.items():
            if data is None:
                continue
            p, n, uv, color, mat, idx = data
            pad = lambda a, t: np.concatenate([a, np.zeros((len(a), 1))], 1).astype(t)
            mat8 = np.stack([mat[:, 0], *(np.clip(mat[:, i], 0, 1) * 255 for i in (1, 2, 3))], 1).round().astype(np.uint8)
            prims.append({
                'attributes': {
                    'POSITION': push(p.astype(np.float32), 5126, 'VEC3', 34962, minmax=True),
                    'NORMAL': push(pad((n * 127).round(), np.int8), 5120, 'VEC3', 34962, True, stride=4),
                    'TEXCOORD_0': push(uv.astype(np.float32), 5126, 'VEC2', 34962),
                    'COLOR_0': push(pad((np.clip(color, 0, 1) * 65535).round(), np.uint16), 5123, 'VEC3', 34962, True, stride=8),
                    '_MAT': push(mat8, 5121, 'VEC4', 34962),
                },
                'indices': push(idx.reshape(-1).astype(np.uint16 if len(p) < 65536 else np.uint32),
                                5123 if len(p) < 65536 else 5125, 'SCALAR', 34963),
                'material': materials.index(part),
            })
        if prims:
            gmeshes.append({'name': name, 'primitives': prims})
            nodes.append({'name': name, 'mesh': len(gmeshes) - 1})
    while len(blob) % 4:
        blob.append(0)
    doc = {
        'asset': {'version': '2.0', 'generator': 'tools/props/models'}, 'scene': 0,
        'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
        'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': gmeshes,
        'materials': [{'name': m} for m in materials],
        'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}],
    }
    head = json.dumps(doc, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(head) + len(blob)))
        f.write(struct.pack('<II', len(head), 0x4E4F534A) + head)
        f.write(struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))
