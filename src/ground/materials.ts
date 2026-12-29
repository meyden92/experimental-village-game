import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, dFdx, dFdy, float, floor, Fn, fract, If, int, materialReference, max, min, mix, normalWorldGeometry,
  positionWorld, select, smoothstep, step, struct, texture, transformNormalToView, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { crisp } from '../effects/detail.ts';
import { soak } from '../sky/wetness.ts';
import { GROUND_PIXELS } from '../world/grid.ts';
import { MOWN } from './cover.ts';
import { COVER, MANHOLE, PART } from './ground-mesh.ts';
import { KINDS, type Kind } from './kinds.ts';
import { aggregate, footprint, gradient, LOOSE } from './aggregate.ts';
import { herringbone, mixedRows } from './laying.ts';
import { SURVEY_BOUNDS, surveyPatches } from './survey-kinds.ts';
import { YARD } from './yard-data.ts';
import { DEPTH, sunken } from './parallax.ts';
import { layerIndex, TEXTURE_MEAN, type GroundTextures, type Layer } from './textures.ts';

/** Aussehen je Material. color ist die mittlere Albedo in linearem RGB. */
interface Look {
  layer: Layer;
  /** Kantenlänge der Textur in Metern */
  size: number;
  color: [number, number, number];
  rough: number;
  bump: number;
  /** Tiefe der Fugen unter den Steinen in Metern, nur auf den hohen Stufen zu sehen (parallax.ts) */
  deep?: number;
  /** Drehung in Grad; das Dorf liegt rund 43° schräg im Raster */
  turn?: number;
}

/** Die Rauheit der Straßen rechnet das Material selbst, siehe `polish`. */
type Bare = Omit<Look, 'rough'>;

const VILLAGE = MOWN.turn;
export const LOOKS: Record<Kind, Look> = {
  asphalt: { layer: 'asphalt', size: 3.1, color: [0.165, 0.162, 0.155], rough: 0.9, bump: 1 },
  pavers: { layer: 'pavers', size: 1.9, color: [0.18, 0.167, 0.148], rough: 0.88, bump: 1, deep: 0.007, turn: VILLAGE },
  'pavers-red': { layer: 'pavers', size: 1.9, color: [0.25, 0.15, 0.115], rough: 0.88, bump: 1, deep: 0.007, turn: VILLAGE + 90 },
  'pavers-bone': { layer: 'pavers-bone', size: 1.7, color: [0.17, 0.162, 0.15], rough: 0.88, bump: 1, deep: 0.007, turn: VILLAGE },
  slabs: { layer: 'slabs', size: 1.8, color: [0.195, 0.18, 0.157], rough: 0.85, bump: 1, deep: 0.005, turn: VILLAGE },
  // Die Steine dieser beiden legt laying.ts, das Bild gibt nur das Korn des Betons.
  'pavers-herring': { layer: 'concrete', size: 1.1, color: [0.19, 0.172, 0.15], rough: 0.88, bump: 0.6, deep: 0.006, turn: VILLAGE },
  'pavers-mixed': { layer: 'concrete', size: 1.1, color: [0.2, 0.18, 0.152], rough: 0.88, bump: 0.6, deep: 0.007, turn: VILLAGE },
  gravel: { layer: 'gravel', size: 1.7, color: [0.225, 0.198, 0.152], rough: 0.95, bump: 1.1, deep: 0.016 },
  'gravel-fine': { layer: 'gravel-fine', size: 1.3, color: [0.235, 0.218, 0.185], rough: 0.95, bump: 1, deep: 0.008 },
  // Erfasste Flächen mit fester Farbe, das Luftbild tönt sie nicht
  'gravel-dark': { layer: 'gravel-fine', size: 1.5, color: [0.165, 0.152, 0.138], rough: 0.95, bump: 1, deep: 0.008 },
  // Trockene, festgetretene Erde: Koppel, Baustelle, Fahrspur
  earth: { layer: 'soil', size: 2.9, color: [0.345, 0.255, 0.15], rough: 1, bump: 0.9 },
  sand: { layer: 'gravel-fine', size: 1.1, color: [0.48, 0.38, 0.225], rough: 0.95, bump: 0.8 },
  // Roter Kunststoff der Sportplätze: gebundenes Granulat, fast eben
  // Heller, fest gewalzter Kalkschotter
  'gravel-white': { layer: 'gravel-fine', size: 1.4, color: [0.5, 0.435, 0.33], rough: 0.95, bump: 0.9, deep: 0.008 },
  tartan: { layer: 'asphalt-fine', size: 1.6, color: [0.235, 0.085, 0.06], rough: 0.93, bump: 0.35 },
  // Ziegelmehl der Tennisplätze: fein, abgezogen, trocken
  clay: { layer: 'gravel-fine', size: 0.9, color: [0.5, 0.19, 0.082], rough: 0.97, bump: 0.3 },
  soil: { layer: 'soil', size: 1.6, color: [0.115, 0.085, 0.058], rough: 1, bump: 1 },
  peat: { layer: 'peat', size: 1.9, color: [0.078, 0.06, 0.041], rough: 1, bump: 0.75 },
  crop: { layer: 'peat', size: 1.9, color: [0.034, 0.03, 0.02], rough: 1, bump: 0.75 },
  lawn: { layer: 'lawn', size: 2, color: [0.12, 0.158, 0.05], rough: 1, bump: 0.8 },
  pitch: { layer: 'lawn', size: 2, color: [0.115, 0.2, 0.05], rough: 1, bump: 0.6 },
  meadow: { layer: 'meadow', size: 2.2, color: [0.066, 0.082, 0.026], rough: 1, bump: 0.8 },
  leaves: { layer: 'leaves', size: 2, color: [0.07, 0.052, 0.03], rough: 1, bump: 1 },
  bed: { layer: 'soil', size: 1.5, color: [0.06, 0.044, 0.03], rough: 1, bump: 1.1 },
  water: { layer: 'soil', size: 2, color: [0.045, 0.04, 0.028], rough: 0.9, bump: 1 },
};
const ROAD_LOOKS = {
  road: { layer: 'asphalt', size: 3.3, color: [0.121, 0.124, 0.128], bump: 1 },
  sidewalk: { layer: 'pavers', size: 1.9, color: [0.3, 0.282, 0.25], bump: 0.9, deep: 0.004 },
  kerb: { layer: 'concrete', size: 1.4, color: [0.36, 0.345, 0.315], bump: 0.6 },
  gutter: { layer: 'cobbles', size: 0.96, color: [0.24, 0.23, 0.21], bump: 1.1, deep: 0.014 },
} as const satisfies Record<string, Bare>;

/** Zwischen diesen Entfernungen (m) geht das Material ins Luftbild über. */
const FAR = { from: 70, to: 260 };
/** Wiese und Rasen von weitem, wo keine Halme mehr stehen: so hell wie das Gras davor, nicht wie die Erde darunter. */
const GRASS_AFAR = { from: 14, to: 50, share: 0.85, color: [0.082, 0.148, 0.042] } as const;
/** Helligkeitsunterschied der Mähbahnen von weitem: Wiese, Sportrasen */
const MOWN_STRENGTH = { meadow: 0.34, pitch: 0.26 } as const;
/** Hebt das dunkle Luftbild auf die Helligkeit der Materialien. */
const AERIAL_GAIN = 1.45;
/** Linien außerhalb der Fahrbahn: Farbe, wie viel davon übrig ist und der Belag darunter */
const LINES = {
  turf: { color: [0.6, 0.63, 0.55], left: 0.85, on: 'lawn' },
  court: { color: [0.6, 0.55, 0.5], left: 0.8, on: 'tartan' },
  yellow: { color: [0.52, 0.27, 0.13], left: 0.6, on: 'tartan' },
  stone: { color: [0.62, 0.57, 0.47], left: 1, on: 'pavers-bone' },
  seam: { color: [0.13, 0.115, 0.088], left: 0.8, on: 'pavers' },
  white: { color: [0.6, 0.59, 0.55], left: 0.85, on: 'pavers' },
  mint: { color: [0.2, 0.37, 0.3], left: 0.8, on: 'pavers' },
} as const satisfies Partial<Record<keyof typeof PART, { color: readonly number[]; left: number; on: Kind }>>;
const MARKING = { dash: 3, gap: 6, width: 0.12, color: [0.62, 0.61, 0.57] };

// Die Typen von TSL verfolgen Vektorgrößen so eng, dass zusammengesetzte Funktionen kaum lesbar bleiben.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export type GroundMaterial = THREE.MeshStandardNodeMaterial & {
  aerial: THREE.Texture | null;
  kinds: THREE.Texture | null;
  /** Farbton der Höfe ohne Autos und Schatten, siehe yard-tone.ts */
  tone: THREE.Texture | null;
};

/** Trockenes, loses Ziegelmehl auf Ascheplätzen, linear */
const DUSTY_CLAY = [0.56, 0.32, 0.2] as const;

const HERRING_KIND = KINDS.indexOf('pavers-herring');
const MIXED_KIND = KINDS.indexOf('pavers-mixed');
/** Die ersten Materialien sind verlegt und haben gerade Kanten. */
const HARD_KINDS = KINDS.indexOf('gravel');

/** Davor ist der Boden befestigt und nimmt den Farbton aus dem Luftbild an. */
const TINTED_KINDS = KINDS.indexOf('gravel-dark');
const SOFT_KINDS = KINDS.indexOf('soil');
/** Bis hierher liegen einzelne Steine lose: Kies und Splitt */
const LOOSE_END = KINDS.indexOf('earth');
const PITCH_KIND = KINDS.indexOf('pitch');
/** Vom Rasen bis zur Wiese */
const GREEN = [KINDS.indexOf('lawn'), KINDS.indexOf('meadow')] as const;
/** Trockener Rasen, wie ihn das Luftbild in vielen Vorgärten zeigt */
const PARCHED = [0.19, 0.155, 0.078] as const;
/** Kleinste Helligkeit von trockenem Kies */
const LEAST_GRAVEL = 0.25;
/** Farbstich gewöhnlicher Höfe bei Helligkeit 1 */
const PLAIN_YARD = [1.09, 0.995, 0.86] as const;
/** Mittlere Farbe der Zufahrt im Hofmodell (yard.ts): Kies ringsum läuft an dessen Rand darauf zu, sonst sieht man eine gerade Naht. */
const YARD_GRAVEL = [0.405, 0.345, 0.252] as const;
const YARD_EDGE = 9;

const table = (looks: readonly Look[]): THREE.DataTexture => {
  // Zeile 0: Farbe, Rauheit. Zeile 1: Ebene, 1/Größe, cos, sin. Zeile 2: Relief, Tiefe
  const data = new Float32Array(looks.length * 3 * 4);
  looks.forEach((look, i) => {
    const angle = THREE.MathUtils.degToRad(look.turn ?? 0);
    data.set([...look.color, look.rough], i * 4);
    data.set([layerIndex(look.layer), 1 / look.size, Math.cos(angle), Math.sin(angle)], (looks.length + i) * 4);
    data.set([look.bump, look.deep ?? 0, 0, 0], (looks.length * 2 + i) * 4);
  });
  const map = new THREE.DataTexture(data, looks.length, 3, THREE.RGBAFormat, THREE.FloatType);
  map.needsUpdate = true;
  return map;
};

/** Farbe, Normale (Tangentenraum) und Höhe einer Texturebene, ohne sichtbare Wiederholung in der Ferne. */
function sampleLayer(textures: GroundTextures, layer: N, at: N, wideX: N, wideY: N): { color: N; detail: N } {
  const [dx, dy] = [crisp(wideX), crisp(wideY)];
  return {
    color: (texture(textures.color, at) as N).depth(layer).grad(dx, dy).rgb.div(TEXTURE_MEAN),
    detail: (texture(textures.normal, at) as N).depth(layer).grad(dx, dy).rgb,
  };
}

export function createGroundMaterial(textures: GroundTextures): GroundMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 }) as GroundMaterial;
  material.userData.soaked = true;
  const looks = table(KINDS.map((kind) => LOOKS[kind]));
  const aerial = materialReference('aerial', 'texture') as N;
  const kinds = materialReference('kinds', 'texture') as N;
  const clean = materialReference('tone', 'texture') as N;
  const noise = (scale: number, offset = 0) => texture(textures.noise, positionWorld.xz.div(scale).add(offset)) as N;
  const look = (kind: N, row: number) => (texture(looks, vec2(kind.add(0.5).div(KINDS.length), (row + 0.5) / 3)) as N).level(0);

  const surface = Fn(() => {
    const at = positionWorld.xz.toVar();
    const dx = dFdx(at).toVar();
    const dy = dFdy(at).toVar();
    const fine = noise(1.7).toVar();
    const coarse = noise(23).toVar();
    const wide = noise(140, 0.37).toVar();

    // Materialnummern lassen sich nicht filtern: die vier Nachbarpixel gewichtet auszählen,
    // vorher die Stelle leicht verrauschen, damit Ränder nicht im Raster verlaufen.
    const rawPixel = uv().mul(GROUND_PIXELS).sub(0.5);
    // Pflaster und Asphalt enden an geraden Kanten, Wuchs und loses Material franst aus.
    const nearest = floor(kinds.sample(uv()).level(0).r.mul(255).add(0.5));
    const ragged = select(nearest.lessThan(HARD_KINDS).or(nearest.greaterThanEqual(TINTED_KINDS).and(nearest.lessThan(SOFT_KINDS))), 0.7, 3);
    const pixel = rawPixel.add(fine.xy.sub(0.5).mul(ragged)).toVar();
    const base = floor(pixel).toVar();
    const part = smoothstep(0, 1, pixel.sub(base)).toVar();
    const kindAt = (c: number, r: number) =>
      floor(kinds.sample(base.add(vec2(c + 0.5, r + 0.5)).div(GROUND_PIXELS)).level(0).r.mul(255).add(0.5)).toVar();
    const [k00, k10, k01, k11] = [kindAt(0, 0), kindAt(1, 0), kindAt(0, 1), kindAt(1, 1)];
    const w00 = part.x.oneMinus().mul(part.y.oneMinus());
    const w10 = part.x.mul(part.y.oneMinus());
    const w01 = part.x.oneMinus().mul(part.y);
    const w11 = part.x.mul(part.y);
    const top = select(part.x.lessThan(0.5), k00, k10);
    const low = select(part.x.lessThan(0.5), k01, k11);
    const first = select(part.y.lessThan(0.5), top, low).toVar();
    const other = (k: N, w: N) => select(abs(k.sub(first)).greaterThan(0.5), w, float(0));
    const o00 = other(k00, w00).toVar(), o10 = other(k10, w10).toVar(), o01 = other(k01, w01).toVar(), o11 = other(k11, w11).toVar();
    const most = max(max(o00, o10), max(o01, o11)).toVar();
    const second = select(o00.equal(most), k00, select(o10.equal(most), k10, select(o01.equal(most), k01, k11))).toVar();
    const share = o00.add(o10).add(o01).add(o11).toVar();

    // Wo auf Höfen gefahren und gelaufen wird, sagt keine Karte: große Flecken aus dem Rauschen
    const trodden = smoothstep(0.38, 0.66, noise(6.7, 0.71).g.mul(0.6).add(coarse.a.mul(0.4))).toVar();
    const one = (kind: N, spot: N) => {
      const paint = look(kind, 0).toVar();
      const place = look(kind, 1).toVar();
      const relief = look(kind, 2).x;
      const turn = (p: N) => vec2(p.x.mul(place.z).add(p.y.mul(place.w)), p.y.mul(place.z).sub(p.x.mul(place.w))).mul(place.y);
      const { color, detail } = sampleLayer(textures, int(place.x.add(0.5)), turn(spot), turn(dx), turn(dy));
      const bump = detail.xy.mul(2).sub(1).mul(relief).toVar();
      // zurück in Weltrichtungen: u = Ost, v = Süd
      const slope = vec2(bump.x.mul(place.z).add(bump.y.mul(place.w)), bump.x.mul(place.w).sub(bump.y.mul(place.z)));
      // Unter Gras wiederholt sich das Bild sonst als Raster dunkler Punkte.
      const plain = select(kind.greaterThanEqual(GREEN[0]).and(kind.lessThanEqual(GREEN[1])), smoothstep(5, 22, positionWorld.sub(cameraPosition).length()).mul(0.75).add(0.2),
        // Auf großen Höfen träte von oben die Kachel der Betontextur hervor
        select(kind.lessThan(HARD_KINDS), smoothstep(9, 38, positionWorld.sub(cameraPosition).length()).mul(0.7),
          // ebenso Kies und trockene Erde, deren Korn man erst dichter davor sieht
          select(kind.lessThan(GREEN[0]), smoothstep(12, 45, positionWorld.sub(cameraPosition).length()).mul(0.75), 0)));
      return { paint, color: mix(color, vec3(1), plain).mul(paint.rgb), slope: slope.mul(plain.oneMinus()), height: mix(detail.z, float(0.4), plain),
        rough: select(kind.lessThan(HARD_KINDS), polish(mix(detail.z, float(0.5), plain), trodden), select(kind.lessThan(LOOSE_END), mix(paint.w, float(GLOSS.pebble), smoothstep(0.35, 0.8, detail.z).mul(plain.oneMinus())), paint.w)) };
    };
    const spin = [Math.cos(THREE.MathUtils.degToRad(VILLAGE)), Math.sin(THREE.MathUtils.degToRad(VILLAGE))] as const;
    const laidAt = (p: N): N => vec2(p.x.mul(spin[0]).add(p.y.mul(spin[1])), p.y.mul(spin[0]).sub(p.x.mul(spin[1])));
    const straight = laidAt(at).toVar();
    const dot = abs(dFdx(straight)).add(abs(dFdy(straight))).toVar();
    // Stelle, die man sieht, wenn der Blick bis in die Fugen reicht
    const here = at.toVar() as N;
    if (DEPTH) {
      // Geschweifte Klammern nötig: Einen Rückgabewert übersetzt TSL als return.
      If(first.equal(HERRING_KIND), () => {
        here.addAssign(sunken(float(LOOKS['pavers-herring'].deep!), (shift) => herringbone(laidAt(at.add(shift)), dot).height));
      }).ElseIf(first.equal(MIXED_KIND), () => {
        here.addAssign(sunken(float(LOOKS['pavers-mixed'].deep!), (shift) => mixedRows(laidAt(at.add(shift)), dot).height));
      }).ElseIf(first.lessThan(SOFT_KINDS), () => {
        const place = look(first, 1).toVar();
        const turn = (p: N) => vec2(p.x.mul(place.z).add(p.y.mul(place.w)), p.y.mul(place.z).sub(p.x.mul(place.w))).mul(place.y);
        const [sx, sy] = [turn(dx).toVar(), turn(dy).toVar()];
        here.addAssign(sunken(look(first, 2).y, (shift) => (texture(textures.normal, turn(at.add(shift))) as N).depth(int(place.x.add(0.5))).grad(sx, sy).b));
      });
    }
    const a = one(first, here);
    const colorA = a.color.toVar(), slopeA = a.slope.toVar(), heightA = a.height.toVar(), roughA = a.rough.toVar();
    If(first.greaterThanEqual(HERRING_KIND).and(first.lessThanEqual(MIXED_KIND)), () => {
      const [c, s] = spin;
      const local = laidAt(here).toVar();
      const stones = { tone: vec3(1).toVar() as N, height: float(0).toVar() as N, slope: vec2(0).toVar() as N };
      const lay = (from: ReturnType<typeof herringbone>) => {
        stones.tone.assign(from.tone);
        stones.height.assign(from.height);
        stones.slope.assign(from.slope);
      };
      If(first.equal(HERRING_KIND), () => lay(herringbone(local, dot))).Else(() => lay(mixedRows(local, dot)));
      colorA.mulAssign(stones.tone);
      slopeA.addAssign(vec2(stones.slope.x.mul(c).sub(stones.slope.y.mul(s)), stones.slope.x.mul(s).add(stones.slope.y.mul(c))));
      heightA.assign(stones.height);
      roughA.assign(polish(stones.height, trodden));
    });
    // In den Fugen steht mal Moos, mal heller Sand, anderswo sind sie sauber: jeder Hof anders
    If(first.greaterThan(KINDS.indexOf('asphalt')).and(first.lessThan(HARD_KINDS)), () => {
      const filled = smoothstep(0.42, 0.2, heightA.add(fine.g.sub(0.5).mul(0.2))).toVar();
      const mossy = smoothstep(0.54, 0.66, noise(47, 0.33).g.mul(0.7).add(coarse.g.mul(0.3))).toVar();
      const sandy = smoothstep(0.54, 0.66, noise(61, 0.77).r.mul(0.7).add(coarse.b.mul(0.3))).mul(mossy.oneMinus());
      colorA.assign(mix(colorA, vec3(0.062, 0.072, 0.03).mul(fine.r.add(0.5)), filled.mul(mossy).mul(0.8)));
      colorA.assign(mix(colorA, vec3(0.27, 0.235, 0.17), filled.mul(sandy).mul(0.7)));
      // Wo es moost, ist auch der Stein stellenweise dunkel angelaufen
      colorA.mulAssign(smoothstep(0.45, 0.75, fine.b.mul(0.5).add(coarse.r.mul(0.5))).mul(mossy.mul(0.24).add(0.08)).oneMinus());
    });
    If(most.greaterThan(0.001), () => {
      const b = one(second, at);
      // Das höhere Material schiebt sich vor: Gras in den Kies, Steine aus der Erde.
      const t = smoothstep(0.36, 0.64, share.add(b.height.sub(heightA).mul(0.35))).toVar();
      colorA.assign(mix(colorA, b.color, t));
      slopeA.assign(mix(slopeA, b.slope, t));
      heightA.assign(mix(heightA, b.height, t));
      roughA.assign(mix(roughA, b.rough, t));
    });

    // Asphalt der Höfe: Korn, das auch dicht vor der Kamera scharf bleibt, dazu feine Risse
    If(first.equal(KINDS.indexOf('asphalt')), () => {
      const own = aggregate(at, footprint());
      // Großes Rauschen, sonst wiederholt sich derselbe Riss alle paar Meter
      const crack = noise(37, 0.21).level(1).toVar();
      const width = float(0.0008).add(footprint().div(37).mul(0.7)).toVar();
      const line = smoothstep(width, width.mul(0.3), abs(crack.b.sub(0.5))).mul(smoothstep(0.5, 0.58, wide.b)).toVar();
      colorA.mulAssign(own.tone.mul(line.mul(0.6).oneMinus()));
      slopeA.addAssign(own.slope.add(gradient(line.mul(0.005), dx, dy).clamp(-0.55, 0.55)));
      roughA.assign(mix(roughA, float(GLOSS.joint), line));
    }).ElseIf(first.equal(KINDS.indexOf('clay')), () => {
      const own = aggregate(at, footprint(), [0.0024, 0.0015]);
      colorA.mulAssign(own.tone.mul(0.35).add(0.65));
      slopeA.addAssign(own.slope.mul(0.25));
      // Wo das Luftbild blass ist, liegt trockenes Ziegelmehl lose auf dem Platz
      const above = aerial.sample(uv()).rgb;
      const dusty = smoothstep(0.38, 0.54, above.g.div(above.r.max(0.01))).mul(smoothstep(0.2, 0.32, above.r));
      colorA.assign(mix(colorA, vec3(...DUSTY_CLAY).mul(own.tone.mul(0.2).add(0.8)), dusty.mul(0.8)));
    }).ElseIf(first.equal(KINDS.indexOf('tartan')), () => {
      const own = aggregate(at, footprint(), [0.0042, 0.0026]);
      colorA.mulAssign(own.tone.mul(0.6).add(0.4));
      slopeA.addAssign(own.slope.mul(0.5));
    }).ElseIf(first.greaterThan(HARD_KINDS).and(first.lessThan(SOFT_KINDS)), () => {
      // Splitt und Sand: einzelne Körner statt einer glatten Fläche
      const own = aggregate(here, footprint(), [0.021, 0.013, 0.008], LOOSE);
      // Festgefahrene, staubige Stellen liegen neben losem Korn
      const packed = smoothstep(0.4, 0.62, noise(3.1, 0.43).g.mul(0.55).add(coarse.b.mul(0.3)).add(noise(0.62, 0.17).r.mul(0.15))).toVar();
      const dust = look(first, 0).rgb.mul(vec3(1.12, 1.06, 0.96));
      colorA.assign(mix(colorA.mul(own.tone).mul(smoothstep(0.08, 0.7, heightA.mul(0.55).add(own.height.mul(0.45))).mul(0.62).add(0.5)), dust.mul(own.tone.mul(0.25).add(0.75)), packed.mul(0.72)));
      slopeA.assign(slopeA.add(own.slope).mul(packed.mul(-0.6).add(1.1)));
      roughA.assign(mix(roughA, float(GLOSS.joint), packed));
    });

    // Flecken in zwei Größen gegen Gleichförmigkeit, dazu Spuren aus dem Luftbild.
    const patch = coarse.r.sub(0.5).mul(0.42).add(wide.g.sub(0.5).mul(0.35)).add(1);
    const photo = aerial.sample(uv()).rgb.toVar();
    const seen = (mix as N)(aerial.sample(uv()).bias(2).rgb, clean.sample(uv()).level(0).rgb, select(first.lessThan(TINTED_KINDS), 1, 0)).toVar();
    // Autos und Dächer färben das weiche Luftbild rot und blau; vom Farbton bleibt nur ein Anflug, die Helligkeit gilt.
    const light = seen.dot(vec3(0.3, 0.55, 0.15)).toVar();
    // Kies ist trocken nie so dunkel wie Asphalt, dort liegt im Luftbild ein Schatten oder Bewuchs.
    const lit = light.max(select(first.greaterThanEqual(HARD_KINDS), LEAST_GRAVEL, 0)).toVar();
    const soft = mix(vec3(...PLAIN_YARD).mul(lit), seen.mul(lit.div(light.max(0.01))), 0.3);
    const tone = soft.dot(vec3(0.3, 0.5, 0.2)).mul(6).add(0.25).clamp(0.6, 1.3);
    // Befestigte Flächen übernehmen den Farbton ihres Hofs aus dem Luftbild, von hellem Sand bis Dunkelgrau.
    const paint = look(first, 0).rgb;
    const middle = YARD.size / 2;
    const outside = max(abs(at.x.sub(YARD.x + middle)), abs(at.y.sub(YARD.z + middle))).sub(middle);
    const wanted = mix(vec3(...YARD_GRAVEL), soft, select(first.equal(HARD_KINDS), smoothstep(0, YARD_EDGE, outside), 1));
    const yard = mix(vec3(1), wanted.div(paint).clamp(0.4, 3), select(first.lessThan(TINTED_KINDS), 0.85, 0));
    const near = (colorA as N).mul(yard).mul(patch).mul(tone.sub(1).mul(0.35).add(1)).toVar();
    // Wo das Luftbild gelb statt grün ist, scheint zwischen den Halmen Trockenes durch, wie in dryLawn. Im Schatten sagt die Farbe nichts aus.
    const parched = smoothstep(-0.11, 0.1, seen.r.sub(seen.g).div(seen.r.add(seen.g).add(seen.b).max(0.01))).mul(smoothstep(0.02, 0.06, light))
      .mul(select(first.equal(GREEN[0]).or(first.equal(GREEN[1])), 1, 0)).toVar();
    const pitch = select(first.equal(PITCH_KIND), 1, 0).toVar();
    const straw = vec3(...PARCHED).mul(patch).mul(colorA.dot(vec3(0.3, 0.6, 0.1)).div(0.1).clamp(0.6, 1.5));
    near.assign(mix(near, straw, parched.mul(0.75)));
    const cavity = smoothstep(0, 0.45, heightA).mul(0.35).add(0.65);
    const distance = positionWorld.sub(cameraPosition).length();
    const far = smoothstep(FAR.from, FAR.to, distance).toVar();
    const bumpFade = smoothstep(18, 60, distance).oneMinus();
    const grassy = select(first.greaterThanEqual(GREEN[0]).and(first.lessThanEqual(GREEN[1])), smoothstep(GRASS_AFAR.from, GRASS_AFAR.to, distance).mul(GRASS_AFAR.share), 0);
    // Horste und Mähbahnen, damit die Wiese von weitem nicht wie glatte Farbe wirkt
    const swath = at.x.mul(Math.sin(THREE.MathUtils.degToRad(VILLAGE))).add(at.y.mul(Math.cos(THREE.MathUtils.degToRad(VILLAGE)))).div(MOWN.width);
    const sharp = smoothstep(0.35, 0.05, max(abs(dFdx(swath)), abs(dFdy(swath))));
    // Hin und zurück gemäht liegen die Halme mal zum Licht, mal davon weg; dazwischen steht ein schmaler Streifen länger.
    const back = abs(fract(swath.mul(0.5)).sub(0.5)).mul(2);
    const lines = smoothstep(0.42, 0.58, back).sub(0.5).sub(smoothstep(0.42, 0.5, abs(fract(swath).sub(0.5))).mul(0.6)).mul(sharp);
    const along = at.x.mul(Math.cos(THREE.MathUtils.degToRad(VILLAGE))).sub(at.y.mul(Math.sin(THREE.MathUtils.degToRad(VILLAGE))));
    const streaks = texture(textures.noise, vec2(swath.mul(MOWN.width / 5.3), along.div(26))) as N;
    const clumps = streaks.g.sub(0.5).mul(0.16).mul(sharp).add(noise(6.1, 0.2).g.sub(0.5).mul(0.22)).add(noise(2.3, 0.6).b.sub(0.5).mul(smoothstep(110, 25, distance)).mul(0.9));
    // Schlepperspuren und Horste. Ein zweites, gedrehtes Rauschen verhindert, dass sich das Muster wiederholt.
    const wheels = smoothstep(0.045, 0.015, abs(abs(fract(swath).sub(0.5)).sub(0.16))).mul(sharp).mul(streaks.r.mul(0.42));
    const turned = vec2(at.x.mul(0.8).add(at.y.mul(0.6)), at.y.mul(0.8).sub(at.x.mul(0.6)));
    const tufts = (texture(textures.noise, turned.div(4.7)) as N).r.sub(0.5).mul(smoothstep(170, 60, distance)).mul(0.5);
    const afar = vec3(...GRASS_AFAR.color).mul(patch).mul(tone.mul(0.6).add(0.4)).mul(clumps.add(tufts).sub(wheels).add(lines.mul(MOWN_STRENGTH.meadow)).add(1))
      .mul(mix(vec3(1), vec3(1.3, 1.1, 0.88), smoothstep(0.45, 0.72, noise(37, 0.13).b)));
    const lanes = smoothstep(0.2, 0.5, abs(fract(swath).sub(0.5))).sub(0.5).mul(sharp);
    const turf = vec3(...GRASS_AFAR.color).mul(mix(patch, float(1), 0.7)).mul(tone.mul(0.6).add(0.4)).mul(noise(6.1, 0.2).g.sub(0.5).mul(0.14).add(lanes.mul(MOWN_STRENGTH.pitch)).add(1));
    const color = (mix as N)((mix as N)(near.mul(cavity), photo.mul(AERIAL_GAIN), far), mix(mix(afar, turf, pitch), vec3(...PARCHED).mul(1.35).mul(patch), parched.mul(0.78)), grassy);
    return SurfaceResult(vec4(color, mix(roughA, float(0.97), far)), slopeA.mul(bumpFade));
  });
  applySurface(material, surface, textures.noise);
  return material;
}

/** Rauheit trockener Beläge: tiefe Stellen voller Staub, unberührte und blank gefahrene Köpfe, dazu lose Steine */
const GLOSS = { joint: 0.98, fresh: 0.86, polished: 0.62, pebble: 0.78 } as const;
/** `height` ist die Höhe im Texturbild, `wear` der Abrieb durch Reifen und Schritte, beide 0 bis 1 */
const polish = (height: N, wear: N): N => mix(float(GLOSS.joint), mix(float(GLOSS.fresh), float(GLOSS.polished), wear), smoothstep(0.12, 0.6, height));

const tilted = (slope: N): N => transformNormalToView(normalWorldGeometry.add(vec3(slope.x, 0, slope.y)).normalize());

/** Farbe, Rauheit und Neigung entstehen in einer Rechnung und werden danach verteilt. */
const SurfaceResult = struct({ color: 'vec4', slope: 'vec2' }, 'GroundSurface') as N;

function applySurface(material: THREE.MeshStandardNodeMaterial, surface: N, noise: THREE.Texture): void {
  const result = Fn(() => {
    const dry = surface().toVar();
    const wet = soak({ color: dry.get('color').rgb, roughness: dry.get('color').a, slope: dry.get('slope') }, noise);
    return SurfaceResult(vec4(wet.color, wet.roughness), wet.slope);
  })().toVar() as N;
  material.colorNode = result.get('color').rgb;
  material.roughnessNode = result.get('color').a;
  material.normalNode = tilted(result.get('slope'));
}

const outsideSurvey = (world: N): N => {
  const [x0, z0, x1, z1] = SURVEY_BOUNDS;
  const from = abs(world.sub(vec2((x0 + x1) / 2, (z0 + z1) / 2))).sub(vec2((x1 - x0) / 2, (z1 - z0) / 2));
  return step(0, max(from.x, from.y));
};

/** Dunkle Asphaltstreifen, wo aufgegraben wurde: Fläche und vergossene Kante an einer Stelle der Welt. */
function trenches(world: N, fine: N): [N, N] {
  let away: N = float(1);
  for (const { line, w } of surveyPatches()) {
    const [a, b] = [line[0]!, line[1]!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const from = world.sub(vec2((a[0] + b[0]) / 2, (a[1] + b[1]) / 2));
    const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const box = max(abs(from.x.mul(ux).add(from.y.mul(uz))).sub(long / 2), abs(from.x.mul(-uz).add(from.y.mul(ux))).sub(w / 2));
    away = away.min(box);
  }
  away = away.add(fine.r.sub(0.5).mul(0.03)).toVar();
  return [smoothstep(0.01, -0.01, away), smoothstep(0.022, 0.01, abs(away))];
}

/** Die Fahrbahnen sind im Luftbild fast so hell wie die Höfe daneben: alter, ausgeblichener Asphalt, leicht sandig. */
const WORN_ROAD = [1.62, 1.54, 1.41] as const;

/** Fahrbahn, Gehweg, Bordstein und Rinne in einem Material, unterschieden durch das Attribut `part`. */
export function createPavedMaterial(textures: GroundTextures): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  material.userData.soaked = true;
  const noise = (at: N) => texture(textures.noise, at) as N;

  const surface = Fn(() => {
    const data = (varying(attribute('part', 'vec4') as N) as N).toVar();
    const part = floor(data.w.add(0.5)).toVar();
    const lidded = fract(data.w).lessThan(0.12).or(fract(data.w).greaterThan(0.88)).toVar();
    const along = data.x, across = data.y;
    const aged = vec3(...WORN_ROAD).mul(varying(attribute('tone', 'float') as N) as N).toVar();
    const world = positionWorld.xz.toVar();
    const local = vec2(along, across).toVar();
    const wx = dFdx(world).toVar(), wy = dFdy(world).toVar();
    const lx = dFdx(local).toVar(), ly = dFdy(local).toVar();
    const broad = noise(world.div(19)).toVar();
    const fine = noise(world.div(1.3)).toVar();
    const color = vec3(0.2).toVar();
    const rough = float(0.9).toVar();
    const slope = vec2(0).toVar();
    const layer = (look: Bare, at: N, dx: N, dy: N, bump: number) => {
      const s = sampleLayer(textures, int(layerIndex(look.layer)), at.div(look.size), dx.div(look.size), dy.div(look.size));
      const tilt = s.detail.xy.mul(2).sub(1).mul(bump);
      return { color: s.color.mul(vec3(...look.color)), slope: vec2(tilt.x, tilt.y.negate()), height: s.detail.z };
    };

    // Was eine Verschiebung in der Welt entlang und quer zur Straße bedeutet
    const area = wx.x.mul(wy.y).sub(wx.y.mul(wy.x)).toVar();
    const safe = area.abs().max(1e-9).mul(area.sign());
    const inEast = lx.mul(wy.y).sub(ly.mul(wx.y)).div(safe).toVar(), inSouth = ly.mul(wx.x).sub(lx.mul(wy.x)).div(safe).toVar();
    const alongside = (shift: N): N => inEast.mul(shift.x).add(inSouth.mul(shift.y));
    const sunkenLocal = (look: Bare, share: N): N => {
      if (!DEPTH) return local;
      const [dx, dy] = [lx.div(look.size), ly.div(look.size)];
      return local.add(alongside(sunken(float(look.deep ?? 0).mul(share), (shift) =>
        (texture(textures.normal, local.add(alongside(shift)).div(look.size)) as N).depth(int(layerIndex(look.layer))).grad(dx, dy).b)));
    };
    If(part.equal(PART.road).or(part.equal(PART.marked)).or(part.equal(PART.open)), () => {
      const rimmed = select(part.equal(PART.open), 0, 1);
      const half = max(data.z, 1.5);
      const asphalt = layer(ROAD_LOOKS.road, world, wx, wy, 1);
      const lane = abs(abs(across).sub(half.mul(0.5)));
      // Je Fahrstreifen zwei helle, glatt gefahrene Reifenspuren, dazwischen und am Rand dunkler
      const worn = smoothstep(0.3, 0.62, lane).mul(smoothstep(0.82, 1.15, lane).oneMinus());
      const edge = smoothstep(half.sub(0.7), half, abs(across)).mul(rimmed);
      const tone = float(1).add(worn.mul(0.17)).sub(edge.mul(0.16)).add(broad.r.sub(0.5).mul(0.3)).add(noise(world.div(3.7)).g.sub(0.5).mul(0.16)).toVar();

      // Naht zwischen den beiden Bahnen des Fertigers, mitten auf der Fahrbahn
      const laid = smoothstep(0.022, 0.008, abs(across.add(fine.r.sub(0.5).mul(0.03)))).mul(smoothstep(0.25, 0.45, broad.g));
      tone.mulAssign(laid.mul(0.45).oneMinus());

      // Ausbesserungen: Rechtecke mit eigenem, dunklerem Belag und vergossener Fuge.
      const cell = floor(along.div(11));
      const seed = noise(vec2(cell.mul(0.173), half.mul(0.31).add(0.21))).toVar();
      const seed2 = noise(vec2(cell.mul(0.317).add(0.5), half.mul(0.17))).toVar();
      const center = vec2(cell.add(0.5).mul(11).add(seed2.x.sub(0.5).mul(4)), seed.y.sub(0.5).mul(half).mul(2.2));
      const reach = vec2(seed.z.mul(3).add(0.7), seed2.y.mul(1.3).add(0.35));
      const box = abs(local.sub(center)).sub(reach).toVar();
      const inPatch = max(box.x, box.y).add(fine.r.sub(0.5).mul(0.05)).toVar();
      // In erfassten Blöcken liegen die Flicken dort, wo das Luftbild sie zeigt.
      const has = step(0.56, seed.w).mul(outsideSurvey(world));
      const patch = smoothstep(0.01, -0.01, inPatch).mul(has);
      tone.mulAssign(mix(float(1), float(0.74), patch));

      // Risse: Nulllinien des Rauschens, nur in manchen Bereichen, teils mit Bitumen vergossen.
      const wiggle = fine.xy.sub(0.5).mul(0.35);
      const crack = noise(world.add(wiggle).div(9.5)).toVar();
      const crack2 = noise(world.add(wiggle).div(5.1).add(0.4)).toVar();
      const width = float(0.0035).add(dFdx(world).length().div(9.5).mul(0.7)).toVar();
      const line = smoothstep(width, width.mul(0.35), abs(crack.b.sub(0.5))).mul(smoothstep(0.5, 0.62, broad.g));
      const hair = smoothstep(width.mul(1.1), width.mul(0.3), abs(crack2.a.sub(0.5))).mul(smoothstep(0.52, 0.66, broad.b)).mul(0.6);
      // Ausgebesserte Gräben aus der Bestandsliste
      const [trench, trenchEdge] = trenches(world, fine);
      tone.mulAssign(mix(float(1), float(0.66), trench));
      const seam = smoothstep(0.022, 0.01, abs(inPatch)).mul(has);
      const tar = max(max(line, seam), trenchEdge).toVar();
      color.assign(asphalt.color.mul(tone).mul(aged));
      color.assign(mix(color, vec3(0.045, 0.044, 0.045), tar.mul(0.85)));
      color.mulAssign(hair.mul(0.55).oneMinus());
      // Reifen polieren die Körner in der Spur, am Rand liegt Staub. Neue Flicken sind noch stumpf.
      const polished = worn.mul(0.8).add(broad.b.sub(0.4).mul(0.4)).add(fine.g.sub(0.5).mul(0.3)).sub(edge.mul(0.5)).clamp(0, 1).mul(patch.max(trench).mul(0.6).oneMinus());
      rough.assign(mix(polish(asphalt.height, polished), float(0.5), tar));
      rough.assign(mix(rough, float(GLOSS.joint), hair));
      slope.assign(asphalt.slope.mul(tar.mul(0.7).oneMinus()));

      // Splitt und Sand sammeln sich, wo keine Reifen rollen: an der Rinne und in Zungen davor.
      const grit = layer(LOOKS['gravel-fine'], world, wx, wy, 1);
      const swept = smoothstep(half.sub(0.75), half.sub(0.05), abs(across).add(broad.g.sub(0.5).mul(0.9)).add(fine.b.sub(0.5).mul(0.5))).mul(rimmed);
      const lies = smoothstep(0.55, 0.7, swept.mul(0.6).add(grit.height.mul(0.4))).toVar();
      color.assign(mix(color, grit.color.mul(0.85), lies.mul(0.85)));
      slope.assign(mix(slope, grit.slope, lies));
      rough.assign(mix(rough, float(0.96), lies));

      // Kanaldeckel
      const lid = floor(along.div(MANHOLE.every));
      const lidAt = vec2(lid.add(0.5).mul(MANHOLE.every), half.mul(MANHOLE.across));
      const spoke = local.sub(lidAt).toVar();
      const radius = spoke.length().toVar();
      If(radius.lessThan(0.5).and(half.greaterThan(2.4)).and(lidded), () => {
        const iron = smoothstep(MANHOLE.radius + 0.004, MANHOLE.radius - 0.004, radius);
        const frame = smoothstep(0.012, 0.004, abs(radius.sub(MANHOLE.radius - 0.045))).add(smoothstep(0.012, 0.004, abs(radius.sub(MANHOLE.radius))));
        const grid = smoothstep(0.3, 0.45, abs(fract(spoke.x.div(0.055)).sub(0.5))).mul(smoothstep(0.3, 0.45, abs(fract(spoke.y.div(0.055)).sub(0.5))));
        const collar = smoothstep(0.46, 0.44, max(abs(spoke.x), abs(spoke.y)));
        color.mulAssign(mix(float(1), float(0.8), collar));
        color.assign(mix(color, vec3(0.13, 0.12, 0.11).mul(grid.mul(0.5).add(0.75)).mul(frame.mul(0.6).oneMinus()), iron));
        rough.assign(mix(rough, float(0.55), iron));
        slope.mulAssign(iron.mul(0.7).oneMinus());
      });

      If(part.equal(PART.marked), () => {
        const aa = lx.length().add(ly.length()).mul(0.6).add(0.004);
        const phase = fract(along.div(MARKING.dash + MARKING.gap)).mul(MARKING.dash + MARKING.gap);
        const dash = smoothstep(0, 0.05, phase).mul(smoothstep(MARKING.dash, MARKING.dash - 0.05, phase));
        const stripe = smoothstep(float(MARKING.width / 2).add(aa), float(MARKING.width / 2).sub(aa), abs(across));
        const wear = smoothstep(0.25, 0.6, asphalt.height.mul(0.5).add(fine.b.mul(0.5)).add(broad.r.mul(0.2)).sub(0.08)).mul(0.75).add(0.25);
        const paint = stripe.mul(dash).mul(wear).toVar();
        color.assign(mix(color, vec3(...(MARKING.color as [number, number, number])), paint));
        rough.assign(mix(rough, float(0.7), paint));
      });
    }).ElseIf(part.equal(PART.paint), () => {
      // Erfasste Markierung: abgefahrene Farbe, durch die das Korn des Asphalts kommt
      const asphalt = layer(ROAD_LOOKS.road, world, wx, wy, 0.7);
      const wear = smoothstep(0.3, 0.62, asphalt.height.mul(0.5).add(fine.b.mul(0.5)).add(broad.r.mul(0.2)).sub(0.06)).mul(0.72).add(0.24);
      color.assign(mix(asphalt.color.mul(aged), vec3(...(MARKING.color as [number, number, number])), wear));
      rough.assign(0.72);
      slope.assign(asphalt.slope.mul(0.6));
    }).ElseIf(part.greaterThanEqual(PART.turf), () => {
      // Linien auf Sportplätzen und Höfen. Alle Werte je Art aus einer Reihe, damit der Shader nur einmal abtastet.
      const kinds = Object.keys(LINES) as (keyof typeof LINES)[];
      const pick = (of: (line: (typeof LINES)[keyof typeof LINES]) => N): N =>
        kinds.slice(0, -1).reduceRight((rest: N, kind) => select(part.equal(PART[kind]), of(LINES[kind]), rest), of(LINES[kinds.at(-1)!]));
      const under = (key: 'size' | 'bump') => pick(({ on }) => float(LOOKS[on][key]));
      const size = under('size').toVar();
      const s = sampleLayer(textures, int(pick(({ on }) => float(layerIndex(LOOKS[on].layer))).add(0.5)), world.div(size), wx.div(size), wy.div(size));
      const worn = smoothstep(0.3, 0.62, s.detail.z.mul(0.4).add(fine.b.mul(0.6)).add(broad.r.mul(0.25)).sub(0.08)).mul(0.5).add(0.5).mul(pick(({ left }) => float(left)));
      const grain = s.color.dot(vec3(0.3, 0.6, 0.1)).toVar();
      color.assign(mix(s.color.mul(pick(({ on }) => vec3(...LOOKS[on].color))), pick(({ color: own }) => vec3(...(own as readonly [number, number, number]))).mul(grain.mul(0.5).add(0.5)), worn));
      rough.assign(0.85);
      const tilt = s.detail.xy.mul(2).sub(1).mul(under('bump')).mul(0.6);
      slope.assign(vec2(tilt.x, tilt.y.negate()));
    }).ElseIf(part.equal(PART.sidewalk), () => {
      // Grauer Asphalt, zur Fahrbahn hin ein heller Pflasterstreifen (Straßenfoto der Neuburger Straße)
      const pavers = layer(ROAD_LOOKS.sidewalk, sunkenLocal(ROAD_LOOKS.sidewalk, step(data.z, 0.61)), lx, ly, ROAD_LOOKS.sidewalk.bump);
      const tar = layer(ROAD_LOOKS.road, world, wx, wy, 1.25);
      // Zweite, feinere Lage: das Korn soll auch dicht vor der Kamera scharf bleiben.
      const grit = layer(ROAD_LOOKS.road, world.mul(2.7).add(0.37), wx.mul(2.7), wy.mul(2.7), 1.1);
      const chips = grit.color.dot(vec3(0.3, 0.6, 0.1)).div(ROAD_LOOKS.road.color[1]).clamp(0.3, 2.4);
      const grain = noise(world.div(0.045)).b.sub(0.5).mul(0.8).add(noise(world.div(0.1).add(0.4)).g.sub(0.5).mul(0.25)).add(1).toVar();
      const strip = smoothstep(0.61, 0.6, data.z).toVar();
      const pebbled = aggregate(world, footprint());
      // Der Zuschlag liegt nur stellenweise frei, dazwischen deckt ihn der Mörtel
      const bare = smoothstep(0.35, 0.68, fine.a.mul(0.5).add(broad.a.mul(0.5))).mul(0.65).add(0.35);
      const stones = {
        color: mix(tar.color.mul(vec3(2.2, 2.06, 1.88)).mul(grain.mul(0.5).add(0.5)).mul(chips.mul(0.45).add(0.55)).mul(mix(float(1), pebbled.tone, bare)), pavers.color.mul(1.25), strip).toVar() as N,
        slope: (mix as N)(tar.slope.mul(0.7).add(grit.slope.mul(0.7)).add(pebbled.slope), pavers.slope, strip).toVar() as N,
        height: mix(float(1), pavers.height, strip),
      };
      const [trench, trenchEdge] = trenches(world, fine);
      stones.color.mulAssign(mix(float(1), float(0.84), trench));
      // Auf den Straßenfotos ist der Gehweg ein ruhiger, grauer Belag. Aufbrüche, Risse und Laubschmutz bleiben die Ausnahme
      const cell = floor(along.div(7.5));
      const seed = noise(vec2(cell.mul(0.211), 0.63)).toVar();
      const box = abs(vec2(local.x.sub(cell.add(0.5).mul(7.5)).sub(seed.y.sub(0.5).mul(3)), data.z.sub(seed.z.mul(1.6).add(0.9)))).sub(vec2(seed.x.mul(1.5).add(0.25), seed.a.mul(0.5).add(0.2))).toVar();
      const rim = max(box.x, box.y).add(fine.r.sub(0.5).mul(0.05)).toVar();
      const has = step(0.8, seed.g).mul(strip.oneMinus());
      // Grobe Stufe des Rauschens: lange Linien statt vieler kurzer Kringel
      const wiggle = fine.xy.sub(0.5).mul(0.16);
      const crack = noise(world.add(wiggle).div(11).add(0.21)).level(3).toVar();
      const rare = smoothstep(0.58, 0.68, broad.g).toVar(), rarer = smoothstep(0.62, 0.72, broad.b).toVar();
      // Mal ein Haarriss, mal klafft er fingerbreit
      const width = noise(world.div(0.7).add(0.55)).r.smoothstep(0.35, 0.7).mul(0.0036).add(0.0013).add(dFdx(world).length().div(11).mul(0.7)).toVar();
      const line = max(smoothstep(width, width.mul(0.3), abs(crack.b.sub(0.5))).mul(rare), smoothstep(width, width.mul(0.3), abs(crack.r.sub(0.5))).mul(rarer).mul(0.8)).toVar();
      // Haarrisse zweigen von den großen ab und verlaufen sich
      const twig = noise(world.add(wiggle.mul(0.6)).div(3.7).add(0.63)).level(2).toVar();
      const beside = smoothstep(0.05, 0.008, min(abs(crack.b.sub(0.5)), abs(crack.r.sub(0.5)))).mul(rare);
      const thin = dFdx(world).length().div(3.7).mul(0.7).add(0.0016).toVar();
      line.assign(max(line, smoothstep(thin, thin.mul(0.3), abs(twig.g.sub(0.5))).mul(beside).mul(0.75)));
      const tarred = max(max(smoothstep(0.022, 0.01, abs(rim)).mul(has).mul(0.55), trenchEdge.mul(0.6)), line).mul(strip.oneMinus()).toVar();
      stones.color.mulAssign(mix(float(1), float(0.82).add(grain.sub(1).mul(0.5)), smoothstep(0.02, -0.03, rim).mul(has)));
      stones.color.assign(mix(stones.color, vec3(0.024, 0.022, 0.019), tarred.mul(0.93)));
      // Risse klaffen nur wenig: Eine steile Flanke leuchtet bei tiefer Sonne als oranger Rand auf. Die Flickstelle liegt eine Spur tiefer.
      const chipped = max(smoothstep(width.mul(2), width, abs(crack.b.sub(0.5))).mul(rare), smoothstep(width.mul(2), width, abs(crack.r.sub(0.5))).mul(rarer).mul(0.8)).mul(strip.oneMinus()).toVar();
      stones.color.mulAssign(chipped.mul(tarred.oneMinus()).mul(-0.12).mul(grain).add(1));
      const sunk = chipped.mul(0.006).add(smoothstep(0.012, -0.012, rim).mul(has).mul(0.007)).toVar();
      stones.slope.addAssign(gradient(sunk, wx, wy).clamp(-0.45, 0.45));
      const litter = smoothstep(0.58, 0.85, fine.b.mul(0.5).add(noise(world.div(0.9)).r.mul(0.5)).add(smoothstep(1.7, 2.6, data.z).mul(0.24)).add(smoothstep(0.75, 0.6, data.z).mul(strip.oneMinus()).mul(0.1)).add(grain.sub(1).mul(-0.35))).toVar();
      stones.color.assign(mix(stones.color, vec3(0.17, 0.155, 0.13), litter.mul(0.28)));
      // data.z: Abstand zur Fahrbahn; am hinteren Rand sammelt sich Schmutz und Moos.
      const blotch = noise(world.div(2.9).add(0.13)).toVar();
      const tone = float(1).add(broad.r.sub(0.5).mul(0.18)).add(blotch.r.sub(0.5).mul(0.13).mul(strip.mul(0.6).oneMinus())).add(fine.g.sub(0.5).mul(0.12));
      // Etwas hellere, ausgewaschene Stellen neben dunkleren
      stones.color.mulAssign(mix(vec3(1), mix(vec3(0.97, 0.98, 1), vec3(1.06, 1.04, 1), smoothstep(0.36, 0.64, blotch.g.mul(0.6).add(broad.b.mul(0.4)))), strip.mul(0.6).oneMinus()));
      const moss = smoothstep(0.42, 0.1, stones.height).mul(smoothstep(0.45, 0.7, broad.b.add(fine.r.sub(0.5).mul(0.4))));
      color.assign(mix(stones.color.mul(tone), vec3(0.05, 0.062, 0.022), moss.mul(0.7)));
      // In der Mitte wird gelaufen, hinten und in Laubschmutz und Moos bleibt der Belag stumpf
      const walked = smoothstep(0.35, 0.65, blotch.a.mul(0.5).add(broad.a.mul(0.5))).mul(smoothstep(2.2, 1.4, data.z).mul(0.7).add(0.3));
      rough.assign(mix(polish(mix(tar.height, pavers.height, strip), walked.mul(0.8)), float(GLOSS.joint), litter.mul(0.7).max(moss).max(chipped)));
      rough.assign(mix(rough, float(0.55), tarred));
      slope.assign(stones.slope);
      // Schachtdeckel und kleine Straßenkappen von Wasser und Gas
      const nook = floor(along.div(COVER.every));
      // wie coverAt in ground-mesh.ts
      const spoke = vec2(along.sub(nook.add(0.5).mul(COVER.every)).sub(fract(nook.mul(0.618)).sub(0.5).mul(9)), data.z.sub(fract(nook.mul(0.414)).mul(0.6).add(1.05))).toVar();
      If(max(abs(spoke.x), abs(spoke.y)).lessThan(0.38).and(lidded), () => {
        const size = select(fract(nook.mul(0.732)).lessThan(0.5), float(COVER.small), float(COVER.large));
        const radius = spoke.length();
        const soft = dFdx(world).length().add(0.003);
        const iron = smoothstep(size.add(soft), size, radius);
        const frame = smoothstep(0.008, 0.003, abs(radius.sub(size.mul(0.88))));
        const knobs = smoothstep(0.2, 0.36, vec2(fract(spoke.x.div(0.034)).sub(0.5), fract(spoke.y.div(0.034)).sub(0.5)).length());
        const collar = smoothstep(size.add(0.07), size.add(0.055), max(abs(spoke.x), abs(spoke.y)));
        color.mulAssign(mix(float(1), float(0.72), collar));
        color.assign(mix(color, vec3(0.135, 0.12, 0.105).mul(knobs.mul(-0.45).add(1.1)).mul(frame.mul(0.65).oneMinus()), iron));
        rough.assign(mix(rough, float(0.6), iron));
        slope.mulAssign(iron.mul(0.7).oneMinus());
      });
    }).ElseIf(part.equal(PART.kerb).or(part.equal(PART.edging)), () => {
      const stone = layer(ROAD_LOOKS.kerb, local, lx, ly, ROAD_LOOKS.kerb.bump);
      const joint = abs(fract(along).sub(0.5)).mul(2);
      const gap = smoothstep(0.984, 0.994, joint);
      const each = noise(vec2(floor(along).mul(0.137), 0.3)).r.sub(0.5).mul(0.35).add(1);
      const dirt = smoothstep(0.35, 0.8, broad.g.add(fine.r.sub(0.5).mul(0.6))).mul(0.3);
      color.assign(stone.color.mul(each).mul(dirt.oneMinus()).mul(gap.mul(0.75).oneMinus()));
      rough.assign(mix(polish(stone.height, each.sub(0.7).clamp(0, 0.6)), float(GLOSS.joint), dirt.mul(2.5).max(gap)));
    }).ElseIf(part.equal(PART.gutter), () => {
      const stones = layer(ROAD_LOOKS.gutter, sunkenLocal(ROAD_LOOKS.gutter, float(1)), lx, ly, ROAD_LOOKS.gutter.bump);
      const dirt = smoothstep(0.4, 0.75, broad.a.add(fine.b.sub(0.5).mul(0.5)));
      color.assign(mix(stones.color, vec3(0.075, 0.066, 0.05), dirt.mul(0.45)).mul(smoothstep(0, 0.5, stones.height).mul(0.5).add(0.5)));
      slope.assign(stones.slope);
      rough.assign(mix(polish(stones.height, float(0.75)), float(GLOSS.joint), dirt.mul(0.8)));
    }).Else(() => {
      color.assign(vec3(0.085, 0.07, 0.05).mul(fine.r.add(0.5)));
      rough.assign(1);
    });

    const distance = positionWorld.sub(cameraPosition).length();
    return SurfaceResult(vec4(color, rough), slope.mul(smoothstep(18, 60, distance).oneMinus()));
  });
  applySurface(material, surface, textures.noise);
  return material;
}
