"""Gibt dem stehenden Schaf Skelett, Gewichte und Bewegungen und schreibt es als glTF.

python tools/tripo/schaf.py <schaf-1024.glb> <Ziel.glb> [Ziel.blend]

Vorlage sind zwei Clips von Muse Video 2 (seitlich, feste Kamera), Bild für Bild mit 12 Bildern je Sekunde
ausgemessen. Maße in Metern: f nach vorn, z nach oben, x zur linken Seite des Tiers. In Blender ist vorn -y.
"""
import math
import sys
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

FPS = 30
FAR = .2  # Anteil der Dreiecke für die Ferne
source, target, *rest = sys.argv[1:]

# ---- Skelett in Ruhe: Name, Elternteil, Gelenk (x, f, z), Ende
JOINTS = [
    ('hips', None, (0, -.40, .64), (0, -.24, .65)),
    ('spine1', 'hips', (0, -.24, .65), (0, -.10, .65)),
    ('spine2', 'spine1', (0, -.10, .65), (0, .03, .64)),
    ('chest', 'spine2', (0, .03, .64), (0, .17, .61)),
    ('belly', 'spine2', (0, -.10, .50), (0, -.10, .36)),
    ('neck1', 'chest', (0, .17, .61), (0, .25, .66)),
    ('neck2', 'neck1', (0, .25, .66), (0, .32, .73)),
    ('neck3', 'neck2', (0, .32, .73), (0, .385, .795)),
    ('head', 'neck3', (0, .385, .795), (0, .57, .70)),
    ('jaw', 'head', (0, .445, .735), (0, .555, .667)),
    ('tail1', 'hips', (0, -.525, .66), (0, -.555, .54)),
    ('tail2', 'tail1', (0, -.555, .54), (0, -.565, .42)),
    ('tail3', 'tail2', (0, -.565, .42), (0, -.56, .30)),
]
for side, s in (('L', 1), ('R', -1)):
    JOINTS += [
        (f'ear{side}', 'head', (.075 * s, .405, .815), (.185 * s, .40, .80)),
        (f'scapula{side}', 'chest', (.075 * s, .13, .70), (.085 * s, .25, .48)),
        (f'humerus{side}', f'scapula{side}', (.085 * s, .25, .48), (.075 * s, .13, .40)),
        (f'radius{side}', f'humerus{side}', (.075 * s, .13, .40), (.068 * s, .178, .222)),
        (f'cannonF{side}', f'radius{side}', (.068 * s, .178, .222), (.07 * s, .172, .062)),
        (f'hoofF{side}', f'cannonF{side}', (.07 * s, .172, .062), (.073 * s, .232, .004)),
        (f'femur{side}', 'hips', (.10 * s, -.40, .61), (.13 * s, -.325, .42)),
        (f'tibia{side}', f'femur{side}', (.13 * s, -.325, .42), (.13 * s, -.472, .255)),
        (f'cannonH{side}', f'tibia{side}', (.13 * s, -.472, .255), (.135 * s, -.452, .062)),
        (f'hoofH{side}', f'cannonH{side}', (.135 * s, -.452, .062), (.137 * s, -.372, .004)),
    ]
HEAD = {n: np.array(h, float) for n, _, h, _ in JOINTS}
TAIL = {n: np.array(t, float) for n, _, _, t in JOINTS}
PARENT = {n: p for n, p, _, _ in JOINTS}
blender = lambda v: Vector((v[0], -v[1], v[2]))
FLIP = np.diag([1.0, -1.0, 1.0])


# ---- Drehungen im Raum (x, f, z)
def turn(axis, degrees):
    a = np.array(axis, float)
    a /= np.linalg.norm(a)
    r = math.radians(degrees)
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + math.sin(r) * k + (1 - math.cos(r)) * k @ k


def pitch(d):  # Nase nach unten
    return turn((1, 0, 0), -d)


def yaw(d):  # zur linken Seite des Tiers (x)
    return turn((0, 0, 1), -d)


def roll(d):  # linke Seite nach unten
    return turn((0, 1, 0), d)


def onto(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    axis = np.cross(a, b)
    if np.linalg.norm(axis) < 1e-9:
        return np.eye(3)
    return turn(axis, math.degrees(math.atan2(np.linalg.norm(axis), a @ b)))


def curve(points, period=None):
    """Weiche Kurve durch (Zeit, Wert), kubisch nach Catmull-Rom; mit Periode als Schleife."""
    t = np.array([p[0] for p in points], float)
    v = np.array([p[1] for p in points], float)
    if period:
        t = np.concatenate([t[-2:] - period, t, t[:2] + period])
        v = np.concatenate([v[-2:], v, v[:2]])
    slope = np.gradient(v, t)
    # an Umkehrpunkten waagerecht, damit nichts überschwingt
    for i in range(1, len(v) - 1):
        a, b = (v[i] - v[i - 1]) / (t[i] - t[i - 1]), (v[i + 1] - v[i]) / (t[i + 1] - t[i])
        slope[i] = 0 if a * b <= 0 else 2 * a * b / (a + b)

    def at(x):
        if period:
            x = (x - t[2]) % period + t[2]
        x = min(max(x, t[0]), t[-1])
        i = min(max(np.searchsorted(t, x) - 1, 0), len(t) - 2)
        h = t[i + 1] - t[i]
        u = (x - t[i]) / h
        return ((2 * u**3 - 3 * u**2 + 1) * v[i] + (u**3 - 2 * u**2 + u) * h * slope[i]
                + (3 * u**2 - 2 * u**3) * v[i + 1] + (u**3 - u**2) * h * slope[i + 1])
    return at


# ---- Pose: Drehung je Knochen gegenüber der Ruhe (im Raum), Verschiebung einzelner Gelenke
class Pose:
    def __init__(self):
        self.local = {n: np.eye(3) for n in HEAD}   # gegenüber dem Elternteil, in Achsen des Raums
        self.shift = {n: np.zeros(3) for n in HEAD}
        self.scale = {}
        self.feet = {}

    def solve(self):
        self.world, self.place = {}, {}
        for n, p, _, _ in JOINTS:
            if n[:-1] in LEG_BONES:
                continue
            self.follow(n)
        for side in 'LR':
            for leg in 'FH':
                self.leg(leg, side)
        return self

    def follow(self, n):
        p = PARENT[n]
        base = self.world[p] if p else np.eye(3)
        origin = self.place[p] + base @ (HEAD[n] - HEAD[p]) if p else HEAD[n]
        self.place[n] = origin + base @ self.shift[n]
        self.world[n] = base @ self.local[n]

    def leg(self, leg, side):
        """Huf, Fessel und Röhrbein sind vorgegeben, die oberen beiden Knochen folgen."""
        f, z, hoof, cannon = self.feet.get(leg + side, FEET[leg])
        z -= SOLE[leg]
        s = 1 if side == 'L' else -1
        upper, lower = (f'humerus{side}', f'radius{side}') if leg == 'F' else (f'femur{side}', f'tibia{side}')
        cannon_bone, hoof_bone = f'cannon{leg}{side}', f'hoof{leg}{side}'
        tip = np.array([TAIL[hoof_bone][0], f, z + TAIL[hoof_bone][2]])
        dh, dc = turn((1, 0, 0), -hoof), turn((1, 0, 0), -cannon)
        fetlock = tip - dh @ (TAIL[hoof_bone] - HEAD[hoof_bone])
        ankle = fetlock - dc @ (HEAD[hoof_bone] - HEAD[cannon_bone])
        if leg == 'F':
            scapula = f'scapula{side}'
            self.local[scapula] = pitch(-SCAPULA * (ankle[1] - HEAD[cannon_bone][1]))
            self.follow(scapula)
        p = PARENT[upper]
        start = self.place[p] + self.world[p] @ (HEAD[upper] - HEAD[p])
        a = np.linalg.norm(HEAD[lower] - HEAD[upper])
        b = np.linalg.norm(HEAD[cannon_bone] - HEAD[lower])
        way = ankle - start
        far = np.linalg.norm(way)
        self.reach = max(getattr(self, 'reach', 0), far / (a + b))
        reach = min(far, (a + b) * .995)
        along = way / far
        bend = np.array([0, -1.0 if leg == 'F' else 1.0, 0])
        bend -= along * (bend @ along)
        bend /= np.linalg.norm(bend)
        c = (a * a + reach * reach - b * b) / (2 * reach)
        middle = start + along * c + bend * math.sqrt(max(a * a - c * c, 0))
        self.place[upper], self.place[lower] = start, middle
        self.world[upper] = onto(HEAD[lower] - HEAD[upper], middle - start)
        self.world[lower] = onto(HEAD[cannon_bone] - HEAD[lower], ankle - middle)
        self.place[cannon_bone], self.world[cannon_bone] = ankle, dc
        self.place[hoof_bone], self.world[hoof_bone] = fetlock, dh


LEG_BONES = ('scapula', 'humerus', 'radius', 'cannonF', 'hoofF', 'femur', 'tibia', 'cannonH', 'hoofH')
SCAPULA = 85  # Grad Drehung des Schulterblatts je Meter Weg des Beins
SOLE = {'F': .010, 'H': 0}  # so hoch schweben die Hufe im Modell von Tripo
FEET = {'F': (TAIL['hoofFL'][1], 0, 0, 0), 'H': (TAIL['hoofHL'][1], 0, 0, 0)}


# ---- Gehen, ausgemessen am Clip: Zeiten in Zwölftelsekunden
BEAT = 12.7
SPEED = .0565  # Meter je Zwölftelsekunde
# Winkel gegenüber der Ruhe, positiv = Unterseite nach hinten
FRONT = dict(
    down=11.9, up=20.5, touch=.425,
    f=[(9, -.025), (10, .132), (11, .332)], z=[(9, .058), (10, .078), (11, .042)],
    hoof=[(-.8, 0), (6.6, 0), (7.8, 34), (9, 72), (10, 96), (11, 26)],
    cannon=[(-.8, -11), (0, -10), (1, -6), (2, 0), (3, 4), (4, 8), (5, 12), (6, 20), (7, 29), (7.8, 44), (9, 64), (10, 38), (11, 0)])
HIND = dict(
    down=8.3, up=17.3, touch=-.122,
    f=[(5.4, -.60), (6, -.517), (7, -.329), (8, -.150)], z=[(5.4, .042), (6, .05), (7, .04), (8, .008)],
    hoof=[(3.4, 0), (4.6, 34), (5.4, 66), (6, 66), (7, 26), (8.3, 0), (10, 0)],
    cannon=[(0, 3), (1, 5), (2, 11), (3, 16), (4, 25), (4.6, 28), (5.4, 20), (6, 0), (7, -22), (8.3, -25), (9, -25), (10, -25), (11, -20), (12, -9)])


def step(leg, beat):
    k = FRONT if leg == 'F' else HIND
    beat = (beat - k['down']) % BEAT + k['down']
    if beat <= k['up']:
        f, z = k['touch'] - SPEED * (beat - k['down']), 0
    else:
        end = k['touch'] - SPEED * (k['up'] - k['down'])
        lift = [(k['up'] - 1, end + SPEED), (k['up'], end)]
        fly = [(t if t > k['up'] else t + BEAT, v) for t, v in k['f']]
        f = curve(lift + fly + [(k['down'] + BEAT, k['touch']), (k['down'] + BEAT + 1, k['touch'] - SPEED)])(beat)
        z = curve([(k['up'], 0)] + [(t if t > k['up'] else t + BEAT, v) for t, v in k['z']] + [(k['down'] + BEAT, 0)])(beat)
    return f, z, WALK[leg]['hoof'](beat), WALK[leg]['cannon'](beat)


WALK = {leg: {n: curve(k[n], BEAT) for n in ('hoof', 'cannon')} for leg, k in (('F', FRONT), ('H', HIND))}
WALK_TIME = BEAT / 12


def wave(t, period, shift=0.0):
    return math.sin(2 * math.pi * (t / period - shift))


def bump(t, start, length, power=1.0):
    u = (t - start) / length
    return math.sin(math.pi * u) ** 2 * power if 0 < u < 1 else 0.0


def ease(u):
    u = min(max(u, 0), 1)
    return u * u * u * (u * (6 * u - 15) + 10)


def breathe(p, t, period, amount=1.0):
    b = .5 + .5 * wave(t, period)
    p.scale['belly'] = (1 + .035 * b * amount, 1, 1 + .02 * b * amount)
    p.local['chest'] = p.local['chest'] @ pitch(-.35 * b * amount)


def chew(p, t, period, amount=1.0):
    """Mahlen: der Kiefer geht auf, seitlich weg und quer zurück."""
    u = (t / period) % 1
    side = math.sin(2 * math.pi * u) * .75 + .25 * math.sin(4 * math.pi * u)
    down = .5 - .5 * math.cos(2 * math.pi * (u + .06))
    p.local['jaw'] = yaw(5.5 * side * amount) @ pitch(6.5 * down * amount)
    p.shift['jaw'] = np.array([.006 * side, 0, -.003 * down]) * amount
    p.local['head'] = p.local['head'] @ pitch(.5 * down * amount) @ roll(.7 * side * amount)


def ears(p, t, flicks):
    """Zucken: (Zeit, Seite, Stärke). Ein Ohr klappt schnell zurück und federt nach."""
    for start, side, power in flicks:
        u = t - start
        if u < 0 or u > .8:
            continue
        a = power * (math.sin(math.pi * min(u / .16, 1)) if u < .16 else -.28 * math.exp(-(u - .16) * 7) * math.sin((u - .16) * 24))
        s = 1 if side == 'L' else -1
        p.local[f'ear{side}'] = p.local[f'ear{side}'] @ yaw(-s * 34 * a) @ roll(-s * 16 * a)


def tail(p, t, wags):
    for start, power in wags:
        u = t - start
        if u < 0 or u > 1.5:
            continue
        fade = math.sin(math.pi * u / 1.5) ** 2 * power
        for i, n in enumerate(('tail1', 'tail2', 'tail3')):
            p.local[n] = p.local[n] @ roll(17 * fade * math.sin(2 * math.pi * 2.6 * u - i * .75))


def look(p, side, up=0.0, tilt=0.0):
    """Blick zur Seite, vom Halsansatz bis zum Kopf verteilt."""
    for n, k in (('neck1', .16), ('neck2', .24), ('neck3', .26), ('head', .34)):
        p.local[n] = p.local[n] @ yaw(side * k) @ pitch(-up * k) @ roll(tilt * k)


def lower(p, u, reach=0.0, extra=0.0):
    """Kopf senken, u von 0 (aufrecht) bis 1 (Maul am Boden). Der Kopf folgt dem Hals verzögert.

    `extra` beugt den Hals so weit weiter, dass das Maul den Boden trifft (siehe `to_ground`)."""
    a, b = ease(u * 1.12), ease((u - .1) / .9)
    p.local['hips'] = p.local['hips'] @ pitch(1.2 * a)
    p.local['spine2'] = p.local['spine2'] @ pitch(3 * a)
    p.local['chest'] = p.local['chest'] @ pitch(7 * a)
    p.local['neck1'] = p.local['neck1'] @ pitch((49 + extra) * a)
    p.local['neck2'] = p.local['neck2'] @ pitch((32 + extra * .4) * a)
    p.local['neck3'] = p.local['neck3'] @ pitch(13 * b)
    p.local['head'] = p.local['head'] @ pitch((-65 + reach * 4 - extra * .9) * b + 22 * bump(u, 0, .8))
    p.shift['neck1'] = np.array([0, .012, -.02]) * a
    for n in ('neck2', 'neck3', 'head'):
        d = HEAD[n] - HEAD[PARENT[n]]
        p.shift[n] = d * ((.36 + .08 * reach) * a)


def rest_pose(t):
    p = Pose()
    breathe(p, t, 8 / 3)
    sway = wave(t, 8)
    p.shift['hips'] = np.array([.006 * sway, 0, -.001 * sway * sway])
    p.local['hips'] = roll(.8 * sway)
    p.local['chest'] = p.local['chest'] @ roll(-.7 * sway)
    side = curve([(0, 0), (1.1, 0), (2.0, 26), (3.9, 24), (4.9, -12), (6.6, -14), (7.5, 0), (8, 0)])(t)
    up = curve([(0, 0), (1.2, 0), (2.0, 5), (3.8, 3), (4.8, 0), (8, 0)])(t)
    look(p, side, up, side * .15)
    chew(p, t, 8 / 11, curve([(0, 1), (1.4, 1), (1.9, .0), (3.0, 0), (3.4, 1), (8, 1)])(t))
    ears(p, t, [(1.0, 'L', .9), (2.6, 'R', 1), (2.95, 'R', .8), (5.4, 'L', 1), (6.9, 'R', .6)])
    tail(p, t, [(3.6, 1.0)])
    return p


MUZZLE = np.array([0, .565, .668])
GRASS = .022  # so hoch über dem Boden zupft das Maul


def to_ground(t):
    """Wie weit der Hals zusätzlich beugen muss, damit das Maul bei t im Gras liegt."""
    low, high = -25.0, 45.0
    for _ in range(12):
        middle = (low + high) / 2
        p = graze_pose(t, 1.0, middle).solve()
        z = (p.place['head'] + p.world['head'] @ (MUZZLE - HEAD['head']))[2]
        low, high = (middle, high) if z > GRASS else (low, middle)
    return low


def graze_pose(t, u=1.0, extra=None):
    """Zupfen: ansetzen, mit kurzem Ruck abreißen, weiterwandern, kauen."""
    if extra is None:
        extra = to_ground(t)
    p = Pose()
    breathe(p, t, 9 / 3, .8)
    reach = curve([(0, 0), (1, .15), (2.4, 1), (4, .6), (5.4, -.3), (7, .1), (9, 0)])(t)
    side = curve([(0, 0), (1.4, 5), (3, 9), (4.6, 0), (6, -9), (7.6, -5), (9, 0)])(t)
    lower(p, u, reach * u, extra)
    for n, k in (('neck1', .3), ('neck2', .3), ('neck3', .3)):
        p.local[n] = p.local[n] @ yaw(side * k * u)
    lift = 0
    for i in range(12):
        lift += bump(t, i * .75 + .30, .20, 1) if i % 4 != 3 else 0
    p.local['head'] = p.local['head'] @ pitch(-7 * lift * u) @ yaw(3 * lift * u)
    p.local['neck3'] = p.local['neck3'] @ pitch(-1.6 * lift * u)
    chew(p, t, .75, .9)
    ears(p, t, [(1.7, 'L', 1), (2.0, 'L', .7), (4.4, 'R', 1), (7.1, 'L', .8), (7.25, 'R', .8)])
    tail(p, t, [(1.9, .8), (5.6, 1.0)])
    return p


def down_pose(t):
    return graze_pose(0, t / DOWN)


def up_pose(t):
    p = graze_pose(0, 1 - t / UP)
    ears(p, t, [(.75, 'R', .8), (.85, 'L', .6)])
    return p


DOWN, UP = 1.7, 1.35


def walk_pose(t):
    p = Pose()
    beat = t * 12
    turnover = beat / BEAT
    double, single = lambda s: math.sin(4 * math.pi * (turnover - s)), lambda s: math.sin(2 * math.pi * (turnover - s))
    for side, half in (('L', 0), ('R', BEAT / 2)):
        for leg in 'FH':
            p.feet[leg + side] = step(leg, beat + half)
    # Becken: die Seite des schwingenden Hinterbeins sinkt ab, der Rücken schlängelt leicht
    p.shift['hips'] = np.array([.009 * single(.02), 0, .006 * double(.10) - .012])
    p.local['hips'] = yaw(2.6 * single(.42)) @ roll(2.4 * single(.24)) @ pitch(.6 * double(.2))
    p.local['spine1'] = yaw(-1.7 * single(.42)) @ roll(-.9 * single(.24))
    p.local['spine2'] = yaw(-1.7 * single(.42)) @ roll(-.9 * single(.24))
    p.local['chest'] = yaw(-1.2 * single(.45)) @ roll(1.4 * single(.55)) @ pitch(-.7 * double(.28))
    p.local['neck1'] = pitch(5 + 1.3 * double(.36)) @ yaw(1.0 * single(.45))
    p.local['neck2'] = pitch(3 + 1.3 * double(.38)) @ yaw(1.0 * single(.45))
    p.local['neck3'] = pitch(1.0 * double(.41)) @ yaw(.6 * single(.45)) @ roll(-.6 * single(.5))
    p.local['head'] = pitch(-7 - 2.4 * double(.40)) @ yaw(.5 * single(.45))
    for i, n in enumerate(('tail1', 'tail2', 'tail3')):
        p.local[n] = roll((2.5 + i * 1.8) * single(.30 + i * .07)) @ pitch(-1.5 + 1.8 * double(.1 + i * .08))
    for s, n in ((1, 'earL'), (-1, 'earR')):
        p.local[n] = roll(s * 2.5 * double(.55))
    return p


CLIPS = [('ruhe', 8, rest_pose), ('grasen', 9, graze_pose), ('senken', DOWN, down_pose),
         ('heben', UP, up_pose), ('gehen', WALK_TIME, walk_pose)]


# ---- Blender
def load():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.ops.import_scene.gltf(filepath=source)
    sheep = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
    sheep.name = sheep.data.name = 'schaf'
    bpy.context.view_layer.objects.active = sheep
    sheep.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return sheep


def build_rig():
    data = bpy.data.armatures.new('skelett')
    rig = bpy.data.objects.new('skelett', data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for n, p, h, t in JOINTS:
        bone = data.edit_bones.new(n)
        bone.head, bone.tail = blender(h), blender(t)
        if p:
            bone.parent = data.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


def segment_distance(points, a, b):
    d = b - a
    u = np.clip((points - a) @ d / (d @ d), 0, 1)
    return np.linalg.norm(points - a - u[:, None] * d, axis=1), u


def smooth(a, low, high):
    u = np.clip((a - low) / (high - low), 0, 1)
    return u * u * (3 - 2 * u)


def bind(sheep, rig):
    """Gewichte: Wärme auf einem geschlossenen groben Netz, danach übertragen und über die Haut geglättet."""
    proxy = sheep.copy()
    proxy.data = sheep.data.copy()
    bpy.context.scene.collection.objects.link(proxy)
    bpy.ops.object.select_all(action='DESELECT')
    proxy.select_set(True)
    bpy.context.view_layer.objects.active = proxy
    remesh = proxy.modifiers.new('r', 'REMESH')
    remesh.mode, remesh.voxel_size = 'VOXEL', .011
    bpy.ops.object.modifier_apply(modifier='r')
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    for n in ('belly', 'jaw'):
        rig.data.bones[n].use_deform = False
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    mesh = proxy.data
    names = [g.name for g in proxy.vertex_groups]
    coarse = np.zeros((len(mesh.vertices), len(names)))
    for v in mesh.vertices:
        for g in v.groups:
            coarse[v.index, g.group] = g.weight
    spots = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get('co', spots)
    from scipy.spatial import cKDTree
    from scipy.sparse import coo_matrix, diags
    points = np.empty(len(sheep.data.vertices) * 3)
    sheep.data.vertices.foreach_get('co', points)
    points = points.reshape(-1, 3)
    near, index = cKDTree(spots.reshape(-1, 3)).query(points, k=6)
    share = 1 / np.maximum(near, 1e-4)
    share /= share.sum(1, keepdims=True)
    weights = (coarse[index] * share[:, :, None]).sum(1)
    bpy.data.objects.remove(proxy)
    # gleiche Orte (Nähte der UV-Inseln) müssen gleiche Gewichte haben
    _, same = np.unique(np.round(points, 5), axis=0, return_inverse=True)
    same = same.ravel()
    edges = np.empty(len(sheep.data.edges) * 2, dtype=np.int64)
    sheep.data.edges.foreach_get('vertices', edges)
    edges = same[edges.reshape(-1, 2)]
    count = same.max() + 1
    join = coo_matrix((np.ones(len(same)), (same, np.arange(len(same)))), shape=(count, len(same))).tocsr()
    many = np.asarray(join.sum(1)).ravel()
    w = (join @ weights) / many[:, None]
    spot = (join @ points) / many[:, None]
    grid = coo_matrix((np.ones(len(edges) * 2), (np.r_[edges[:, 0], edges[:, 1]], np.r_[edges[:, 1], edges[:, 0]])),
                      shape=(count, count)).tocsr()
    grid.data[:] = 1
    grid = diags(1 / np.maximum(np.asarray(grid.sum(1)).ravel(), 1)) @ grid
    soft = smooth(spot[:, 2], .25, .42)[:, None]   # Beine bleiben straff, Rumpf und Hals werden weich
    for _ in range(26):
        w = w + (grid @ w - w) * (.12 + .5 * soft)
    # Kiefer und Bauch von Hand
    x, f, z = spot[:, 0], -spot[:, 1], spot[:, 2]
    names += ['jaw', 'belly']
    line = .752 - (f - .40) * .42        # Linie vom Kiefergelenk zur Mundspalte
    jaw = smooth(line - z, -.004, .022) * smooth(f, .425, .475) * smooth(z, .60, .645)
    belly = smooth(f, -.33, -.14) * (1 - smooth(f, -.02, .12)) * (1 - smooth(z, .52, .70)) * smooth(z, .28, .36) * .85
    w *= (1 - jaw - belly * (1 - jaw))[:, None]
    w = np.column_stack([w, jaw, belly * (1 - jaw)])
    order = np.sort(w, axis=1)[:, -4][:, None]
    w = np.where(w >= order, w, 0)
    w /= w.sum(1, keepdims=True)
    for n in ('belly', 'jaw'):
        rig.data.bones[n].use_deform = True
    for g in list(sheep.vertex_groups):
        sheep.vertex_groups.remove(g)
    full = w[same]
    for i, n in enumerate(names):
        group = sheep.vertex_groups.new(name=n)
        for v in np.nonzero(full[:, i] > .002)[0]:
            group.add([int(v)], float(full[v, i]), 'REPLACE')
    sheep.parent = rig
    sheep.modifiers.new('skelett', 'ARMATURE').object = rig


def far_copy(sheep):
    """Gröbere Fassung für die Ferne, gleiche Gewichte und Textur."""
    far = sheep.copy()
    far.data = sheep.data.copy()
    far.name = far.data.name = 'schaf-fern'
    bpy.context.scene.collection.objects.link(far)
    simple = far.modifiers.new('d', 'DECIMATE')
    simple.ratio = FAR
    bpy.ops.object.select_all(action='DESELECT')
    far.select_set(True)
    bpy.context.view_layer.objects.active = far
    bpy.ops.object.modifier_move_to_index(modifier='d', index=0)
    bpy.ops.object.modifier_apply(modifier='d')


def key(rig, name, length, pose):
    action = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = action
    frames = max(2, round(length * FPS))
    worst = 0
    before = {}
    for i in range(frames + 1):
        p = pose(i / frames * length)
        p.solve()
        worst = max(worst, p.reach)
        for n, parent, _, _ in JOINTS:
            bone = rig.pose.bones[n]
            bone.rotation_mode = 'QUATERNION'
            base = np.array(rig.data.bones[n].matrix_local.to_3x3())
            up = p.world[parent] if parent else np.eye(3)
            delta = FLIP @ up.T @ p.world[n] @ FLIP
            q = Matrix(base.T @ delta @ base).to_quaternion()
            if n in before and before[n].dot(q) < 0:
                q.negate()
            before[n] = q.copy()
            bone.rotation_quaternion = q
            expected = p.place[parent] + up @ (HEAD[n] - HEAD[parent]) if parent else HEAD[n]
            offset = FLIP @ up.T @ (p.place[n] - expected)
            bone.location = Vector(base.T @ offset)
            bone.keyframe_insert('rotation_quaternion', frame=i)
            if n in MOVING:
                bone.keyframe_insert('location', frame=i)
            if n == 'belly':
                sx, sf, sz = p.scale.get(n, (1, 1, 1))
                bone.scale = (sx, sz, sf)
                bone.keyframe_insert('scale', frame=i)
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, action).name = name
    rig.animation_data.action = None
    print(f'{name}: {length:.2f} s, Beine gestreckt bis {worst:.3f}')


MOVING = ('hips', 'neck1', 'neck2', 'neck3', 'head', 'jaw')


def main():
    sheep = load()
    rig = build_rig()
    bind(sheep, rig)
    far_copy(sheep)
    for clip in CLIPS:
        key(rig, *clip)
    if rest:
        bpy.ops.wm.save_as_mainfile(filepath=rest[0])
    bpy.ops.export_scene.gltf(filepath=target, export_format='GLB', export_animation_mode='NLA_TRACKS',
                              export_image_format='JPEG', export_image_quality=92, export_force_sampling=True,
                              export_optimize_animation_size=True, export_skins=True)


if __name__ == '__main__':
    main()
