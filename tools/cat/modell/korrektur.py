"""Berechnet die Korrekturformen der Hüfte: Aufruf korrektur.py <katze_roh.glb> <shapes.bin>, im Bauordner nach rig.py.

Die Haut hängt mit festen Gewichten an den Knochen. Beugt sich die Hüfte weit, faltet sie sich deshalb wie Papier.
Zu jeder Haltung aus haltungen.json entsteht hier die geglättete Haut (delta mush). Der Unterschied steckt am Ende in
wenigen Verschiebungen je Punkt, die das Spiel aus den Winkeln von Becken, Schenkel und Rücken mischt.
"""
import json, struct, sys
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as R

SMOOTH = 60    # Glättungsschritte
SHAPES = 7     # Verschiebungen je Körperhälfte
g = np.load('gewichte.npz'); W = g['W'].astype(float); G = [str(b) for b in g['G']]; E = g['E']; F = g['F']; vd = g['vd']
H = json.load(open('haltungen.json')); use = [i for i, n in enumerate(H['names']) if n != 'fallen']; poses = [H['poses'][i] for i in use]
P = np.stack([vd[:, 0], vd[:, 2], -vd[:, 1]], 1); n = len(P); x, y, z = vd.T
A = coo_matrix((np.ones(2 * len(E)), (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), (n, n)).tocsr()
L = diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A; near = A.indices[A.indptr[:-1]]

def step(a, b, c):
    t = np.clip((a - b) / (c - b), 0, 1); return t * t * (3 - 2 * t)
def bones(p):
    out = []
    for b in G:
        turn = R.from_quat(p[b][:4]).as_matrix(); out.append(np.c_[turn, np.array(p[b][4:]) - turn @ np.array(H['rest'][b])])
    return np.array(out)
def normals(X):
    f = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]]); N = np.zeros_like(X)
    for i in range(3): np.add.at(N, F[:, i], f)
    return N / (np.linalg.norm(N, axis=1)[:, None] + 1e-12)
def frames(X):
    N = normals(X); e = X[near] - X; e -= N * (e * N).sum(1)[:, None]; e /= np.linalg.norm(e, axis=1)[:, None] + 1e-12
    return np.stack([e, np.cross(N, e), N], 2)
def smooth(X):
    for _ in range(SMOOTH): X = X + .6 * (L @ X - X)
    return X
rest = smooth(P); detail = np.einsum('ikj,ik->ij', frames(rest), P - rest)
def mush(X):
    s = smooth(X); return s + np.einsum('ijk,ik->ij', frames(s), detail)
def rough(X): return np.linalg.norm(L @ X - X, axis=1)

mask = step(y, -.09, -.03) * (1 - step(y, .185, .23)) * step(z, .075, .115)
B = np.array([bones(p) for p in poses]); M = np.einsum('ij,pjkl->pikl', W, B)
skinned = np.einsum('pikl,il->pik', M, np.c_[P, np.ones(n)]); M = M[:, :, :, :3]
wanted = skinned + np.array([mush(X) - X for X in skinned]) * mask[None, :, None]; rest_n = normals(P)
wanted_n = np.array([normals(X) for X in wanted]); miss_n = wanted_n - np.einsum('pikl,il->pik', M, rest_n); miss_n *= (mask > 0)[None, :, None]
hips = np.array([R.from_quat(p['hips'][:4]).as_matrix() for p in poses])

def angles(p, k):
    """Muss `angles` in src/cat/model/shapes.ts entsprechen."""
    s = 1 if k == 'L' else -1; q = lambda b: R.from_quat(p[b][:4]); h = q('hips').inv()
    t = (h * q('thigh' + k)).as_rotvec(); knee = (q('thigh' + k).inv() * q('shin' + k)).as_rotvec(); back = (h * q('spine2')).as_rotvec()
    return np.array([t[0], s * t[1], s * t[2], knee[0], back[0], s * back[1], s * back[2]])
def terms(a):
    t, u, v, knee, b, c, d = a.T; return np.stack([t, np.maximum(t, 0), t * t, u, v, knee, knee * knee, b, b * b, t * b, t * knee, c, d], 1)
def solve(c, ids, target, damp):
    a = np.einsum('pk,pvij->pvikj', c, M[:, ids]).transpose(1, 0, 2, 3, 4).reshape(len(ids), -1, 3 * SHAPES); r = target[:, ids].transpose(1, 0, 2).reshape(len(ids), -1)
    return np.linalg.solve(np.einsum('vai,vaj->vij', a, a) + damp * len(poses) * np.eye(3 * SHAPES), np.einsum('vai,va->vi', a, r)[..., None])[..., 0].reshape(-1, SHAPES, 3)

file = open(sys.argv[1], 'rb').read(); size = struct.unpack('<I', file[12:16])[0]; glb = json.loads(file[20:20 + size]); start = 28 + size
prim = next(m for m in glb['meshes'] if 'JOINTS_0' in m['primitives'][0]['attributes'])['primitives'][0]
acc = glb['accessors'][prim['attributes']['POSITION']]; view = glb['bufferViews'][acc['bufferView']]
body = np.frombuffer(file, '<f4', acc['count'] * 3, start + view.get('byteOffset', 0) + acc.get('byteOffset', 0)).reshape(-1, 3)
far, same = cKDTree(P).query(body); print('groesster Abstand zum Modell', far.max()); assert far.max() < 1e-4
sides = []; fixed = skinned.copy(); chunks = []
for k in 'LR':
    ids = np.nonzero((mask > 0) & ((x >= 0) == (k == 'L')))[0]; f = terms(np.array([angles(p, k) for p in poses])); scale = np.sqrt((f ** 2).mean(0)) + 1e-9
    r = np.einsum('pkj,pik->pij', hips, (wanted - skinned)[:, ids]).reshape(len(poses), -1); u = np.linalg.svd(r, full_matrices=False)[0][:, :SHAPES] * np.sqrt(len(poses))
    mix = np.linalg.solve((f / scale).T @ (f / scale) + .02 * np.eye(f.shape[1]), (f / scale).T @ u) / scale[:, None]; c = f @ mix
    move = solve(c, ids, wanted - skinned, .1); turn = solve(c, ids, miss_n, .1)
    fixed[:, ids] += np.einsum('pvij,pk,vkj->pvi', M[:, ids], c, move)
    place = np.full(n, -1); place[ids] = np.arange(len(ids)); mine = np.nonzero(place[same] >= 0)[0]; j = place[same[mine]]
    step_p = np.abs(move).max() / 32767; step_n = np.abs(turn).max() / 32767
    chunks += [mine.astype('<u4').tobytes(), np.round(move[j] / step_p).astype('<i2').tobytes(), np.round(turn[j] / step_n).astype('<i2').tobytes()]
    chunks[-2:] = [b + b'\0' * (-len(b) % 4) for b in chunks[-2:]]
    sides.append({'side': k, 'points': len(mine), 'move': step_p, 'turn': step_n, 'mix': np.round(mix, 6).tolist(), 'low': np.round(c.min(0) - .3, 4).tolist(), 'high': np.round(c.max(0) + .3, 4).tolist()})
head = json.dumps({'shapes': SHAPES, 'sides': sides}).encode(); head += b' ' * (-len(head) % 4)
open(sys.argv[2], 'wb').write(struct.pack('<I', len(head)) + head + b''.join(chunks))
base = rough(P); area = mask > .5
for name in ('gehen', 'traben', 'rennen', 'kurve', 'sit', 'lie'):
    j = [i for i, k in enumerate(use) if H['names'][k].startswith(name)]
    print(name, 'Falten in mm: vorher %.2f, mit Korrektur %.2f, Ziel %.2f' % tuple(np.mean([1e3 * np.abs(rough(s[i]) - base)[area].mean() for i in j]) for s in (skinned, fixed, wanted)))
