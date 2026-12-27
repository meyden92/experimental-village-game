import * as THREE from 'three/webgpu';
import {
  atan, attribute, bool, cos, dFdx, dFdy, float, floor, Fn, fract, interleavedGradientNoise, int, max, mix, mod, normalize, modelWorldMatrix, positionGeometry,
  screenCoordinate, sin, smoothstep, sqrt, texture, time, transformNormalToView, uniform, uniformArray, uv, vec2, vec3, vec4,
  normalFlat, positionViewDirection,
} from 'three/tsl';
import { catClearance } from '../../cat/occlusion.ts';
import type { GroundTextures } from '../textures.ts';
import { TEXTURE_MEAN } from '../textures.ts';
import { still, windAt } from '../wind.ts';
import { FAR_FORMS, FORMS_OF, SPECIES, SPECIES_NAMES, type SpeciesName } from './shape.ts';

/** Bis zu diesen Entfernungen (m) gelten die beiden Netzstufen einer Pflanze ab 10 m Höhe. */
export const PLANT_RANGE = { near: 27, middle: 80 } as const;
/** Anteil der Entfernung, über den zwei Stufen ineinander übergehen */
export const BLEND = 0.12;
/** Ansichten je Form im Bildbogen der Ferne und Kantenlänge einer Ansicht */
export const VIEWS = 8;
export const VIEW_PIXELS = 192;
const LEAF_PIXELS = 1024;
const CUTOFF = 0.42;

/** Standpunkt für die Stufenwahl; cameraPosition ist im Schattendurchgang der Standpunkt der Sonne. */
export const eye = uniform(new THREE.Vector3());
/** Zählt Bilder: das zeitliche Hochskalieren mittelt ein wechselndes Raster zu weichen Übergängen. */
export const frame = uniform(0);
export const sun = uniform(new THREE.Vector3(0, 1, 0));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const unit = (v: N): N => (normalize as N)(v);
const place = () => attribute('place', 'vec4') as N;
const form = () => attribute('form', 'vec4') as N;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const xyz = vec3 as any as (...parts: N[]) => N;
const turnY = (v: N, angle: N): N => {
  const c = cos(angle).toVar(), s = sin(angle).toVar();
  return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
};
const seedOf = (p: N): N => fract(sin(p.x.mul(12.9898).add(p.z.mul(78.233))).mul(4375.85));

/** Laubtönung der ganzen Pflanze: gelblicher oder bläulicher, heller oder dunkler */
const toneOf = (seed: N): N =>
  vec3(seed.sub(0.5).mul(0.36).add(1), 1, fract(seed.mul(7)).sub(0.5).mul(0.3).add(1)).mul(fract(seed.mul(23)).mul(0.3).add(0.84));

const grid = (moving: boolean): N => {
  const at = screenCoordinate.xy as N;
  return interleavedGradientNoise(moving ? at.add(frame.mul(5.588238)) : at);
};

/** Ein- und Ausblenden der Stufe `level`: 0 nah, 1 mittel, 2 fern. */
function stageMask(level: number, last: boolean, moving = false): N {
  const away = eye.sub(place().xyz).length().div(form().w).toVarying('vPlantAway') as N;
  const grain = grid(moving);
  const over = (end: number) => smoothstep(end * (1 - BLEND), end, away) as N;
  let shown: N = bool(true);
  if (level === 1) shown = grain.lessThan(over(PLANT_RANGE.near));
  if (level === 2) shown = grain.lessThan(over(PLANT_RANGE.middle));
  if (!last) shown = shown.and(grain.greaterThanEqual(over(level === 0 ? PLANT_RANGE.near : PLANT_RANGE.middle)));
  return shown;
}

/**
 * Deckung einer Zweigkarte. In fernen Mipmaps verschwimmt sie zu einem Mittelwert; dort
 * entscheidet ein Raster, sonst würde aus lockerem Laub eine geschlossene Fläche.
 */
const covered = (alpha: N, at: N, pixels: number, moving = false, sharper = 0): N => {
  const w = at.mul(pixels);
  const lod = max(dFdx(w).length(), dFdy(w).length()).max(1).log2();
  const grain = fract(grid(moving).add(0.37)) as N;
  return alpha.greaterThan(mix(CUTOFF, grain.mul(0.82).add(0.06), smoothstep(1.5 + sharper, 4.5 + sharper, lod)));
};

/**
 * Zweigkarten, die man fast von der Kante sieht, wären lange spitze Streifen. Sie lösen sich im Raster auf;
 * andere Karten der Krone füllen die Stelle.
 */
export const notEdgeOn = (): N =>
  grid(true).lessThan(smoothstep(0.08, 0.32, (normalFlat as N).dot(positionViewDirection).abs()));

export interface PlantTextures {
  leafColor: THREE.Texture;
  leafNormal: THREE.Texture;
  barkColor: THREE.Texture;
  barkNormal: THREE.Texture;
}

/** Bilder der Ferne zeigen Laub und Holz zugleich: 1 für Grün, 0 für Rinde. Durch Stämme scheint keine Sonne. */
const leafy = (albedo: N): N => smoothstep(0, 0.2, albedo.g.sub(albedo.r).div(albedo.g.max(0.001)));

function translucent(material: THREE.MeshSSSNodeMaterial, color: N, amount: number): void {
  material.thicknessColorNode = color.mul(vec3(1.3, 1.2, 0.45)).mul(amount);
  material.thicknessDistortionNode = float(0.3);
  material.thicknessAmbientNode = float(0.1);
  material.thicknessAttenuationNode = float(0.6);
  material.thicknessPowerNode = float(2.5);
  material.thicknessScaleNode = float(2.7);
}

/** Wie stark jede Pflanze vom gemeinsamen Netz abweicht: Buckel und Mulden der Krone, Bogen des Stamms */
function growth(name: SpeciesName): { bulge: number; lean: number } {
  const { crown } = SPECIES[name];
  if (crown === 'box' || crown === 'column' || name === 'cushion') return { bulge: 0, lean: 0 };
  if (crown === 'cone') return { bulge: 0.09, lean: 0.008 };
  return { bulge: crown === 'bush' ? 0.16 : 0.2, lean: 0.03 };
}

/** Formt das Netz je Standort um, damit kein Baum dem nächsten gleicht. Der Stammfuß bleibt, wo er steht. */
function grown(local: N, name: SpeciesName): N {
  const { bulge, lean } = growth(name);
  if (bulge === 0) return local;
  const { height, radius } = SPECIES[name];
  const seed = seedOf(place()).mul(Math.PI * 2).toVar();
  const other = fract(seed.mul(5.13)).mul(Math.PI * 2).toVar();
  const up = local.y.div(height).toVar();
  const across = local.xz.div(radius).toVar();
  // Eine Seite trägt weiter aus als die andere, und das wechselt mit der Höhe.
  const uneven = sin(up.mul(5.2).add(seed)).mul(0.55)
    .add(across.x.mul(cos(up.mul(3.1).add(other))).add(across.y.mul(sin(up.mul(3.7).add(seed)))).mul(0.6));
  const bow = up.mul(up).mul(height * lean);
  return xyz(
    local.x.mul(uneven.mul(bulge).add(1)).add(cos(other).mul(bow)),
    local.y.mul(sin(across.x.mul(2).add(other)).mul(up).mul(bulge * 0.35).add(1)),
    local.z.mul(uneven.mul(bulge).add(1)).add(sin(other).mul(bow)),
  );
}

/** Bewegt einen Punkt der Pflanze: der Stamm schwankt, die Zweige zittern. */
function moved(textures: GroundTextures, local: N, flutter: N): N {
  const at = place(), size = form();
  const scaled = local.mul(size.xyz);
  const world = turnY(scaled, at.w).add(at.xyz).toVar();
  const wind = windAt(textures, at.xz) as N;
  const sway = scaled.y.mul(scaled.y).div(scaled.y.add(6)).mul(0.055);
  const own = windAt(textures, world.xz.add(world.y)) as N;
  const shake = sin(time.mul(5).add(flutter.y.mul(40))).mul(0.018).add(own.x.mul(0.1)).mul(flutter.x).mul(size.y);
  return still(world.add(xyz(wind.x.mul(sway).add(shake), shake.mul(0.6), wind.y.mul(sway).add(own.y.mul(0.1).mul(flutter.x)))));
}

export function leafMaterial(ground: GroundTextures, maps: PlantTextures, name: SpeciesName, level: number, last: boolean): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, metalness: 0 });
  const glossy = SPECIES[name].leaf === 'laurel';
  material.roughness = glossy ? 0.42 : 0.62;
  material.specularIntensity = glossy ? 0.7 : 0.4;
  const extra = attribute('extra', 'vec4') as N;
  /** Geschnittene Hecken stehen dicht und fast still; dafür sieht man jedes Blatt einzeln. */
  const clipped = SPECIES[name].crown === 'box';
  const at = uv();
  const layer = int(SPECIES_LAYER(name));
  // Schärfere Mipmaps: Einzelne Blätter sollen auch in der Krone über einem noch zu erkennen sein.
  const sample = (texture(maps.leafColor, at) as N).bias(float(-1)).depth(layer).toVar();
  const detail = (texture(maps.leafNormal, at) as N).depth(layer).rgb.toVar();
  const isCard = extra.w.toVarying('vCard') as N;
  const shade = extra.y.toVarying('vShade') as N;

  material.positionNode = Fn(() => moved(ground, grown(positionGeometry, name), (vec2 as N)(uv().y.mul(extra.w).mul(clipped ? 0.12 : 1), extra.z)))();
  const normal = turnY(unit((attribute('normal', 'vec3') as N).div(form().xyz)), place().w).toVarying('vPlantNormal') as N;
  // Relief des Zweigs grob in Weltrichtung auftragen
  const relief = detail.xy.mul(2).sub(1);
  const right = unit(vec3(normal.z, 0, normal.x.negate()).add(vec3(1e-4, 0, 0)));
  const bumped = unit(unit(normal).add(right.mul(relief.x).mul(clipped ? 1.3 : 0.55)).add(vec3(0, 1, 0).mul(relief.y).mul(clipped ? 1.3 : 0.55)));
  material.normalNode = transformNormalToView(bumped);

  const tint = seedOf(place()).toVarying('vPlantSeed') as N;
  const each = extra.z.toVarying('vCardSeed') as N;
  const [r, g, b] = SPECIES[name].color;
  const hue = toneOf(tint).mul(vec3(each.sub(0.5).mul(0.24).add(1), each.mul(0.2).add(0.9), 1));
  const photo = sample.rgb.div(TEXTURE_MEAN).toVar();
  const leaf = (clipped ? photo.mul(photo.dot(vec3(0.33)).clamp(0.2, 1.8)) : photo).mul(vec3(r, g, b)).mul(hue);
  const inner = mix(vec3(r, g, b).mul(0.3), leaf.mul(0.55), sample.a);
  const color = mix(inner, leaf, isCard).mul(shade).mul(mix(1, detail.z, 0.6)).toVar();
  material.colorNode = color;
  translucent(material, color.mul(isCard), 1);

  const shown = (moving: boolean) => covered(sample.a, at, LEAF_PIXELS, moving, 1).or(isCard.lessThan(0.5)).and(stageMask(level, last, moving));
  material.maskNode = (clipped || level > 0 ? shown(true) : shown(true).and(notEdgeOn())).and(catClearance());
  material.maskShadowNode = shown(false);
  return material;
}

const SPECIES_LAYER = (name: SpeciesName): number => LEAF_LAYERS[name];
const LEAF_LAYERS = {} as Record<SpeciesName, number>;
export const setLeafLayers = (layerOf: (name: SpeciesName) => number): void => {
  for (const name of SPECIES_NAMES) LEAF_LAYERS[name] = layerOf(name);
};

/** Kiefern sind unten graubraun und erst oben orange. Das Rindenbild ist selbst schon rot, darum zählt daraus vor allem die Helligkeit. */
const PINE = { low: [0.1, 0.09, 0.08], high: [0.19, 0.122, 0.078], from: 0.38, to: 0.7 } as const;
function barkOf(maps: PlantTextures, name: SpeciesName): N {
  const { bark, barkColor, height } = SPECIES[name];
  const photo = (texture(maps.barkColor, uv()) as N).depth(int(BARK_INDEX[bark])).rgb.div(TEXTURE_MEAN).toVar();
  if (bark !== 'pine') return photo.mul(vec3(...barkColor));
  const plain = mix(vec3(photo.dot(vec3(0.33))), photo, 0.2);
  if (name !== 'pine') return plain.mul(vec3(...barkColor));
  return plain.mul(mix(vec3(...PINE.low), vec3(...PINE.high), smoothstep(height * PINE.from, height * PINE.to, positionGeometry.y)));
}

export function woodMaterial(ground: GroundTextures, maps: PlantTextures, name: SpeciesName, level: number): THREE.NodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const extra = attribute('extra', 'vec4') as N;
  const layer = int(BARK_INDEX[SPECIES[name].bark]);
  const detail = (texture(maps.barkNormal, uv()) as N).depth(layer).rgb.mul(2).sub(1);
  material.positionNode = Fn(() => moved(ground, grown(positionGeometry, name), vec2(0)))();
  const normal = turnY(unit((attribute('normal', 'vec3') as N).div(form().xyz)), place().w).toVarying('vPlantNormal') as N;
  const right = unit(vec3(normal.z, 0, normal.x.negate()).add(vec3(1e-4, 0, 0)));
  material.normalNode = transformNormalToView(unit(normal.add(right.mul(detail.x)).add(vec3(0, detail.y, 0))));
  // Moos am Fuß und auf der Wetterseite
  const low = smoothstep(1.4, 0, positionGeometry.y).mul(0.3);
  material.colorNode = mix(barkOf(maps, name), vec3(0.05, 0.062, 0.022), low).mul(extra.y.toVarying('vShade') as N);
  material.maskNode = stageMask(level, false, true).and(catClearance());
  material.maskShadowNode = stageMask(level, false);
  return material;
}
const BARK_INDEX = { oak: 0, pine: 1, birch: 2, willow: 3 } as const;

/** Farbe (als Wurzel) oder Normale einer Pflanze für den Bildbogen der Ferne, ohne Licht. */
export function bakeMaterial(maps: PlantTextures, name: SpeciesName, wood: boolean, what: 'color' | 'normal'): THREE.NodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const extra = attribute('extra', 'vec4') as N;
  if (wood) {
    const color = barkOf(maps, name).mul(extra.y);
    material.colorNode = what === 'color' ? sqrt(color) : (attribute('normal', 'vec3') as N).normalize().mul(0.5).add(0.5);
    return material;
  }
  const layer = int(SPECIES_LAYER(name));
  const sample = (texture(maps.leafColor, uv()) as N).depth(layer);
  const [r, g, b] = SPECIES[name].color;
  const leaf = sample.rgb.div(TEXTURE_MEAN).mul(vec3(r, g, b));
  const color = mix(vec3(r, g, b).mul(0.12), leaf, max(extra.w, sample.a.mul(0.55))).mul(extra.y);
  material.colorNode = what === 'color' ? sqrt(color) : (attribute('normal', 'vec3') as N).normalize().mul(0.5).add(0.5);
  material.maskNode = sample.a.greaterThan(CUTOFF).or(extra.w.lessThan(0.5));
  return material;
}

/** Stelle im Bildbogen. Gerenderte Texturen beginnen oben, die Formen stehen von unten nach oben. Der Bildrand bleibt frei, damit Nachbarn nicht hineinlaufen. */
const atlasAt = (view: N, kind: N, corner: N): N =>
  (vec2 as N)(view.add(corner.x.mul(0.98).add(0.5)).div(VIEWS), float(1).sub(kind.add(corner.y.mul(0.98).add(0.01)).div(FAR_FORMS)));

/** Aufgestellte Bilder für alles jenseits der Netze, der Kamera oder im Schatten der Sonne zugewandt. */
export function farMaterial(ground: GroundTextures, color: THREE.Texture, normals: THREE.Texture, frames: THREE.Vector2[]): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ metalness: 0, roughness: 0.75, side: THREE.DoubleSide });
  material.specularIntensity = 0.25;
  const frame = uniformArray(frames, 'vec2') as N;
  const at = vec2(0).toVarying('vFarUv') as N;
  const facing = float(0).toVarying('vFarYaw') as N;
  const rows = FAR_FORMS;
  const stand = (towards: () => N) => Fn(() => {
    const root = place(), size = form();
    const kind = attribute('kind', 'float') as N;
    const direction = unit(towards().xz).toVar();
    const angle = atan(direction.x, direction.y).sub(root.w).div(Math.PI * 2);
    const view = mod(floor(fract(angle).mul(VIEWS).add(0.5)), VIEWS);
    const box = frame.element(int(kind.add(0.5))).mul(vec2(size.x.add(size.z).mul(0.5), size.y)).toVar();
    const corner = positionGeometry.xy;
    at.assign(atlasAt(view, kind, corner));
    facing.assign(root.w);
    const sway = (windAt(ground, root.xz) as N).mul(corner.y.mul(corner.y).mul(box.y).mul(0.03));
    return still(root.xyz
      .add(vec3(direction.y, 0, direction.x.negate()).mul(corner.x.mul(box.x)))
      .add(xyz(sway.x, corner.y.mul(box.y).sub(0.05), sway.y)));
  })();
  material.positionNode = stand(() => eye.sub(place().xyz));
  material.castShadowPositionNode = stand(() => sun);
  const paint = (texture(color, at) as N).toVar();
  const seed = seedOf(place()).toVarying('vPlantSeed') as N;
  const tone = toneOf(seed);
  const albedo = paint.rgb.div(max(paint.a, 0.05)).pow(2).mul(tone).toVar();
  material.colorNode = albedo;
  const n = (texture(normals, at) as N).rgb.div(max(paint.a, 0.05)).mul(2).sub(1);
  material.normalNode = transformNormalToView(unit(turnY(n, facing)));
  translucent(material, albedo.mul(leafy(albedo)), 0.8);
  const shown = (moving: boolean) => covered(paint.a, at.mul(vec2(1, rows / VIEWS)), VIEW_PIXELS * VIEWS, moving).and(stageMask(2, true, moving));
  material.maskNode = shown(true);
  material.maskShadowNode = shown(false);
  return material;
}

/** Arten, aus denen der Wald der Fernsicht gemischt wird: erst Laub, dann Nadeln. */
const FOREST: readonly (readonly SpeciesName[])[] = [['linden', 'maple', 'ash', 'linden', 'birch', 'maple'], ['spruce', 'spruce', 'spruce', 'pine', 'spruce', 'spruce']];

/** Dieselben Bilder für die Bäume der Fernsicht, siehe `FarView.dressTrees`. */
export function forestMaterial(color: THREE.Texture, normals: THREE.Texture, hide: (position: N) => N): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ metalness: 0, roughness: 0.8, side: THREE.DoubleSide });
  material.specularIntensity = 0.2;
  const kinds = uniformArray(FOREST.flat().map((name, i) => FORMS_OF[name][i % FORMS_OF[name].length]!), 'float') as N;
  const rows = FAR_FORMS;
  const spot = attribute('spot', 'vec3') as N, size = attribute('size', 'vec3') as N;
  const at = vec2(0).toVarying('vForestUv') as N;
  const facing = float(0).toVarying('vForestYaw') as N;
  const seed = float(0).toVarying('vForestSeed') as N;
  material.positionNode = Fn(() => {
    const world = (modelWorldMatrix as N).mul(vec4(spot, 1)).xyz.toVar();
    seed.assign(seedOf(world));
    const yaw = seed.mul(Math.PI * 2).toVar();
    const direction = unit(eye.sub(world).xz).toVar();
    const angle = atan(direction.x, direction.y).sub(yaw).div(Math.PI * 2);
    const view = mod(floor(fract(angle).mul(VIEWS).add(0.5)), VIEWS);
    const each = FOREST[0]!.length;
    const kind = kinds.element(int(floor(fract(seed.mul(31)).mul(each)).add(size.z.greaterThan(0.5).select(each, 0)).add(0.5)));
    const corner = positionGeometry.xy as N;
    at.assign(atlasAt(view, kind, corner));
    facing.assign(yaw);
    return hide(spot.add(vec3(direction.y, 0, direction.x.negate()).mul(corner.x.mul(size.y).mul(2.2))).add(vec3(0, corner.y.mul(size.x), 0)));
  })();
  const paint = (texture(color, at) as N).toVar();
  const tone = toneOf(seed);
  const albedo = paint.rgb.div(max(paint.a, 0.05)).pow(2).mul(tone).toVar();
  material.colorNode = albedo;
  const n = (texture(normals, at) as N).rgb.div(max(paint.a, 0.05)).mul(2).sub(1);
  material.normalNode = transformNormalToView(unit(turnY(n, facing)));
  translucent(material, albedo.mul(leafy(albedo)), 0.8);
  material.maskNode = covered(paint.a, at.mul(vec2(1, rows / VIEWS)), VIEW_PIXELS * VIEWS, true);
  return material;
}
