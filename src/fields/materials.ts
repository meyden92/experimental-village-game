import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, dFdx, dFdy, float, floor, Fn, fract, int, max, min, mix, normalize, normalLocal, positionGeometry, positionLocal,
  positionWorld, select, smoothstep, texture, transformNormalToView, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { fadeInFrontOfCat } from '../cat/occlusion.ts';
import { crisp } from '../effects/detail.ts';
import { catPush, clearCamera } from '../ground/grass.ts';
import { layerIndex, TEXTURE_MEAN, type GroundTextures } from '../ground/textures.ts';
import { still, windAt, windBefore } from '../ground/wind.ts';
import { shadeAlong } from '../sky/sun-shadow.ts';
import { soak } from '../sky/wetness.ts';
import { CROPS, RIDGE, ROW, TRAMLINE, type Crop } from './data.ts';
import { NEAR_END, RIDGE_PIECE } from './scatter.ts';

// Die Typen von TSL verfolgen Vektorgrößen so eng, dass zusammengesetzte Funktionen kaum lesbar bleiben.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Laub: Bildfarben sind heller als die Pflanze im Bestand. */
const LEAF = { gain: 0.92, spread: 0.3, rough: 0.55 };
/** So dunkel steht der Bewuchs unter Bäumen. */
const SHADED = 0.5;
/** Trockener Torf auf der Krone, feuchter in der Furche; linear */
const PEAT = { crest: [0.108, 0.086, 0.066], furrow: [0.048, 0.038, 0.029], texture: 1.15, flank: 0.06 } as const;
/** Ferne Fläche je Frucht: Höhe in Metern, Entfernung, in der sie hochwächst, wie viel Boden die Pflanzen von oben decken */
const CANOPY: Record<Crop, { height: number; rise: readonly [number, number]; cover: number; tint: readonly [number, number, number] }> = {
  potato: { height: 0.36, rise: [27, 43], cover: 0.58, tint: [0.47, 0.6, 0.56] },
  maize: { height: 0.36, rise: [27, 43], cover: 0.4, tint: [0.66, 0.68, 0.6] },
  wheat: { height: 0.66, rise: [15, 28], cover: 0.96, tint: [0.72, 0.8, 0.6] },
  barley: { height: 0.72, rise: [15, 28], cover: 0.96, tint: [0.7, 0.92, 0.7] },
};
export const canopyHeight = (crop: Crop): number => CANOPY[crop].height;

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
export function createPlantMaterial(textures: GroundTextures, atlas: THREE.Texture, sun: THREE.Vector3, masked: boolean): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: LEAF.rough, metalness: 0, alphaTest: 0.42 });
  material.specularIntensity = 0.35;
  const normal = vec3(0, 1, 0).toVarying('vFieldNormal') as N;
  const tint = vec3(0).toVarying('vFieldTint') as N;
  const leafFace = vec3(0, 1, 0).toVarying('vFieldFace') as N;
  material.positionNode = Fn(() => {
    const a = attribute('a', 'vec4') as N, b = attribute('b', 'vec4') as N;
    const root = a.xyz.toVar(), shaded = b.w.lessThan(0), stretch = abs(b.w);
    const turn = (v: N) => vec3(v.x.mul(b.x).sub(v.z.mul(b.y)), v.y, v.x.mul(b.y).add(v.z.mul(b.x)));
    const own = turn(positionGeometry).mul(vec3(1, stretch, 1)).mul(a.w).mul(clearCamera(root).mul(0.9).add(0.1)).toVar();
    const push = catPush(root).toVar();
    const lift = own.y.max(0).toVar();
    // Unten steif, oben biegsam
    const wind = windAt(textures, root.xz).toVar();
    const limber = lift.mul(lift.mul(1.6).min(1.2)).toVar();
    const bend = wind.mul(0.75).add(push.xy.mul(1.3)).mul(limber).toVar();
    const position = root.add(own).add(vec3(bend.x, bend.length().mul(-0.35), bend.y)).toVar();
    const toCamera = normalize(cameraPosition.sub(position)).toVar();
    const n = turn(attribute('normal', 'vec3')).toVar();
    const facing = n.mul(select(n.dot(toCamera).lessThan(0), -1, 1));
    leafFace.assign(n);
    normal.assign(normalize(mix(facing, vec3(0, 1, 0), 0.42)));
    const field = noiseAt(textures, root.xz.div(19)).toVar();
    const shade = attribute('shade', 'float') as N;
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
  const toSun = vec(sun.toArray());
  const flat = normalize(dFdx(positionWorld).cross(dFdy(positionWorld))).toVar();
  const away = flat.mul(select(flat.dot(toSun).lessThan(0), -1, 1));
  material.receivedShadowPositionNode = positionWorld.add(toSun.add(away).mul(smoothstep(8, 20, distance).mul(0.035).add(0.014)));
  // Der Schattenfilter braucht die wahre Neigung des Blatts, sonst rauschen dunkle Punkte in jeden Halbschatten.
  const plane = leafFace.mul(select(leafFace.dot(toSun).lessThan(0), -1, 1)) as N;
  shadeAlong(material, plane.normalize());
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
    const distance = world.xz.sub(cameraPosition.xz).length().toVar();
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
    const cover = number((c) => CANOPY[c].cover).toVar();
    const line = smoothstep(cover.add(0.22), cover.sub(0.22), off.add(fine.r.sub(0.5).mul(0.55)));
    const rows = select(isCereal, float(1), mix(line, cover, smoothstep(0.3, 0.9, blur)));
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
    const patchy = vec3(broad.r.sub(0.5).mul(0.42).add(wide.g.sub(0.5).mul(0.5)).add(1), broad.r.sub(0.5).mul(0.2).add(1), 1);
    // Wind läuft als helle Welle über das Getreide.
    const wave = (windAt(textures, at).length() as N).mul(select(isCereal, 1.5, 0.4));
    const tone = broad.b.sub(0.5).mul(0.45).add(wide.r.sub(0.5).mul(0.45)).add(fine.g.sub(0.5).mul(0.5)).add(0.85).add(wave);
    const soil = mix(vec(PEAT.furrow), vec(PEAT.crest), 0.75).mul(broad.g.mul(0.5).add(0.75));
    return vec4((mix as N)(soil, leaf.mul(patchy).mul(tone), seen), seen);
  })().toVar() as N;
  material.colorNode = parts.rgb;
  const grain = noiseAt(textures, positionWorld.xz.div(2.7)).toVar();
  const near = smoothstep(60, 20, positionWorld.sub(cameraPosition).length());
  material.normalNode = transformNormalToView(normalize(normalLocal.add(vec3(grain.r.sub(0.5), 0, grain.g.sub(0.5)).mul(near.mul(1.6)))));
  glow(material, parts.rgb.mul(parts.a), 2);
  return material;
}
