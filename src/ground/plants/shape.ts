/**
 * Baut Bäume, Sträucher und Hecken als Rohdaten: Äste aus Röhren, Laub aus Zweigkarten.
 * Bei Bäumen und lockeren Sträuchern kommen Äste und Karten gewachsen aus public/ground/plants.bin
 * (tools/plants/village.py), dichte Formen und Hecken entstehen hier.
 * Reine Rechnung ohne three.js, läuft im Worker.
 */

import { BARKS, LEAVES } from '../../core/texture-sets.ts';
import sprigs from '../../../tools/plants/sprigs.json' with { type: 'json' };

export { BARKS, LEAVES };
export type Leaf = (typeof LEAVES)[number];
export type Bark = (typeof BARKS)[number];

type Vec = [number, number, number];
type Crown = 'round' | 'oval' | 'cone' | 'column' | 'umbrella' | 'bush' | 'box';

export interface Species {
  /** Maße, für die die Form gebaut ist; der Bestand wird darauf skaliert */
  height: number;
  radius: number;
  crown: Crown;
  /** Beginn der Krone in Anteilen der Höhe */
  base: number;
  leaf: Leaf;
  bark: Bark;
  /** Kantenlänge der Zweigkarten in Metern und ihre Anzahl in der nahen Stufe */
  card: number;
  cards: number;
  /** Anteil der Karten, die an der Kronenhaut statt an Ästen sitzen */
  shell: number;
  /** Stammradius am Boden */
  trunk: number;
  branches: number;
  /** Anstieg der Äste unten und oben, in Grad über der Waagerechten */
  rise: [number, number];
  /** Laubfarbe in linearem RGB und Farbe der Rinde */
  color: Vec;
  barkColor: Vec;
  /** Herabhängende Zweige, 0 bis 1 */
  droop: number;
  /** Undurchsichtiger Kern gegen Durchblicke, Anteil des Kronenradius */
  core: number;
}

const tree = (s: Partial<Species> & Pick<Species, 'height' | 'radius' | 'leaf' | 'color'>): Species => ({
  crown: 'round', base: 0.2, bark: 'oak', card: s.height * 0.085, cards: 1700, shell: 0.5, trunk: s.height * 0.017,
  branches: 22, rise: [25, 70], barkColor: [0.118, 0.12, 0.118], droop: 0.25, core: 0, ...s,
});
const conifer = (s: Partial<Species> & Pick<Species, 'height' | 'radius'>): Species =>
  tree({ crown: 'cone', leaf: 'spruce', color: [0.045, 0.078, 0.033], bark: 'pine', base: 0.06, shell: 0, branches: 120, rise: [-14, 35], droop: 0.35, trunk: s.height * 0.012, barkColor: [0.105, 0.1, 0.092], ...s });
const bush = (s: Partial<Species> & Pick<Species, 'height' | 'radius' | 'leaf' | 'color'>): Species =>
  tree({ crown: 'bush', base: 0, shell: 0.72, trunk: 0.018, branches: 14, rise: [35, 80], cards: 420, card: s.height * 0.27, bark: 'willow', droop: 0.1, core: 0.55, ...s });

export const SPECIES = {
  linden: tree({ height: 20, radius: 5.6, leaf: 'linden', color: [0.108, 0.188, 0.039], base: 0.14, crown: 'oval', cards: 7000, card: 0.8 }),
  maple: tree({ height: 15, radius: 5.2, leaf: 'oak', color: [0.099, 0.177, 0.036], base: 0.17, cards: 6100, card: 0.72 }),
  ash: tree({ height: 22, radius: 5, leaf: 'ash', color: [0.114, 0.192, 0.051], crown: 'oval', base: 0.22, rise: [40, 75], cards: 6700, card: 0.9, bark: 'willow', barkColor: [0.2, 0.19, 0.16] }),
  birch: tree({ height: 16, radius: 3.7, leaf: 'birch', color: [0.132, 0.21, 0.054], crown: 'oval', base: 0.2, bark: 'birch', barkColor: [0.42, 0.41, 0.38], droop: 0.85, rise: [40, 75], cards: 4025, card: 0.83, trunk: 0.17 }),
  round: tree({ height: 8, radius: 3, leaf: 'linden', color: [0.099, 0.18, 0.039], base: 0.22, cards: 2625, card: 0.58, trunk: 0.13 }),
  apple: tree({ height: 5, radius: 2.4, leaf: 'fruit', color: [0.105, 0.173, 0.048], base: 0.26, cards: 2275, card: 0.43, trunk: 0.11, branches: 16, rise: [15, 60], barkColor: [0.135, 0.135, 0.125] }),
  cherry: tree({ height: 6.5, radius: 2.3, leaf: 'fruit', color: [0.09, 0.162, 0.036], base: 0.22, cards: 2450, card: 0.48, trunk: 0.12, rise: [40, 70], crown: 'oval', bark: 'willow', barkColor: [0.15, 0.11, 0.09] }),
  spruce: conifer({ height: 20, radius: 3.7, cards: 4025, card: 1.12 }),
  youngSpruce: conifer({ height: 9, radius: 2.3, cards: 2625, card: 0.68, color: [0.054, 0.093, 0.045], branches: 90 }),
  pine: tree({ height: 18, radius: 4, leaf: 'pine', color: [0.068, 0.108, 0.045], crown: 'umbrella', base: 0.42, bark: 'pine', barkColor: [0.17, 0.115, 0.082], branches: 26, rise: [5, 50], cards: 2625, card: 0.97, shell: 0.3, droop: 0 }),
  thuja: conifer({ height: 6, radius: 1.1, crown: 'column', leaf: 'thuja', color: [0.06, 0.099, 0.033], base: 0.01, cards: 1575, card: 0.45, shell: 1, branches: 0, core: 0.72 }),
  privet: bush({ height: 1.9, radius: 1, leaf: 'privet', color: [0.099, 0.173, 0.036], cards: 840, card: 0.36 }),
  hazel: bush({ height: 2.3, radius: 1.1, leaf: 'birch', color: [0.112, 0.192, 0.045], shell: 0.5, cards: 940, card: 0.46, core: 0.35 }),
  laurel: bush({ height: 1.7, radius: 0.95, leaf: 'laurel', color: [0.069, 0.135, 0.03], cards: 700, card: 0.36 }),
  yew: bush({ height: 1.6, radius: 0.85, leaf: 'spruce', color: [0.039, 0.069, 0.027], shell: 0.9, cards: 860, core: 0.75, card: 0.28 }),
  /** Flaches dichtes Polster, etwa Kriechwacholder oder Zwergmispel, aus der Luft braungrün */
  cushion: bush({ height: 0.42, radius: 0.95, leaf: 'privet', color: [0.098, 0.105, 0.036], shell: 1, branches: 0, cards: 1100, card: 0.17, core: 0.8, trunk: 0.01 }),
  redleaf: bush({ height: 1.6, radius: 0.85, leaf: 'fruit', color: [0.128, 0.045, 0.039], cards: 850, card: 0.3 }),
  hedgeThuja: bush({ height: 1.7, radius: 0.5, crown: 'box', leaf: 'thuja', color: [0.06, 0.102, 0.032], shell: 1, branches: 0, cards: 400, card: 0.4, core: 0.6 }),
  hedgePrivet: bush({ height: 1.5, radius: 0.5, crown: 'box', leaf: 'privet', color: [0.133, 0.228, 0.066], shell: 1, branches: 0, cards: 760, card: 0.38, core: 0.5 }),
  hedgeBeech: bush({ height: 1.7, radius: 0.5, crown: 'box', leaf: 'birch', color: [0.105, 0.183, 0.042], shell: 1, branches: 0, cards: 500, card: 0.36, core: 0.55 }),
  hedgeLaurel: bush({ height: 1.6, radius: 0.5, crown: 'box', leaf: 'laurel', color: [0.072, 0.141, 0.03], shell: 1, branches: 0, cards: 330, card: 0.42, core: 0.55 }),
} as const satisfies Record<string, Species>;
export type SpeciesName = keyof typeof SPECIES;
export const SPECIES_NAMES = Object.keys(SPECIES) as SpeciesName[];

/**
 * Zweite Wuchsform häufiger Arten. Maße, Blatt und Rinde bleiben wie in SPECIES, damit beide sich
 * Material und Bestand teilen; jede weitere Form kostet bis zu vier Zeichenaufrufe im Bild.
 */
type Growth = Partial<Pick<Species, 'crown' | 'base' | 'rise' | 'droop' | 'branches'>>;
const SECOND: Partial<Record<SpeciesName, Growth>> = {
  maple: { crown: 'oval', base: 0.25, rise: [38, 78], branches: 18 },
  birch: { crown: 'round', base: 0.13, rise: [28, 66], droop: 1 },
  round: { crown: 'oval', base: 0.3, rise: [35, 75], branches: 18 },
  apple: { crown: 'umbrella', base: 0.32, rise: [2, 48], branches: 13 },
  cherry: { crown: 'round', base: 0.3, rise: [18, 62], branches: 17 },
  spruce: { base: 0.14, rise: [-22, 30], branches: 96, droop: 0.6 },
};

/** Knie- bis hüfthohe Hecken haben eine eigene Form, sonst wäre ihr Laub auf halbe Höhe gestaucht. */
export const LOW_HEDGE = 1.15;
const LOW: Partial<Record<SpeciesName, Partial<Species>>> = {
  hedgePrivet: { height: 0.85, card: 0.33, cards: 700 },
  hedgeThuja: { height: 0.9, card: 0.32, cards: 330 },
};

/** Hecken aus einzelnen Blättern in der nahen Stufe: Blätter je Zweigkarte und ihr Maßstab gegenüber der Karte */
const SINGLE: Partial<Record<Leaf, { plan: SprigPlan; take: number; size: number }>> = {
  privet: { plan: sprigs.privet, take: 24, size: 1.35 },
  birch: { plan: sprigs.birch, take: 26, size: 1.35 },
  laurel: { plan: sprigs.laurel, take: 16, size: 1.1 },
};
/** Dahinter bleibt dieser Anteil der Karten stehen, so weit (m) nach innen gerückt und dunkler. */
const BEHIND = { share: 0.75, inset: 0.08, shade: 0.85 };
/** Einzelne Blätter fangen mehr Licht als der Zweig, auf dem sie sich gegenseitig verdecken. */
const BRIGHTER = 1.7;
/** Karten, deren Spitze dunkler liegt, bekommen keine einzelnen Blätter. */
const HIDDEN = 0.5;
/** Trieb, an dem die Blätter sitzen: Breite am Fuß in Metern und die Stelle im Zweigbild, die nur Stiel zeigt */
const SHOOT = { width: 0.009, u: 0.5, v: 0.012 };
/** Längs von Stiel bis Spitze, quer in halben Breiten: eine Raute, am Mittelnerv gefaltet. */
const OUTLINE = [[0, 0], [0.45, 1.12], [1, 0], [0.45, -1.12]] as const;
/** `finer` auf der Stufe `mac` */
export const NEAR_FINER = 1.35;
/** Lage der Blätter auf einem Zweigbild, siehe tools/plants/leaves.py: Stiel x, y, Spitze x, y, Breite, y nach unten */
interface SprigPlan {
  leaves: number[][];
  pictures: number[][];
}

export interface Form {
  species: SpeciesName;
  shape: Species;
  seed: number;
}
const first = SPECIES_NAMES.map((species, i): Form => ({ species, shape: SPECIES[species], seed: 101 + i * 37 }));
const isBox = ({ shape }: Form): boolean => shape.crown === 'box';
const upright = [
  ...first.filter((form) => !isBox(form)),
  ...first.flatMap(({ species, shape, seed }): Form[] => (SECOND[species] ? [{ species, shape: { ...shape, ...SECOND[species] }, seed: seed + 5000 }] : [])),
];
/** Alle Formen; ihre Nummer steht im Bestand. Hecken stehen am Ende, denn sie haben kein Fernbild. */
export const FORMS: readonly Form[] = [
  ...upright, ...first.filter(isBox),
  ...first.filter(({ species }) => LOW[species]).map((form): Form => ({ ...form, shape: { ...form.shape, ...LOW[form.species] }, seed: form.seed + 7000 })),
];
/** Zeilen im Bildbogen der Ferne */
export const FAR_FORMS = upright.length;
/** Nummern der Formen je Art, die erste ist die Grundform. */
export const FORMS_OF = Object.fromEntries(
  SPECIES_NAMES.map((name) => [name, FORMS.flatMap((form, i) => (form.species === name ? [i] : []))]),
) as Record<SpeciesName, number[]>;

/** Ein Heckenstück ist so lang wie breit und wird entlang der Hecke aneinandergereiht. */
export const HEDGE_PIECE = 1;

export interface PlantMesh {
  position: Float32Array<ArrayBuffer>;
  normal: Float32Array<ArrayBuffer>;
  uv: Float32Array<ArrayBuffer>;
  /** Ebene im Texturstapel, Verdeckung, Zufall, Blattkarte 1 · Kern 0 (nur Laub) */
  extra: Float32Array<ArrayBuffer>;
  index: Uint32Array<ArrayBuffer>;
}
export interface PlantLevel {
  leaves: PlantMesh;
  wood: PlantMesh | null;
}

class Builder {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  extra: number[] = [];
  index: number[] = [];
  vertex(p: Vec, n: Vec, u: number, v: number, extra: readonly number[]): number {
    this.position.push(...p);
    this.normal.push(...n);
    this.uv.push(u, v);
    this.extra.push(...extra);
    return this.uv.length / 2 - 1;
  }
  done(): PlantMesh {
    return {
      position: new Float32Array(this.position), normal: new Float32Array(this.normal), uv: new Float32Array(this.uv),
      extra: new Float32Array(this.extra), index: new Uint32Array(this.index),
    };
  }
}

const add = (a: Vec, b: Vec, s = 1): Vec => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function generator(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Kronenradius in Anteilen je Höhe innerhalb der Krone (0 unten, 1 oben) für die Formen, die hier entstehen. */
function profile(crown: Crown, t: number): number {
  if (crown === 'box') return 1;
  if (t <= 0 || t >= 1) return t <= 0 ? 0.8 : 0;
  if (crown === 'column') return Math.min(1, 0.72 + t * 1.6) * (1 - t ** 2.6) ** 0.75;
  if (crown === 'cone') return 1 - t;
  return Math.sqrt(Math.max(1 - ((t - 0.4) / (t < 0.4 ? 0.75 : 0.6)) ** 2, 0));
}

interface Card {
  at: Vec;
  /** Wuchsrichtung und Flächennormale */
  along: Vec;
  face: Vec;
  size: number;
}
interface Limb {
  points: Vec[];
  radius: number;
  level: number;
}

/** Eine gewachsene Form: Äste als Linienzüge, Zweigkarten in zufälliger Reihenfolge */
export interface Grown {
  /** Dicke am Punkt in Metern, `shade` Umgebungslicht von 0 bis 1 */
  limbs: { at: Vec; radius: number; shade: number }[][];
  /** `light` zeigt dorthin, wo die Krone offen ist; `foot` und `head` sind das Umgebungslicht an Stiel und Spitze */
  cards: (Card & { light: Vec; foot: number; head: number })[];
}
interface GrownHead {
  scale: number;
  limbs: number[];
  cards: number;
}

/** Liest plants.bin: je Form in der Reihenfolge von FORMS eine gewachsene Pflanze oder null. */
export function readGrown(file: ArrayBuffer): (Grown | null)[] {
  const length = new DataView(file).getUint32(0, true);
  const heads = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length))) as (GrownHead | null)[];
  const numbers = new Int16Array(file, 4 + length);
  let from = 0;
  const next = (): number => numbers[from++]! / 32767;
  const vec = (scale = 1): Vec => [next() * scale, next() * scale, next() * scale];
  return heads.map((head, i) => {
    if (!head) return null;
    const { trunk } = FORMS[i]!.shape;
    const limbs = head.limbs.map((count) => Array.from({ length: count }, () => ({ at: vec(head.scale), radius: next() * 2 * trunk, shade: next() })));
    const cards = Array.from({ length: head.cards }, () => ({ at: vec(head.scale), along: vec(), face: vec(), light: vec(), size: next() * head.scale, foot: next(), head: next() }));
    if (from > numbers.length) throw new Error('plants.bin ist zu kurz, bitte tools/plants/village.py neu ausführen');
    return { limbs, cards };
  });
}

/** Umgebungslicht im Laub: ganz innen bleibt etwas übrig, sonst wird die Krone schwarz. */
const lit = (light: number): number => 0.24 + 0.76 * light;

/** Zweigkarten eines Baums in der mittleren Stufe. Weniger und dafür größere Karten sähen auf 40 m aus wie handtellergroße Klötze. */
export const MIDDLE_CARDS = 2000;
/** Fläche des Laubs in der mittleren Stufe gegenüber der nahen */
const MIDDLE_COVER = 0.7;
/**
 * Büsche und Hecken in der mittleren Stufe, die schon wenige Meter vor der Kamera beginnt: Anteil der Karten der
 * nahen Stufe auf `mac` und die Fläche, die sie zusammen decken. Bei weniger Karten wären die Blätter doppelt so groß wie davor.
 */
const DENSE_MIDDLE = { share: 0.74, cover: 0.93 };
const denseMiddle = (finer: number): [share: number, grow: number] => {
  const share = Math.min(1, DENSE_MIDDLE.share * finer);
  return [share, Math.sqrt(DENSE_MIDDLE.cover / share)];
};

export function buildGrown(species: Species, seed: number, { limbs, cards }: Grown, middle = MIDDLE_CARDS): PlantLevel[] {
  const random = generator(seed);
  const layer = LEAVES.indexOf(species.leaf);
  const bark = BARKS.indexOf(species.bark);
  const isBush = species.crown === 'bush';
  const sidesOf = (radius: number, near: boolean): number => {
    const share = radius / species.trunk;
    if (isBush) return near ? (share > 0.45 ? 4 : 3) : share > 0.7 ? 3 : 0;
    if (near) return share > 0.5 ? 10 : share > 0.16 ? 5 : 3;
    return share > 0.5 ? 6 : share > 0.3 ? 3 : 0;
  };
  const level = (share: number, grow: number, near: boolean): PlantLevel => {
    const leaves = new Builder();
    for (const { at, along, face, light, size, foot, head } of cards.slice(0, Math.round(cards.length * share))) {
      const s = size * grow;
      const side = cross(along, face);
      const seedling = random();
      const flip = random() < 0.5 ? 1 : -1;
      const facing: Vec = dot(face, light) < 0 ? [-face[0], -face[1], -face[2]] : face;
      const normal = unit(mix(facing, light, 0.55));
      const [a, b, c, d] = [0, 1].flatMap((v) => [-0.5, 0.5].map((u) => {
        const p = add(add(add(at, along, s * (v - 0.08)), side, u * s * flip), face, -0.12 * s * v);
        return leaves.vertex(p, normal, u + 0.5, v, [layer, lit(v ? head : foot), seedling, 1]);
      })) as [number, number, number, number];
      leaves.index.push(a, b, c, b, d, c);
    }
    const wood = new Builder();
    for (const points of limbs) {
      const sides = sidesOf(points[1]!.radius, near);
      if (sides > 0) grownTube(wood, points, sides, bark);
    }
    return { leaves: leaves.done(), wood: wood.index.length ? wood.done() : null };
  };
  if (isBush) return [level(1, 1, true), level(...denseMiddle(middle / MIDDLE_CARDS), false)];
  const share = Math.min(1, middle / Math.max(cards.length, 1));
  return [level(1, 1, true), species.height > 4 ? level(share, Math.sqrt(MIDDLE_COVER / share), false) : level(0.3, 1.6, false)];
}

function grownTube(out: Builder, points: Grown['limbs'][number], sides: number, bark: number): void {
  const around = Math.max(1, Math.round((points[0]!.radius * 2 * Math.PI) / 0.5));
  let along = 0;
  let before: number[] | null = null;
  let side: Vec = [1, 0, 0];
  points.forEach(({ at, radius, shade }, i) => {
    const d = unit(add(points[Math.min(i + 1, points.length - 1)]!.at, points[Math.max(i - 1, 0)]!.at, -1));
    // Die Naht läuft mit dem Ast mit, sonst verdreht sich das Rohr
    if (i === 0) side = cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]);
    side = unit(add(side, d, -dot(side, d)));
    const up = cross(side, d);
    if (i > 0) along += Math.hypot(...add(at, points[i - 1]!.at, -1));
    const ring = Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * Math.PI * 2;
      const n = add([side[0] * Math.cos(a), side[1] * Math.cos(a), side[2] * Math.cos(a)], up, Math.sin(a));
      return out.vertex(add(at, n, radius), n, (k / sides) * around, along / 0.9, [bark, lit(shade), 0, 0]);
    });
    if (before) for (let k = 0; k < sides; k++) out.index.push(before[k]!, ring[k]!, before[k + 1]!, before[k + 1]!, ring[k]!, ring[k + 1]!);
    before = ring;
  });
}

/**
 * Dichte Büsche, Säulen und Heckenstücke; Bäume nur als schlichter Ersatz, wenn plants.bin fehlt.
 * `finer`: so viel mehr und dafür kleinere einzelne Blätter, gleich dicht
 */
export function buildPlant(species: Species, seed: number, finer = 1): PlantLevel[] {
  const random = generator(seed);
  const between = (a: number, b: number) => a + (b - a) * random();
  const { height: H, radius: R, crown, base } = species;
  const bottom = base * H;
  // Buckel in der Krone, sonst sieht jeder Baum aus wie eine Kugel.
  const bumps = Array.from({ length: 9 }, () => ({ angle: random() * Math.PI * 2, t: random(), size: between(-0.2, 0.16) }));
  const reach = (y: number, angle: number): number => {
    const t = (y - bottom) / (H - bottom);
    let r = R * profile(crown, t);
    for (const b of bumps) {
      const d = Math.abs(Math.atan2(Math.sin(angle - b.angle), Math.cos(angle - b.angle))) / 0.8;
      const v = Math.abs(t - b.t) / 0.2;
      r *= 1 + b.size * Math.exp(-(d * d + v * v)) * (crown === 'column' ? 0.5 : 1);
    }
    return r;
  };
  /** 1 an der Schnittfläche einer Hecke, darüber bei freien Trieben, 0 tief im Inneren */
  const hedgeDepth = (p: Vec): number => {
    const h = p[1] / H;
    const from = Math.max(Math.abs(p[0]) / R - hedgeWidth(h, p[2], Math.sign(p[0])), h - hedgeTop(p[0] / R, p[2])) * R;
    return Math.min(Math.max(1 + from / 0.24, 0), 1.12) * (0.72 + 0.28 * Math.min(Math.max(h / 0.4, 0), 1));
  };
  const inside = (p: Vec): number => Math.hypot(p[0], p[2]) / Math.max(reach(p[1], Math.atan2(p[2], p[0])), 0.01);

  const limbs: Limb[] = [];
  const cards: Card[] = [];
  const limb = (from: Vec, direction: Vec, length: number, radius: number, level: number, curve: number, wander: number, steps: number): Vec[] => {
    const points = [from];
    let d = unit(direction);
    let p = from;
    for (let i = 0; i < steps; i++) {
      d = unit([d[0] + between(-wander, wander), d[1] + curve / steps + between(-wander, wander) * 0.5, d[2] + between(-wander, wander)]);
      p = add(p, d, length / steps);
      points.push(p);
    }
    limbs.push({ points, radius, level });
    return points;
  };
  const card = (at: Vec, along: Vec, size: number, up = 0.6): void => {
    const out = unit([at[0], (at[1] - bottom - (H - bottom) * 0.4) * 0.6, at[2]]);
    const drooped = unit(add(along, [0, -species.droop, 0], between(0.2, 1)));
    const wish = unit(add(add(out, [0, up, 0]), [between(-0.6, 0.6), between(-0.4, 0.4), between(-0.6, 0.6)]));
    const face = unit(add(wish, drooped, -dot(wish, drooped)));
    cards.push({ at, along: drooped, face, size: size * between(0.72, 1.2) });
  };

  const isBush = crown === 'bush';
  const onBranches = Math.round(species.cards * (1 - species.shell));
  if (isBush) {
    for (let i = 0; i < species.branches; i++) {
      const angle = i * 2.4 + random();
      const rise = (between(...species.rise) * Math.PI) / 180;
      const d: Vec = [Math.cos(angle) * Math.cos(rise), Math.sin(rise), Math.sin(angle) * Math.cos(rise)];
      const from: Vec = [Math.cos(angle) * 0.08, -0.03, Math.sin(angle) * 0.08];
      let l = 0.2;
      while (l < H * 1.2 && inside(add(from, d, l)) < 0.95 && from[1] + d[1] * l < H * 0.95) l += 0.05;
      const points = limb(from, d, l, species.trunk * between(0.7, 1.1), 1, 0.1, 0.12, 5);
      for (let k = 0; k < onBranches / species.branches; k++) {
        const f = Math.min(between(0.2, 1) * (points.length - 1), points.length - 1.001);
        const a = points[Math.floor(f)]!, b = points[Math.floor(f) + 1]!;
        card(mix(a, b, f % 1), unit(add(add(b, a, -1), [between(-0.3, 0.3), 0.1, between(-0.3, 0.3)])), species.card);
      }
    }
  }
  const onShell = species.cards - (isBush && species.branches > 0 ? onBranches : 0);
  if (crown === 'box') {
    boxCards(species, onShell, random, cards);
    // Stämmchen, zwischen denen man am Fuß ins Dunkle sieht
    for (let i = 0; i < 9; i++) {
      const way = i % 2 ? 1 : -1;
      const from: Vec = [way * R * between(0.3, 0.52), -0.03, ((i + random()) / 9 - 0.5) * HEDGE_PIECE];
      limb(from, [way * between(-0.1, 0.35), 1, between(-0.35, 0.35)], Math.min(H * 0.5, 0.5), between(0.006, 0.013), 1, 0, 0.14, 4);
    }
  } else {
    if (!isBush && species.branches > 0) limb([0, -0.05, 0], [0, 1, 0], H * 0.75, species.trunk, 0, 0, 0.04, 8);
    // Kronenhaut: gleichmäßig nach Fläche verteilt
    let made = 0;
    for (let guard = 0; made < onShell && guard < onShell * 20; guard++) {
      const t = random();
      const share = profile(crown, t);
      if (random() > share + 0.12) continue;
      const y = bottom + t * (H - bottom);
      const angle = random() * Math.PI * 2;
      const r = reach(y, angle) * between(crown === 'column' ? 0.72 : 0.55, 0.86);
      const slope = (profile(crown, Math.min(t + 0.04, 0.99)) - profile(crown, Math.max(t - 0.04, 0.01))) * R / (0.08 * (H - bottom));
      const out = unit([Math.cos(angle), -slope * 0.8, Math.sin(angle)]);
      const upward = crown === 'column' ? 2.4 : crown === 'bush' ? 0.9 : 0.35;
      const along = unit([out[0] + between(-0.5, 0.5), out[1] + upward + between(-0.3, 0.3), out[2] + between(-0.5, 0.5)]);
      card([Math.cos(angle) * r, Math.max(y - species.card * 0.35, 0), Math.sin(angle) * r], along, species.card, 0.25);
      made++;
    }
  }

  // Karten mischen, damit jede Teilmenge die ganze Krone füllt.
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
  const layer = LEAVES.indexOf(species.leaf);
  const big = H > 4;
  const dense = isBush || crown === 'column';
  const center: Vec = [0, bottom + (H - bottom) * 0.38, 0];
  const level = (near: boolean, share: number, grow: number, sides: readonly number[]): PlantLevel => {
    const leaves = new Builder();
    // Mit weniger Zweigen schiene der Kern eines Buschs durch die Lücken.
    if (species.core > 0) core(dense && !near ? { ...species, core: species.core * 0.7 } : species, leaves, layer, reach, bottom);
    const single = crown === 'box' && near ? SINGLE[species.leaf] : undefined;
    const shadeAt = (p: Vec): number => {
      const depth = crown === 'box' ? hedgeDepth(p) : Math.min(inside(p), 1.15);
      return Math.min((crown === 'box' ? 0.12 : 0.3) + (crown === 'box' ? 0.93 : 0.75) * depth ** 1.7, crown === 'box' ? 1.12 : 1) * (crown === 'box' ? 1 : 0.78 + 0.22 * Math.min((p[1] - bottom) / (H - bottom) * 2, 1));
    };
    const outward = (p: Vec): Vec =>
      crown === 'box' ? unit([Math.sign(p[0]) * 0.8, p[1] > H * 0.9 ? 1 : 0.25, 0]) : unit([p[0] - center[0], (p[1] - center[1]) * 0.8, p[2] - center[2]]);
    for (const { at, along, face, size } of cards.slice(0, Math.round(cards.length * (single ? BEHIND.share : share)))) {
      const s = size * grow;
      const side = cross(along, face);
      const start = add(add(at, along, -s * 0.08), outward(at), single ? -BEHIND.inset : 0);
      const seedling = random();
      const flip = random() < 0.5 ? 1 : -1;
      const rows = near && !big ? [0, 0.55, 1] : [0, 1];
      const ids = rows.flatMap((v) => [-0.5, 0.5].map((u) => {
        // Zur Spitze hin leicht gebogen
        const p = add(add(add(start, along, s * v * (1 - 0.06 * v)), side, u * s * flip), face, -0.16 * s * v * v);
        const sphere = outward(p);
        const facing: Vec = dot(face, sphere) < 0 ? [-face[0], -face[1], -face[2]] : face;
        return leaves.vertex(p, unit(mix(facing, sphere, crown === 'box' ? 0.42 : 0.55)), u + 0.5, v, [layer, shadeAt(p) * (single ? BEHIND.shade : 1), seedling, 1]);
      }));
      for (let r = 0; r + 1 < rows.length; r++) {
        const [a, b, c, d] = ids.slice(r * 2, r * 2 + 4) as [number, number, number, number];
        leaves.index.push(a, b, c, b, d, c);
      }
    }
    if (single) singleLeaves(leaves, cards, { ...single, take: Math.round(single.take * finer), size: single.size / Math.sqrt(finer) }, layer, random, shadeAt, outward);
    const wood = new Builder();
    const bark = BARKS.indexOf(species.bark);
    for (const l of limbs) {
      const n = sides[l.level] ?? 0;
      if (n > 0) tube(wood, l, n, bark, inside, species);
    }
    return { leaves: leaves.done(), wood: wood.index.length ? wood.done() : null };
  };
  const middle: [number, number] = dense || crown === 'box' ? denseMiddle(finer / NEAR_FINER) : big ? [0.17, 2] : [0.3, 1.6];
  return [
    level(true, 1, 1, crown === 'box' ? [0, 3, 0] : [8, 4, 3]),
    level(false, ...middle, [5, 0, 0]),
    // Hecken bleiben auch in der Ferne Netze: fast nur noch der Kasten.
    ...(crown === 'box' ? [level(false, 0.16, 1.35, [0, 0, 0])] : []),
  ];
}

/** Einzelne Blätter an den Zweigen der Karten, jedes am Mittelnerv gefaltet und für sich gekippt. */
function singleLeaves(
  out: Builder, cards: readonly Card[], { plan, take, size: larger }: NonNullable<(typeof SINGLE)[Leaf]>, layer: number,
  random: () => number, shadeAt: (p: Vec) => number, outward: (p: Vec) => Vec,
): void {
  const spread = (a: number): number => (random() * 2 - 1) * a;
  for (const { at, along, face, size } of cards) {
    const side = cross(along, face);
    const open = shadeAt(add(at, along, size * 0.7));
    // Tief im Inneren sieht man nur die Karten dahinter.
    if (open < HIDDEN) continue;
    // Was über den Schnitt hinausragt, ist ein junger Trieb mit Blättern dicht am Stiel.
    const narrow = open > 1 ? 0.3 : 1;
    const count = open > 1 ? Math.round(take * 1.5) : take;
    const onCard = (x: number, y: number): Vec => add(add(add(at, along, size * (0.92 - y)), side, (x - 0.5) * size * narrow), face, -0.16 * size * (1 - y) ** 2);
    // Ohne den Trieb schwebten die Blätter, die oben über den Schnitt hinausstehen.
    const shoot = [onCard(0.5 - SHOOT.width / size / narrow / 2, 1), onCard(0.5 + SHOOT.width / size / narrow / 2, 1), onCard(0.5, 0.3)]
      .map((p) => out.vertex(p, outward(p), SHOOT.u, SHOOT.v, [layer, shadeAt(p), 0.5, 1]));
    out.index.push(...shoot);
    // Reihum genommen, damit sich die Blätter über den ganzen Zweig verteilen
    const step = plan.leaves.length / count;
    const tone = random() * 0.3;
    const start = random() * plan.leaves.length;
    for (let k = 0; k < count; k++) {
      const [x0, y0, x1, y1] = plan.leaves[Math.floor(start + k * step) % plan.leaves.length]! as [number, number, number, number];
      const root = onCard(x0, y0);
      const way = add(onCard(x1, y1), root, -1);
      // Die Breite des Triebs darf das Blatt nicht verkürzen
      const length = Math.hypot(x1 - x0, y1 - y0) * size * larger * (0.65 + 0.55 * random() ** 0.7);
      let d = unit(way);
      let across = unit(cross(d, face));
      let up = cross(across, d);
      // Aus der Karte heraus kippen und um die eigene Achse drehen, dazu etwas zum Licht
      const light = outward(root);
      d = unit(add(add(d, up, spread(0.7)), light, 0.35));
      across = add(across, up, spread(0.8));
      across = unit(add(across, d, -dot(across, d)));
      up = cross(across, d);
      const [px, py, qx, qy, wide] = plan.pictures[Math.floor(random() * plan.pictures.length)]! as [number, number, number, number, number];
      const half = wide / 2 / Math.hypot(qx - px, qy - py);
      const fold = 0.12 + random() * 0.28;
      const bend = 0.1 + random() * 0.18;
      // Junge Triebe sind gelbgrün, altes Laub dunkler und blauer.
      const seedling = random() * 0.4 + tone + (open > 1 ? 0.3 : 0);
      const ids = OUTLINE.map(([l, w]) => {
        const p = add(add(add(root, d, l * length), across, w * half * length), up, (Math.abs(w) * half * fold - l * l * bend) * length);
        const lit = unit(add(add(up, across, -Math.sign(w) * fold), d, 2 * l * bend));
        const facing: Vec = dot(lit, light) < 0 ? [-lit[0], -lit[1], -lit[2]] : lit;
        // Etwas innerhalb der Blattkante lesen, dahinter liegt schon das Nachbarblatt
        const f = 0.05 + l * 0.85, g = w * half * 0.8;
        return out.vertex(p, unit(mix(facing, light, 0.42)), px + (qx - px) * f - (qy - py) * g, 1 - (py + (qy - py) * f + (qx - px) * g), [layer, shadeAt(p) * BRIGHTER, seedling, 1]);
      });
      out.index.push(ids[0]!, ids[1]!, ids[2]!, ids[0]!, ids[2]!, ids[3]!);
    }
  }
}

function tube(out: Builder, { points, radius, level }: Limb, sides: number, bark: number, inside: (p: Vec) => number, species: Species): void {
  let along = 0;
  let before: number[] | null = null;
  const around = Math.max(1, Math.round((radius * 2 * Math.PI) / 0.5));
  points.forEach((p, i) => {
    const d = unit(add(points[Math.min(i + 1, points.length - 1)]!, points[Math.max(i - 1, 0)]!, -1));
    const side = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = cross(side, d);
    const t = i / (points.length - 1);
    // Wurzelanlauf am Boden
    const r = radius * (level === 0 ? (1 - t * 0.86) * (i === 0 ? 1.45 : 1) : 1 - t * 0.75);
    if (i > 0) along += Math.hypot(...add(p, points[i - 1]!, -1));
    const shade = species.crown === 'bush' ? 0.45 : 0.35 + 0.5 * Math.min(inside(p), 1);
    const ring: number[] = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const n = add([side[0] * Math.cos(a), side[1] * Math.cos(a), side[2] * Math.cos(a)], up, Math.sin(a));
      ring.push(out.vertex(add(p, n, r), n, (k / sides) * around, along / 0.9, [bark, shade, 0, 0]));
    }
    if (before) for (let k = 0; k < sides; k++) out.index.push(before[k]!, ring[k]!, before[k + 1]!, before[k + 1]!, ring[k]!, ring[k + 1]!);
    before = ring;
  });
}

/** Undurchsichtiger dunkler Kern in Form der Krone oder des Heckenkastens. */
function core(species: Species, out: Builder, layer: number, reach: (y: number, angle: number) => number, bottom: number): void {
  const { height: H, radius: R, core: share, crown } = species;
  if (crown === 'box') {
    const half = R * share;
    const foot = R * 0.12;
    const waist = H * 0.24;
    const L = HEDGE_PIECE / 2 - 0.08;
    const top = H * 0.93 - species.card * 0.45;
    const face = (a: Vec, b: Vec, c: Vec, d: Vec, n: Vec) => {
      const ids = [a, b, c, d].map((p, i) => out.vertex(p, n, i === 0 || i === 3 ? 0 : HEDGE_PIECE, i < 2 ? 0 : i >= 2 && n[1] ? half * 2 : top, [layer, 0.3, 0, 0]));
      out.index.push(ids[0]!, ids[1]!, ids[2]!, ids[0]!, ids[2]!, ids[3]!);
    };
    face([half, waist, L], [half, waist, -L], [half, top, -L], [half, top, L], [1, 0.2, 0]);
    face([-half, waist, -L], [-half, waist, L], [-half, top, L], [-half, top, -L], [-1, 0.2, 0]);
    face([foot, 0, L], [foot, 0, -L], [half, waist, -L], [half, waist, L], [1, -0.3, 0]);
    face([-foot, 0, -L], [-foot, 0, L], [-half, waist, L], [-half, waist, -L], [-1, -0.3, 0]);
    face([-half, top, L], [half, top, L], [half, top, -L], [-half, top, -L], [0, 1, 0]);
    face([-half, waist, L], [half, waist, L], [half, top, L], [-half, top, L], [0, 0.2, 1]);
    face([half, waist, -L], [-half, waist, -L], [-half, top, -L], [half, top, -L], [0, 0.2, -1]);
    return;
  }
  const rings = 6, sides = 9;
  const ids: number[][] = [];
  for (let r = 0; r <= rings; r++) {
    const t = 0.04 + (0.9 * r) / rings;
    const y = bottom + t * (H - bottom) * 0.97;
    ids.push(Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * Math.PI * 2;
      const w = r === rings ? 0.02 : reach(y, k === sides ? 0 : a) * share;
      return out.vertex([Math.cos(a) * w, y, Math.sin(a) * w], unit([Math.cos(a), 0.5 * t, Math.sin(a)]), (k / sides) * Math.max(2, Math.round(R * 5)), y * 1.4, [layer, 0.4, 0, 0]);
    }));
  }
  for (let r = 0; r < rings; r++) {
    for (let k = 0; k < sides; k++) {
      const [a, b] = [ids[r]!, ids[r + 1]!];
      out.index.push(a[k]!, b[k]!, a[k + 1]!, a[k + 1]!, b[k]!, b[k + 1]!);
    }
  }
}

/**
 * Halbe Breite einer geschnittenen Hecke in Anteilen von `radius`: am Fuß schmal und kahl, oben gerundet,
 * dazwischen Beulen. An den Stirnseiten verschwinden die Beulen, damit jedes Stück ans nächste passt.
 */
function hedgeWidth(h: number, z: number, side: number): number {
  const foot = 0.58 + 0.36 * Math.min(Math.max(h / 0.32, 0), 1) ** 0.7;
  const round = 1 - 0.3 * Math.max((h - 0.86) / 0.14, 0) ** 2;
  const turn = (z / HEDGE_PIECE) * Math.PI * 2;
  const bump = Math.sin(turn) * Math.cos(h * 5 + side) * 0.07 + Math.sin(turn * 2) * Math.sin(h * 7 + side * 2) * 0.05 + (1 + Math.cos(turn)) * Math.sin(h * 6 + side * 1.7) * 0.035;
  return foot * round + bump;
}
const hedgeTop = (x: number, z: number): number => {
  const turn = (z / HEDGE_PIECE) * Math.PI * 2;
  return 0.93 - 0.07 * Math.abs(x) ** 3 + Math.sin(turn) * 0.02 * Math.cos(x * 3) + (1 + Math.cos(turn)) * 0.014 * Math.sin(x * 4 + 1);
};

/**
 * Zweige eines geschnittenen Heckenstücks in drei Lagen: dunkles Inneres, dichte Schnittfläche und Triebe,
 * die nach dem Schnitt herausgewachsen sind. Unten steht es licht auf nackten Stämmchen.
 */
function boxCards({ height: H, radius: R, card: size, leaf }: Species, count: number, random: () => number, cards: Card[]): void {
  const between = (a: number, b: number) => a + (b - a) * random();
  const thuja = leaf === 'thuja';
  const topShare = (R * 2) / (R * 2 + H * 2);
  const push = (at: Vec, along: Vec, wish: Vec, s: number) =>
    cards.push({ at, along, face: unit(add(wish, along, -dot(wish, along))), size: s });
  for (let i = 0; i < count; i++) {
    const z = between(-0.5, 0.5) * HEDGE_PIECE;
    const layer = random();
    const sprout = layer > (thuja ? 0.97 : 0.86);
    const deep = layer < 0.16;
    // Auch die Stirnseiten sind belaubt: Am Ende der Hecke sieht man sie, sonst füllen sie die Stöße.
    if (random() < 0.15) {
      const way = random() < 0.5 ? -1 : 1;
      const h = between(0.05, 0.9);
      const x = between(-0.9, 0.9) * R * hedgeWidth(h, 0, 1);
      const along = unit([between(-0.8, 0.8), (thuja ? 1.5 : 0.55) * between(0.4, 1.3), way * between(0.25, 1)]);
      push([x, h * H, way * (HEDGE_PIECE / 2 - size * between(0.2, 0.5))], along, [between(-0.6, 0.6), between(-0.2, 0.6), way], size * between(0.75, 1.1));
      continue;
    }
    if (random() < topShare) {
      const x = between(-0.86, 0.86);
      const y = H * hedgeTop(x, z) - size * (sprout ? between(0.1, 0.45) : deep ? between(0.8, 1.1) : between(0.55, 0.85));
      const lean = sprout ? 0.35 : 1;
      const along = unit([between(-0.8, 0.8) * lean, 1, between(-0.8, 0.8) * lean]);
      const turn = random() * 6.28;
      push([x * R, y, z], along, [Math.cos(turn), sprout ? 0.1 : 0.5, Math.sin(turn)], size * (sprout ? between(0.55, 0.8) : between(0.65, 1)));
    } else {
      const way = random() < 0.5 ? -1 : 1;
      const h = between(0.05, 0.93);
      // Am Fuß dünnt das Laub aus.
      if (h < 0.14 && random() > h / 0.14 + 0.25) continue;
      const outer = R * hedgeWidth(h, z, way);
      const upright = thuja ? 1.5 : sprout ? 0.9 : 0.55;
      const along = unit([way * between(0.25, 1), upright * between(0.4, 1.3), between(-0.8, 0.8)]);
      // Manche Zweige zeigen die Kante, dazwischen sieht man in die Tiefe.
      const wish: Vec = random() < 0.35 ? [way * 0.3, between(0.3, 1), between(-1, 1)] : [way, between(-0.2, 0.6), between(-0.6, 0.6)];
      const inset = size * (sprout ? between(0, 0.3) : deep ? between(0.7, 1) : between(0.35, 0.62));
      push([way * Math.max(outer - inset, 0.05), h * H, z], along, wish, size * (sprout ? between(0.55, 0.85) : between(0.75, 1.1)));
    }
  }
}
