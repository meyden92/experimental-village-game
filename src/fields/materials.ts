import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cameraProjectionMatrix, dFdx, dFdy, float, floor, Fn, fract, int, max, min, mix, normalize, normalLocal, positionGeometry, positionLocal,
  positionWorld, screenSize, select, smoothstep, texture, transformNormalToView, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { fadeInFrontOfCat } from '../cat/occlusion.ts';
import { crisp } from '../effects/detail.ts';
import { LOOKS } from '../ground/materials.ts';
import { catPush, clearCamera } from '../ground/near-cat.ts';
import { layerIndex, TEXTURE_MEAN, type GroundTextures } from '../ground/textures.ts';
import { sunlight } from '../sky/sunlight.ts';
import { still, windAt, windBefore } from '../ground/wind.ts';
import { soak } from '../sky/wetness.ts';
import { CROPS, RIDGE, ROW, TRAMLINE, type Crop } from './data.ts';
import { CLODS, NEAR_END, RIDGE_PIECE } from './scatter.ts';

// Die Typen von TSL verfolgen Vektorgrößen so eng, dass zusammengesetzte Funktionen kaum lesbar bleiben.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Laub: Bildfarben sind heller als die Pflanze im Bestand. */
const LEAF = { gain: 0.92, spread: 0.3, rough: 0.55 };
/** So dunkel steht der Bewuchs unter Bäumen. */
const SHADED = 0.5;
/** Trockener Torf auf der Krone, feuchter in der Furche; linear */
const PEAT = { crest: [0.112, 0.086, 0.056], furrow: [0.052, 0.038, 0.024], texture: 1.5, flank: 0.06 } as const;
/** Grannen: halbe Breite in Metern, kleinste Breite in Pixeln, größte halbe Breite, kleinster Anteil, der stehen bleibt. Rang 8 ist ein Halm. */
const AWN = { half: 0.00045, straw: 0.0018, pixels: 1.1, limit: 0.003, least: 0.25, ranks: 8 } as const;
/** Ferne Fläche je Frucht: Höhe in Metern, Entfernung, in der sie hochwächst, wie viel Boden die Pflanzen von oben decken */
const CANOPY: Record<Crop, { height: number; rise: readonly [number, number]; cover: number; tint: readonly [number, number, number] }> = {
  potato: { height: 0.36, rise: [27, 43], cover: 0.48, tint: [0.42, 0.57, 0.5] },
  maize: { height: 0.36, rise: [27, 43], cover: 0.46, tint: [0.6, 0.76, 0.78] },
  wheat: { height: 0.66, rise: [15, 28], cover: 0.96, tint: [0.72, 0.8, 0.6] },
  barley: { height: 0.72, rise: [15, 28], cover: 0.96, tint: [0.84, 1.2, 1.03] },
};
export const canopyHeight = (crop: Crop): number => CANOPY[crop].height;

/** Rain in der Ferne: Höhe in Metern, Entfernung, in der er hochwächst, Farben von saftig bis verblüht; linear */
const VERGE = { height: 0.62, rise: [24, 46], fresh: [0.085, 0.13, 0.038], ripe: [0.145, 0.148, 0.062] } as const;

const vec = (c: readonly number[]): N => vec3(c[0]!, c[1]!, c[2]!);
const noiseAt = (textures: GroundTextures, at: N): N => (texture(textures.noise, at) as N).level(0);

/** Licht, das von hinten durch die Blätter scheint, wie beim Gras */
function glow(material: THREE.MeshSSSNodeMaterial, tint: N, scale: number): void {
  material.thicknessColorNode = tint.mul(vec3(1.2, 1.2, 0.5));
  material.thicknessDistortionNode = float(0.25);
  material.thicknessAmbientNode = float(0.12);
  material.thicknessAttenuationNode = float(0.5);
  material.thicknessPowerNode = float(3);
  material.thicknessScaleNode = float(scale);
}

/** Alle Pflanzen der Felder und Raine. Lage je Exemplar steht in `a` und `b`, siehe scatter.ts. */
export function createPlantMaterial(textures: GroundTextures, atlas: THREE.Texture, masked: boolean): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: LEAF.rough, metalness: 0, alphaTest: 0.42 });
  material.specularIntensity = 0.35;
  const normal = vec3(0, 1, 0).toVarying('vFieldNormal') as N;
  const tint = vec3(0).toVarying('vFieldTint') as N;
  material.positionNode = Fn(() => {
    const a = attribute('a', 'vec4') as N, b = attribute('b', 'vec4') as N;
    const root = a.xyz.toVar(), shaded = b.w.lessThan(0), stretch = abs(b.w);
    const turn = (v: N) => vec3(v.x.mul(b.x).sub(v.z.mul(b.y)), v.y, v.x.mul(b.y).add(v.z.mul(b.x)));
    const own = turn(positionGeometry).mul(vec3(1, stretch, 1)).mul(a.w).mul(clearCamera(root).mul(0.9).add(0.1)).toVar();
    const push = catPush(root).toVar();
    // Grannen sind Linien. Was sie für ein ganzes Pixel zu breit werden, gleichen fehlende Nachbarn aus, sonst zerfallen sie in Punkte.
    const code = floor((attribute('shade', 'float') as N).div(2)).toVar();
    const isAwn = code.greaterThan(0.5).toVar();
    const along = turn(attribute('normal', 'vec3')).toVar();
    const gaze = cameraPosition.sub(root.add(own)).toVar(), away = gaze.length().toVar();
    const half = max(away.mul(AWN.pixels).div((screenSize as N).y.mul((cameraProjectionMatrix as N).element(1).y)), smoothstep(0.08, 0.7, away).mul(AWN.half * 0.75)).clamp(0, AWN.limit).toVar();
    const share = max(float(AWN.half).div(half), AWN.least);
    const rank = floor(code.sub(1).div(2)).add(0.5).div(AWN.ranks);
    const isStraw = rank.greaterThan(1).toVar();
    const side = code.sub(1).sub(floor(code.sub(1).div(2)).mul(2)).mul(2).sub(1);
    const flank = normalize(along.cross(gaze).add(vec3(1e-5, 0, 0)));
    own.addAssign(flank.mul(select(isStraw, max(half, AWN.straw), select(isAwn.and(rank.lessThan(share)), half, 0)).mul(side)));
    const lift = own.y.max(0).toVar();
    // Unten steif, oben biegsam
    const wind = windAt(textures, root.xz).toVar();
    const limber = lift.mul(lift.mul(1.6).min(1.2)).toVar();
    const bend = wind.mul(0.75).add(push.xy.mul(1.3)).mul(limber).toVar();
    const position = root.add(own).add(vec3(bend.x, bend.length().mul(-0.35), bend.y)).toVar();
    const toCamera = normalize(cameraPosition.sub(position)).toVar();
    const n = (select as N)(isAwn, normalize(gaze.sub(along.mul(gaze.dot(along)))), along).toVar();
    // Ein flacher Halm bekommt die Wölbung eines runden, sonst stünde der Bestand innen zu hell.
    n.assign((select as N)(isStraw, normalize(n.add(flank.mul(side))), n));
    const facing = n.mul(select(n.dot(toCamera).lessThan(0), -1, 1));
    normal.assign(normalize(mix(facing, vec3(0, 1, 0), 0.42)));
    const field = noiseAt(textures, root.xz.div(19)).toVar();
    const shade = (attribute('shade', 'float') as N).sub(code.mul(2));
    const hue = vec3(b.z.sub(0.5).mul(LEAF.spread).add(field.r.sub(0.5).mul(0.5)).add(1), 1, field.g.sub(0.5).mul(0.3).add(1));
    tint.assign(hue.mul(shade).mul(select(shaded, SHADED, 1)).mul(field.b.sub(0.5).mul(0.4).add(LEAF.gain)));
    const before = windBefore(textures, root.xz, wind, cameraPosition.sub(root).length()).mul(0.75).mul(limber);
    return still(position, vec3(before.x, 0, before.y));
  })();
  const leaf = (texture(atlas, uv()) as N).toVar();
  // Weiße Blüten bleiben weiß: ohne Farbspiel der Blätter und ohne gelbes Licht von hinten.
  const high = max(leaf.r, max(leaf.g, leaf.b)), low = min(leaf.r, min(leaf.g, leaf.b));
  const pale = smoothstep(0.45, 0.2, high.sub(low).div(high.max(0.02))).mul(smoothstep(0.2, 0.4, leaf.g)).toVar();
  const color = leaf.rgb.mul(mix(tint, vec3(tint.g.mul(1.25)), pale)).toVar();
  material.colorNode = vec4(color, 1);
  // In der Ferne mitteln Mipmaps dünne Halme weg.
  const distance = positionWorld.sub(cameraPosition).length();
  material.opacityNode = leaf.a.mul(smoothstep(6, 60, distance).mul(0.7).add(1));
  material.normalNode = transformNormalToView(normalize(normal));
  // Der Versatz der Schattenkarte folgt der Normale des Netzes. Sie kennt die Drehung je Exemplar nicht, das gäbe dunkle Punkte auf den Blättern.
  // Darum rückt der Punkt zur Sonne und senkrecht vom Blatt weg, denn viele Blätter stehen fast in Richtung des Lichts.
  const toSun = sunlight.direction as N;
  const flat = normalize(dFdx(positionWorld).cross(dFdy(positionWorld))).toVar();
  const away = flat.mul(select(flat.dot(toSun).lessThan(0), -1, 1));
  material.receivedShadowPositionNode = positionWorld.add(toSun.add(away).mul(smoothstep(8, 20, distance).mul(0.035).add(0.014)));
  // Dürre Blütenstände und braune Samen lassen kaum Licht durch, sie glühten sonst rostrot.
  const alive = smoothstep(-0.25, 0.1, leaf.g.sub(leaf.r).div(leaf.g.max(0.02))).mul(0.8).add(0.2);
  glow(material, mix(color.mul(alive), color.mul(vec3(0.6, 0.72, 2)), pale), 2.6);
  if (masked) fadeInFrontOfCat(material);
  return material;
}

/** Ein Dammstück: x von 0 bis 1 längs, z von -0,5 bis 0,5 quer */
export function ridgeGeometry(along: number, across: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(1, 1, along, across).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
  geometry.deleteAttribute('uv');
  return geometry;
}

/** Kartoffeldämme aus dunklem Moorboden: Form und Klumpen rechnet der Shader aus der Weltlage, darum gibt es keine Nähte. */
export function createRidgeMaterial(textures: GroundTextures): THREE.NodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  material.userData.soaked = true;
  const slopes = vec3(0).toVarying('vRidge') as N;
  const soilAt = vec2(0).toVarying('vRidgeSoil') as N;
  const [end, begin] = [NEAR_END.potato, NEAR_END.potato - 12];

  /** Höhe über dem Gelände an Weltlage und Querabstand zur Reihenmitte */
  const relief = (at: N, off: N, taper: N): N => {
    const wobble = noiseAt(textures, at.div(3.1)).r.sub(0.5).mul(0.07);
    const profile = smoothstep(RIDGE.foot, RIDGE.crown, abs(off.add(wobble)));
    const clods = noiseAt(textures, at.div(0.9)).toVar();
    const lumps = clods.g.sub(0.5).mul(0.05).add(noiseAt(textures, at.div(0.31)).b.sub(0.5).mul(0.022));
    // Die Furche liegt knapp über dem Gelände, das sonst durchstieße.
    return profile.mul(RIDGE.height).add(lumps.mul(profile.mul(0.6).add(0.4))).mul(taper).add(0.022);
  };

  material.positionNode = Fn(() => {
    const a = attribute('a', 'vec4') as N, b = attribute('b', 'vec4') as N;
    const dir = b.xy, side = vec2(b.y.negate(), b.x);
    const t = positionGeometry.x.toVar();
    const off = positionGeometry.z.mul(ROW.potato).toVar();
    const at = a.xy.add(dir.mul(t.sub(0.5).mul(RIDGE_PIECE))).add(side.mul(off)).toVar();
    const base = mix(a.z, a.w, t);
    const distance = vec3(at.x, base, at.y).sub(cameraPosition).length();
    const taper = mix(b.z, b.w, t).mul(smoothstep(end, begin, distance)).toVar();
    const e = 0.03;
    const here = relief(at, off, taper).toVar();
    const alongSlope = relief(at.add(dir.mul(e)), off, taper).sub(here).div(e);
    const acrossSlope = relief(at.add(side.mul(e)), off.add(e), taper).sub(here).div(e);
    const slope = dir.mul(alongSlope).add(side.mul(acrossSlope)).toVar();
    slopes.assign(vec3(slope, here.div(RIDGE.height)));
    // Die Flanke ist länger als ihr Grundriss. Ohne Zuschlag zöge sich die Erde dort in Streifen.
    const line = floor(a.y.mul(b.x).sub(a.x.mul(b.y)).div(ROW.potato));
    const flank = smoothstep(RIDGE.crown, RIDGE.foot, abs(off)).mul(select(off.lessThan(0), -1, 1));
    soilAt.assign(at.add(side.mul(line.mul(2).add(flank).mul(PEAT.flank))));
    return still(vec3(at.x, base.add(here).sub(smoothstep(end - 2, end, distance).mul(0.1)), at.y));
  })();

  const at = soilAt.div(PEAT.texture);
  const [dx, dy] = [crisp(dFdx(at)), crisp(dFdy(at))];
  const layer = int(layerIndex('peat'));
  const soil = (texture(textures.color, at) as N).depth(layer).grad(dx, dy).rgb.div(TEXTURE_MEAN);
  const detail = ((texture(textures.normal, at) as N).depth(layer).grad(dx, dy).rgb).toVar();
  const dry = smoothstep(0.15, 1.05, slopes.z.add(noiseAt(textures, positionWorld.xz.div(2.3)).r.sub(0.5).mul(0.7)));
  const color = mix(vec(PEAT.furrow), vec(PEAT.crest), dry).mul(soil).mul(smoothstep(0, 0.4, detail.z).mul(0.4).add(0.6));
  const wet = soak({ color: color as N, roughness: float(1) as N, slope: detail.xy.mul(2).sub(1).mul(1.1) as N }, textures.noise);
  material.colorNode = wet.color;
  material.roughnessNode = wet.roughness;
  const fine = (wet.slope as N).mul(smoothstep(18, 40, positionWorld.sub(cameraPosition).length()).oneMinus());
  material.normalNode = transformNormalToView(normalize(vec3(slopes.x.negate().add(fine.x), 1, slopes.y.negate().add(fine.y))));
  return material;
}

/** Ein kantiger Krümel mit Radius 1, harte Flächen und nur 20 Dreiecke */
export function clodGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const bump = 0.82 + 0.36 * Math.abs(Math.sin(x * 12.9 + y * 78.2 + z * 37.7));
    position.setXYZ(i, x * bump, y * bump, z * bump);
  }
  geometry.computeVertexNormals();
  geometry.deleteAttribute('uv');
  return geometry;
}

/** Erdkrümel nah an der Kamera. Sie schrumpfen in den Boden, bevor ihre Grenze zu sehen wäre. */
export function createClodMaterial(textures: GroundTextures): THREE.NodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 1 });
  material.userData.soaked = true;
  const normal = vec3(0, 1, 0).toVarying('vClodNormal') as N;
  const tint = vec3(0).toVarying('vClodTint') as N;
  material.positionNode = Fn(() => {
    const a = attribute('a', 'vec4') as N, b = attribute('b', 'vec4') as N;
    const turn = (v: N) => vec3(v.x.mul(b.x).sub(v.z.mul(b.y)), v.y, v.x.mul(b.y).add(v.z.mul(b.x)));
    const root = a.xyz.toVar();
    const end = a.w.mul(0.65 / CLODS.size[1]).add(0.35).mul(CLODS.until).toVar();
    const size = a.w.mul(smoothstep(end, end.mul(0.6), root.sub(cameraPosition).length())).toVar();
    const flat = vec3(1, b.w, 1);
    normal.assign(normalize(mix(normalize(turn((attribute('normal', 'vec3') as N).div(flat))), vec3(0, 1, 0), 0.6)));
    // Oben trocknet ein Krümel ab, unten bleibt er dunkel.
    const up = positionGeometry.y.mul(0.5).add(0.5);
    tint.assign(vec(LOOKS.peat.color).mul(up.mul(b.z.mul(0.5).add(0.5)).add(0.4)));
    return still(root.add(turn(positionGeometry.mul(flat)).mul(size)));
  })();
  const at = positionWorld.xz.add(positionWorld.y).div(0.7);
  const grain = (texture(textures.color, at) as N).depth(int(layerIndex('peat'))).grad(crisp(dFdx(at)), crisp(dFdy(at))).rgb.div(TEXTURE_MEAN);
  const wet = soak({ color: tint.mul(grain) as N, roughness: float(1) as N, slope: vec2(0) as N }, textures.noise);
  material.colorNode = wet.color;
  material.roughnessNode = wet.roughness;
  material.normalNode = transformNormalToView(normalize(normal));
  return material;
}

/**
 * Bestand in der Ferne als geschlossene Fläche auf Pflanzenhöhe. `row` je Ecke: Richtung der Reihen, Nummer der
 * Frucht, Anteil der Höhe (0 am Fuß des Feldrands). Nah an der Kamera sinkt sie unter den Boden.
 */
export function createCanopyMaterial(textures: GroundTextures, colors: Record<Crop, readonly number[]>): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
  material.specularIntensity = 0.25;
  const row = attribute('row', 'vec4') as N;
  const crop = floor(row.z.add(0.5));
  const byCrop = <T>(value: (crop: Crop) => T, wrap: (v: T) => N): N =>
    CROPS.slice(1).reduce((other, name, i) => select(crop.equal(i + 1), wrap(value(name)), other), wrap(value(CROPS[0])));
  const number = (value: (crop: Crop) => number) => byCrop(value, (v) => float(v));

  material.positionNode = Fn(() => {
    // Die Zelle liegt nur verschoben in der Welt, ihre Ecke steht im Attribut `corner`.
    const world = positionLocal.add(attribute('corner', 'vec3')).toVar() as N;
    // Mit der Höhe gemessen wie bei den einzelnen Pflanzen, sonst bleibt unter einer hohen Kamera ein kahler Kreis
    const distance = world.sub(cameraPosition).length().toVar();
    const [from, to] = [number((c) => CANOPY[c].rise[0]).toVar(), number((c) => CANOPY[c].rise[1]).toVar()];
    const grown = distance.sub(from).div(to.sub(from)).clamp(0, 1).toVar();
    const uneven = noiseAt(textures, world.xz.div(37)).r.sub(0.5).mul(0.3).add(1);
    const top = number((c) => CANOPY[c].height).mul(uneven).mul(grown).mul(row.w);
    // Vor dem Hochwachsen ganz weg, sonst stößt sie durch unebenen Boden
    return still(positionLocal.add(vec3(0, top.sub(select(grown.lessThan(0.02), 2, grown.oneMinus().mul(0.12))), 0)));
  })();

  const parts = Fn(() => {
    const at = positionWorld.xz.toVar();
    const direction = normalize(row.xy).toVar();
    const across = at.y.mul(direction.x).sub(at.x.mul(direction.y)).toVar();
    const isCereal = crop.greaterThan(1.5).toVar();
    const view = cameraPosition.sub(positionWorld).toVar();
    const distance = view.length().toVar();
    const broad = noiseAt(textures, at.div(23)).toVar(), wide = noiseAt(textures, at.div(170)).toVar();
    // Das Rauschbild wiederholt sich alle 1,9 m. Von weitem stünde es als Karo im Feld.
    const fine = mix(noiseAt(textures, at.div(1.9)), vec4(0.5), smoothstep(18, 55, distance)).toVar();

    const phase = across.div(ROW.potato).toVar();
    const blur = max(abs(dFdx(phase)), abs(dFdy(phase))).toVar();
    const off = abs(fract(phase).sub(0.5)).mul(2);
    // Feuchte und magere Stellen ziehen sich mit der Bearbeitung in Reihenrichtung, so zeigt es auch das Luftbild.
    const run = at.x.mul(direction.x).add(at.y.mul(direction.y));
    const streak = noiseAt(textures, vec2(across.div(19), run.div(190))).toVar();
    const cover = number((c) => CANOPY[c].cover).add(streak.r.sub(0.5).mul(select(isCereal, 0, 0.45))).toVar();
    // Nah hat die Reihe gefranste Blattränder und Lücken, sonst sähe man, wo die einzelnen Pflanzen aufhören.
    const leafy = noiseAt(textures, at.div(0.73)).toVar(), close = smoothstep(85, 45, distance).toVar();
    const line = smoothstep(cover.add(0.22), cover.sub(0.22), off.add(fine.r.sub(0.5).mul(0.55)).add(leafy.r.sub(0.5).mul(close).mul(1.3)));
    const rows = select(isCereal, float(1), mix(line, cover, smoothstep(0.42, 0.95, blur)));
    // Flach gesehen verdecken die Pflanzen den Boden zwischen den Reihen.
    const height = number((c) => CANOPY[c].height);
    const flat = height.div(ROW.potato).mul(distance).div(abs(view.y).max(0.05)).mul(0.55);
    const seen = (rows as N).add(rows.oneMinus().mul(flat.sub(0.4).clamp(0, 1))).toVar();
    // Fahrgassen
    const lane = across.sub(floor(across.div(TRAMLINE.every)).mul(TRAMLINE.every)).sub(TRAMLINE.every / 2);
    const track = smoothstep(TRAMLINE.width / 2 + 0.06, TRAMLINE.width / 2 - 0.06, abs(abs(lane).sub(TRAMLINE.gauge / 2)));
    const deep = flat.oneMinus().clamp(0.1, 1);
    seen.mulAssign(select(isCereal, track.mul(deep).mul(0.85).oneMinus(), float(1)));

    const leaf = byCrop((c) => colors[c].map((v, i) => v * CANOPY[c].tint[i]!), vec).toVar();
    // Flach gesehen stehen Ähren und Grannen vor der Sonne, von oben schaut man in die grünen Halme.
    const low = smoothstep(0.3, 0.08, abs(view.y).div(distance)).toVar();
    leaf.mulAssign(mix(vec3(1), vec3(1.22, 1.02, 0.62), select(isCereal, low, 0)));
    const patchy = vec3(streak.g.sub(0.5).mul(0.55).add(wide.g.sub(0.5).mul(0.4)).add(1), streak.g.sub(0.5).mul(0.22).add(1), 1);
    // Wind läuft als helle Welle über das Getreide.
    const wave = (windAt(textures, at).length() as N).mul(select(isCereal, 1.5, 0.4));
    const tone = streak.b.sub(0.5).mul(0.65).add(broad.b.sub(0.5).mul(0.15)).add(wide.r.sub(0.5).mul(0.3)).add(fine.g.sub(0.5).mul(select(isCereal, 0.2, 0.5))).add(0.85).add(wave).add(leafy.g.sub(0.5).mul(close).mul(select(isCereal, 0.3, 0.9)));
    const soil = mix(vec(PEAT.furrow), vec(PEAT.crest), streak.b.mul(0.9));
    return vec4((mix as N)(soil, leaf.mul(patchy).mul(tone), seen), seen);
  })().toVar() as N;
  material.colorNode = parts.rgb;
  const grain = noiseAt(textures, positionWorld.xz.div(2.7)).toVar();
  const near = smoothstep(60, 20, positionWorld.sub(cameraPosition).length());
  // Jede Reihe ist ein kleiner Wall: Zur Sonne hin hell, dahinter dunkel, solange sie breiter ist als ein paar Pixel.
  const along = normalize(row.xy), phase = positionWorld.z.mul(along.x).sub(positionWorld.x.mul(along.y)).div(ROW.potato);
  // Einzelne Pflanzen unterbrechen ihn, sonst sähe das Feld aus wie Wellblech.
  const gaps = noiseAt(textures, positionWorld.xz.div(1.3)).g.mul(0.7).add(noiseAt(textures, positionWorld.xz.div(7)).b.mul(0.9));
  const far = smoothstep(38, 60, positionWorld.sub(cameraPosition).length());
  const lean = fract(phase).sub(0.5).mul(1.1).mul(gaps).mul(far).mul(smoothstep(0.5, 0.15, max(abs(dFdx(phase)), abs(dFdy(phase))))).mul(select(crop.greaterThan(1.5), 0, 1));
  const bumps = vec3(grain.r.sub(0.5), 0, grain.g.sub(0.5)).mul(near.mul(1.6)).add(vec3(along.y.negate(), 0, along.x).mul(lean));
  material.normalNode = transformNormalToView(normalize(normalLocal.add(bumps)));
  glow(material, parts.rgb.mul(parts.a), 2);
  return material;
}

/** Hohes Gras der Feldränder in der Ferne, Form aus canopy.ts. `edge`: nach außen x, z und Anteil der Höhe */
export function createVergeMaterial(textures: GroundTextures): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  material.specularIntensity = 0.2;
  const edge = attribute('edge', 'vec3') as N;
  material.positionNode = Fn(() => {
    const world = positionLocal.add(attribute('corner', 'vec3')).toVar() as N;
    const grown = smoothstep(VERGE.rise[0], VERGE.rise[1], world.sub(cameraPosition).length()).toVar();
    // Mal breit und hoch, mal fast nichts: Kein Rain läuft gleichmäßig.
    const rough = noiseAt(textures, world.xz.div(13)).toVar(), fine = noiseAt(textures, world.xz.div(4.3)).toVar();
    const lush = rough.r.mul(0.9).add(fine.g.mul(0.7)).sub(0.25).clamp(0.08, 1.3).toVar();
    const top = edge.z.mul(lush).mul(VERGE.height).mul(grown).sub(grown.oneMinus().mul(0.5)).sub(select(edge.z.lessThan(0.01), 0.08, 0));
    const wide = edge.xy.mul(fine.b.sub(0.5).mul(1.6).add(rough.g.sub(0.5).mul(0.9)));
    return still(positionLocal.add(vec3(wide.x, top, wide.y)));
  })();
  const at = positionWorld.xz;
  const distance = positionWorld.sub(cameraPosition).length();
  const broad = noiseAt(textures, at.div(17)).toVar();
  const fine = mix(noiseAt(textures, at.div(1.7)), vec4(0.5), smoothstep(40, 120, distance)).toVar();
  const ripe = smoothstep(0.25, 0.8, broad.r.mul(0.6).add(fine.g.mul(0.5)).add(edge.z.sub(0.45).mul(0.5)));
  const color = mix(vec(VERGE.fresh), vec(VERGE.ripe), ripe).mul(fine.r.sub(0.5).mul(0.9).add(broad.b.sub(0.5).mul(0.5)).add(1));
  material.colorNode = color;
  // Halme stehen aufrecht: Das Licht fällt auf den Streifen wie auf die Wiese, nur etwas rauer.
  material.normalNode = transformNormalToView(normalize(vec3(edge.x.mul(0.35), 1, edge.y.mul(0.35)).add(vec3(fine.b.sub(0.5), 0, fine.a.sub(0.5)).mul(0.9))));
  glow(material, color, 1.6);
  return material;
}
