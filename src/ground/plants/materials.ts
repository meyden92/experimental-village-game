import * as THREE from 'three/webgpu';
import {
  atan, attribute, bool, cos, dFdx, dFdy, float, floor, Fn, fract, interleavedGradientNoise, int, max, mix, mod, normalize, modelWorldMatrix, positionGeometry,
  screenCoordinate, sin, smoothstep, sqrt, texture, transformNormalToView, uniform, uv, vec2, vec3, vec4,
  normalFlat, positionViewDirection, positionWorld,
} from 'three/tsl';
import { constantPerObject } from '../../core/calm-draws.ts';
import { shared, quietList } from '../../core/shared.ts';
import { catClearance } from '../../cat/occlusion.ts';
import type { GroundTextures } from '../textures.ts';
import { TEXTURE_MEAN } from '../textures.ts';
import { still, swaying, windAt } from '../wind.ts';
import { GUSTS } from '../../weather/air.ts';
import { FAR_FORMS, FORMS_OF, LEAVES, SPECIES, type SpeciesName } from './shape.ts';
import { quality } from '../../core/quality.ts';

/** Bis zu diesen Entfernungen (m) gelten die beiden Netzstufen einer Pflanze ab 10 m Höhe. */
export const PLANT_RANGE = { near: 27 * quality.detail, middle: 80 * quality.detail } as const;
/** Anteil der Entfernung, über den zwei Stufen ineinander übergehen */
export const BLEND = 0.12;
/** Ansichten je Form im Bildbogen der Ferne und Kantenlänge einer Ansicht */
export const VIEWS = 8;
export const VIEW_PIXELS = { mac: 320, hoch: 400, max: 512 }[quality.name];
/** So viele Formen liegen im Bogen nebeneinander. Seine Höhe und Breite müssen unter 8192 bleiben. */
export const ABREAST = quality.name === 'mac' ? 1 : 2;
export const ATLAS_ROWS = Math.ceil(FAR_FORMS / ABREAST);
const LEAF_PIXELS = 1024;
const CUTOFF = 0.42;
/** So viel dichter steht das Laub ferner Bäume, als sein Zweigbild im Mittel deckt. Sonst sähe man auf 50 m durch jede Krone hindurch. */
const DENSE = 1.7;

/** Standpunkt für die Stufenwahl; cameraPosition ist im Schattendurchgang der Standpunkt der Sonne. */
export const eye = shared(new THREE.Vector3());
/** Zählt Bilder: das zeitliche Hochskalieren mittelt ein wechselndes Raster zu weichen Übergängen. */
export const frame = shared(0);
export const sun = shared(new THREE.Vector3(0, 1, 0));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Kantenlängen des Bogens in Bildpunkten */
const atlasPixels = vec2(VIEWS * ABREAST * VIEW_PIXELS, ATLAS_ROWS * VIEW_PIXELS);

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
 * entscheidet ein Raster, sonst würde aus lockerem Laub eine geschlossene Fläche. `dense` macht das Laub dort dichter.
 */
const covered = (alpha: N, at: N, pixels: number, moving = false, sharper = 0, dense = 1): N => {
  const w = at.mul(pixels);
  const lod = max(dFdx(w).length(), dFdy(w).length()).max(1).log2();
  const grain = fract(grid(moving).add(0.37)) as N;
  return alpha.greaterThan(mix(CUTOFF, grain.mul(0.82).div(dense).add(0.06), smoothstep(1.5 + sharper, 4.5 + sharper, lod)));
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

/**
 * Was eine Art von anderen gleicher Bauart unterscheidet. Es steht am Netz unter `userData.traits` statt fest im Shader: So teilen
 * sich alle Arten einer Bauart ein Material, und beim Start entstehen viel weniger Shader.
 */
export interface Traits {
  /** Farbe und Ebene im Zweigbild */
  leaf: THREE.Vector4;
  /** Farbe und Ebene im Rindenbild */
  bark: THREE.Vector4;
  /** Höhe, Halbmesser, Buckel, Bogen */
  build: THREE.Vector4;
}
export function traitsOf(name: SpeciesName): Traits {
  const { leaf, color, bark, barkColor, height, radius } = SPECIES[name];
  const { bulge, lean } = growth(name);
  return {
    leaf: new THREE.Vector4(...color, LEAVES.indexOf(leaf)),
    bark: new THREE.Vector4(...barkColor, BARK_INDEX[bark]),
    build: new THREE.Vector4(height, radius, bulge, lean),
  };
}
const trait = (key: keyof Traits): N => constantPerObject(uniform(new THREE.Vector4()).onObjectUpdate(({ object }) => (object!.userData['traits'] as Traits)[key]));
const layerOf = (packed: N): N => int(packed.w.add(0.5));

/** Wie stark jede Pflanze vom gemeinsamen Netz abweicht: Buckel und Mulden der Krone, Bogen des Stamms */
function growth(name: SpeciesName): { bulge: number; lean: number } {
  const { crown } = SPECIES[name];
  if (crown === 'box' || crown === 'column' || name === 'cushion') return { bulge: 0, lean: 0 };
  if (crown === 'cone') return { bulge: 0.09, lean: 0.008 };
  return { bulge: crown === 'bush' ? 0.16 : 0.2, lean: 0.03 };
}

const varies = (name: SpeciesName): boolean => growth(name).bulge > 0;

/** Formt das Netz je Standort um, damit kein Baum dem nächsten gleicht. Der Stammfuß bleibt, wo er steht. */
function grown(local: N, name: SpeciesName): N {
  if (!varies(name)) return local;
  const { x: height, y: radius, z: bulge, w: lean } = trait('build');
  const seed = seedOf(place()).mul(Math.PI * 2).toVar();
  const other = fract(seed.mul(5.13)).mul(Math.PI * 2).toVar();
  const up = local.y.div(height).toVar();
  const across = local.xz.div(radius).toVar();
  // Eine Seite trägt weiter aus als die andere, und das wechselt mit der Höhe.
  const uneven = sin(up.mul(5.2).add(seed)).mul(0.55)
    .add(across.x.mul(cos(up.mul(3.1).add(other))).add(across.y.mul(sin(up.mul(3.7).add(seed)))).mul(0.6));
  const bow = up.mul(up).mul(height.mul(lean));
  return xyz(
    local.x.mul(uneven.mul(bulge).add(1)).add(cos(other).mul(bow)),
    local.y.mul(sin(across.x.mul(2).add(other)).mul(up).mul(bulge.mul(0.35)).add(1)),
    local.z.mul(uneven.mul(bulge).add(1)).add(sin(other).mul(bow)),
  );
}

/** Bewegt einen Punkt der Pflanze: der Stamm schwankt, die Zweige wiegen sich mit. */
function moved(textures: GroundTextures, local: N, flutter: N): N {
  const at = place(), size = form();
  const scaled = local.mul(size.xyz);
  const world = turnY(scaled, at.w).add(at.xyz).toVar();
  const sway = scaled.y.mul(scaled.y).div(scaled.y.add(6)).mul(0.055);
  return swaying(world, (way) => {
    const wind = windAt(textures, at.xz, way) as N;
    const own = windAt(textures, world.xz.add(world.y), way) as N;
    const shake = sin(way.div(GUSTS).mul(3).add(flutter.y.mul(40))).mul(0.007).add(own.x.mul(0.1)).mul(flutter.x).mul(size.y);
    return xyz(wind.x.mul(sway).add(shake), shake.mul(0.6), wind.y.mul(sway).add(own.y.mul(0.1).mul(flutter.x)));
  });
}

/** Geschnittene Hecken stehen dicht und fast still; dafür sieht man jedes Blatt einzeln. */
const isClipped = (name: SpeciesName): boolean => SPECIES[name].crown === 'box';
/** Nahe Hecken aus einzelnen Blättern, siehe SINGLE in shape.ts */
const isSingle = (name: SpeciesName, level: number): boolean => isClipped(name) && level === 0 && SPECIES[name].leaf !== 'thuja';

/** Arten mit gleicher Bauart bekommen von `leafMaterial` denselben Shader. */
export const leafBuild = (name: SpeciesName, level: number): string => `Laub ${level} ${isClipped(name)} ${isSingle(name, level)} ${varies(name)}`;

/** Glänzendes Laub: gleicher Shader, andere Werte */
export const isGlossy = (name: SpeciesName): boolean => SPECIES[name].leaf === 'laurel';
export const glossy = (plain: THREE.NodeMaterial): THREE.NodeMaterial => Object.assign(plain.clone(), { roughness: 0.42, specularIntensity: 0.7 });

export function leafMaterial(ground: GroundTextures, maps: PlantTextures, name: SpeciesName, level: number, last: boolean): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, metalness: 0 });
  const clipped = isClipped(name), single = isSingle(name, level);
  material.roughness = clipped ? 0.74 : 0.62;
  material.specularIntensity = clipped ? 0.28 : 0.4;
  const own = trait('leaf');
  const extra = attribute('extra', 'vec4') as N;
  const at = uv();
  const layer = layerOf(own);
  // Schärfere Mipmaps: Einzelne Blätter sollen auch in der Krone über einem noch zu erkennen sein.
  const sample = (texture(maps.leafColor, at) as N).bias(float(-1)).depth(layer).toVar();
  const detail = (texture(maps.leafNormal, at) as N).depth(layer).rgb.toVar();
  const isCard = extra.w.toVarying('vCard') as N;
  const shade = extra.y.toVarying('vShade') as N;

  material.positionNode = Fn(() => moved(ground, grown(positionGeometry, name), (vec2 as N)(uv().y.mul(extra.w).mul(clipped ? 0.12 : 1), extra.z)))();
  const normal = turnY(unit((attribute('normal', 'vec3') as N).div(form().xyz)), place().w).toVarying('vPlantNormal') as N;
  // Relief des Zweigs grob in Weltrichtung auftragen. Einzelne Blätter sind selbst geneigt, da glitzert zu viel davon.
  const rough = single ? 0.5 : clipped ? 1.3 : 0.55;
  const relief = detail.xy.mul(2).sub(1);
  const right = unit(vec3(normal.z, 0, normal.x.negate()).add(vec3(1e-4, 0, 0)));
  const bumped = unit(unit(normal).add(right.mul(relief.x).mul(rough)).add(vec3(0, 1, 0).mul(relief.y).mul(rough)));
  material.normalNode = transformNormalToView(bumped);

  const tint = seedOf(place()).toVarying('vPlantSeed') as N;
  const each = extra.z.toVarying('vCardSeed') as N;
  const hue = toneOf(tint).mul(vec3(each.sub(0.5).mul(0.24).add(1), each.mul(0.2).add(0.9), 1));
  const photo = sample.rgb.div(TEXTURE_MEAN).toVar();
  const leaf = (clipped ? photo.mul(mix(1, photo.dot(vec3(0.33)).clamp(0.2, 1.8), single ? 0.4 : 1)) : photo).mul(own.rgb).mul(hue);
  // Der Kern einer Hecke liegt an den Ecken am Fuß offen, schwarz sähe er dort aus wie ein Loch.
  const inner = mix(own.rgb.mul(clipped ? 0.5 : 0.3), leaf.mul(clipped ? 0.8 : 0.55), sample.a);
  const color = mix(inner, leaf, isCard).mul(shade).mul(mix(1, detail.z, 0.6)).toVar();
  material.colorNode = color;
  translucent(material, color.mul(isCard), 1);

  const shown = (moving: boolean) => covered(sample.a, at, LEAF_PIXELS, moving, 1, clipped ? 1 : DENSE).or(isCard.lessThan(0.5)).and(stageMask(level, last, moving));
  material.maskNode = (clipped || level > 0 ? shown(true) : shown(true).and(notEdgeOn())).and(catClearance());
  material.maskShadowNode = shown(false);
  return material;
}

/** Kiefern sind unten graubraun und erst oben orange. Das Rindenbild ist selbst schon rot, darum zählt daraus vor allem die Helligkeit. */
const PINE = { low: [0.1, 0.09, 0.08], high: [0.19, 0.122, 0.078], from: 0.38, to: 0.7 } as const;
function barkOf(maps: PlantTextures, name: SpeciesName, own: N): N {
  const { bark, height } = SPECIES[name];
  const photo = (texture(maps.barkColor, uv()) as N).depth(layerOf(own)).rgb.div(TEXTURE_MEAN).toVar();
  if (bark !== 'pine') return photo.mul(own.rgb);
  const plain = mix(vec3(photo.dot(vec3(0.33))), photo, 0.2);
  if (name !== 'pine') return plain.mul(own.rgb);
  return plain.mul(mix(vec3(...PINE.low), vec3(...PINE.high), smoothstep(height * PINE.from, height * PINE.to, positionGeometry.y)));
}

const barkBuild = (name: SpeciesName): string => (name === 'pine' ? name : String(SPECIES[name].bark === 'pine'));
/** Arten mit gleicher Bauart bekommen von `woodMaterial` denselben Shader. */
export const woodBuild = (name: SpeciesName, level: number): string => `Holz ${level} ${barkBuild(name)} ${varies(name)}`;

export function woodMaterial(ground: GroundTextures, maps: PlantTextures, name: SpeciesName, level: number): THREE.NodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const extra = attribute('extra', 'vec4') as N;
  const own = trait('bark');
  const detail = (texture(maps.barkNormal, uv()) as N).depth(layerOf(own)).rgb.mul(2).sub(1);
  material.positionNode = Fn(() => moved(ground, grown(positionGeometry, name), vec2(0)))();
  const normal = turnY(unit((attribute('normal', 'vec3') as N).div(form().xyz)), place().w).toVarying('vPlantNormal') as N;
  const right = unit(vec3(normal.z, 0, normal.x.negate()).add(vec3(1e-4, 0, 0)));
  material.normalNode = transformNormalToView(unit(normal.add(right.mul(detail.x)).add(vec3(0, detail.y, 0))));
  // Moos am Fuß und auf der Wetterseite
  const low = smoothstep(1.4, 0, positionGeometry.y).mul(0.3);
  material.colorNode = mix(barkOf(maps, name, own), vec3(0.05, 0.062, 0.022), low).mul(extra.y.toVarying('vShade') as N);
  material.maskNode = stageMask(level, false, true).and(catClearance());
  material.maskShadowNode = stageMask(level, false);
  return material;
}
const BARK_INDEX = { oak: 0, pine: 1, birch: 2, willow: 3 } as const;

/** Normale und Tiefe für den Bildbogen: vorn 1, in der Mitte 0,5. Breite und Tiefe eines Bildes sind gleich lang. */
const bakedShape = (normal: N = (attribute('normal', 'vec3') as N).normalize()): N => (vec4 as N)(normal.mul(0.5).add(0.5), (positionWorld as N).z.add(0.5).clamp(0.02, 1));

/** Arten mit gleicher Bauart bekommen von `bakeMaterial` denselben Shader. */
export const bakeBuild = (name: SpeciesName, wood: boolean): string => (wood ? `Holz ${barkBuild(name)}` : 'Laub');

/** Farbe (als Wurzel) oder Normale und Tiefe einer Pflanze für den Bildbogen der Ferne, ohne Licht. */
export function bakeMaterial(maps: PlantTextures, name: SpeciesName, wood: boolean, what: 'color' | 'normal'): THREE.NodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  // Nur so bleibt die Tiefe im vierten Kanal stehen.
  if (what === 'normal') Object.assign(material, { transparent: true, blending: THREE.NoBlending });
  const extra = attribute('extra', 'vec4') as N;
  if (wood) {
    const color = barkOf(maps, name, trait('bark')).mul(extra.y);
    material.colorNode = what === 'color' ? sqrt(color) : bakedShape();
    return material;
  }
  const own = trait('leaf');
  const layer = layerOf(own);
  // Im kleinen Bild verschwömme ein Zweig zu einem einzigen großen Blatt. Feinere Mipmaps lassen die Lücken zwischen den Blättern stehen.
  const sample = (texture(maps.leafColor, uv()) as N).bias(float(-3)).depth(layer);
  // Die Lücken entscheidet das volle Zweigbild: Schon wenige Mipmaps füllten sie, und die Krone stünde als Klumpen da.
  const alpha = (texture(maps.leafColor, uv()) as N).level(int(0)).depth(layer).a;
  const detail = (texture(maps.leafNormal, uv()) as N).bias(float(-3)).depth(layer).rgb;
  const leaf = sample.rgb.div(TEXTURE_MEAN).mul(own.rgb);
  const color = mix(own.rgb.mul(0.12), leaf, max(extra.w, sample.a.mul(0.55))).mul(extra.y).mul(mix(1, detail.z, 0.8));
  // Ohne eigene Neigung je Blatt läse sich ein Zweig aus der Ferne wie ein einziges großes Blatt.
  const normal = (attribute('normal', 'vec3') as N).normalize();
  const right = unit(vec3(normal.z, 0, normal.x.negate()).add(vec3(1e-4, 0, 0)));
  const relief = detail.xy.mul(2).sub(1).mul(extra.w);
  material.colorNode = what === 'color' ? sqrt(color) : bakedShape(unit(normal.add(right.mul(relief.x).mul(1.6)).add(vec3(0, 1, 0).mul(relief.y).mul(1.6))));
  // Tief hängende Zweige ragten sonst ins Bild darunter und schwebten dort über den Wipfeln.
  material.maskNode = alpha.greaterThan(CUTOFF).or(extra.w.lessThan(0.5)).and(positionGeometry.y.greaterThan(0));
  return material;
}

/** Stelle im Bildbogen. Gerenderte Texturen beginnen oben, die Formen stehen von unten nach oben. Der Bildrand bleibt frei, damit Nachbarn nicht hineinlaufen. */
const atlasAt = (view: N, kind: N, corner: N): N =>
  (vec2 as N)(
    view.add(mod(kind, ABREAST).mul(VIEWS)).add(corner.x.mul(0.98).add(0.5)).div(VIEWS * ABREAST),
    float(1).sub(floor(kind.div(ABREAST)).add(corner.y.mul(0.98).add(0.01)).div(ATLAS_ROWS)),
  );

/**
 * Verkleinert mittelt der Bogen Lücken und Laub zu einer Deckung über der Schwelle, die Krone wird ein Klumpen. Deshalb
 * liest das Bild feinere Mipmaps, und das Raster entscheidet schon ab voller Größe nach der Deckung (Stufen früher als bei Zweigen).
 */
const FINER = -1;
const AIRY = -2;

/** Abschnitte (m) auf dem Weg vom Laub zur Sonne, bei einem Baum von 12 m Höhe, und wie dicht die Krone ist */
const REACH = [0.35, 0.55, 0.9, 1.4, 2] as const;
const DENSITY = 0.85;

/** Zwischen den Astpartien ist es dunkler: So viel weiter hinten (m) als seine Umgebung liegt das Laub in den tiefsten Lücken. */
const GAP = 0.7;
/** Helligkeit nach der Tiefe gegenüber der Umgebung, die aus gröberen Mipmaps kommt */
function gaps(normals: THREE.Texture, color: THREE.Texture, at: N, here: N, box: N): N {
  const around = [2.5, 4].map((coarser) => (texture(normals, at) as N).bias(float(coarser)).a.div((texture(color, at) as N).bias(float(coarser)).a.max(0.05)));
  const behind = around[0]!.add(around[1]!).mul(0.5).sub(here).mul(box.x).div(box.y.div(12).clamp(0.3, 1.6));
  return mix(1.18, 0.42, smoothstep(-GAP, GAP, behind));
}

/** Ein aufgestelltes Bild: Fuß, Richtung zum Betrachter, Breite und Höhe, Ansicht und Zeile im Bogen */
interface Standee {
  root: N;
  towards: N;
  box: N;
  view: N;
  kind: N;
  corner: N;
}

/**
 * Gibt einem flachen Bild den Schatten einer räumlichen Krone. Die Schattenkarten kennen nur ein Bild,
 * das der Sonne zugewandt mitten im Baum steht, und teilten jeden Baum in eine helle und eine dunkle Hälfte.
 * Deshalb zählt dort nur, was vor dem Baum steht. Den Schatten der Zweige aufeinander liest das Material aus der Tiefe im Bogen.
 */
function crownShadow(material: THREE.NodeMaterial, normals: THREE.Texture, color: THREE.Texture, here: N, { root, towards, box, view, kind, corner }: Standee): void {
  const flat = unit(sun.xz);
  const ahead = positionWorld.sub(root).xz.dot(flat);
  material.receivedShadowPositionNode = positionWorld.add((sun as N).mul(box.x.mul(0.5).sub(ahead).max(0).div(sun.xz.length().max(0.2))));
  const front = (stored: N): N => stored.sub(0.5).mul(box.x);
  const open = Fn(() => {
    const direction = (vec3 as N)(sun.x.mul(towards.y).sub(sun.z.mul(towards.x)), sun.y, sun.x.mul(towards.x).add(sun.z.mul(towards.y))).toVar();
    const depth = front(here).toVar();
    const size = box.y.div(12).clamp(0.3, 1.6).toVar();
    const jitter = (grid(true) as N).mul(0.7).add(0.6).toVar();
    const passed = float(0).toVar();
    let reach = 0;
    for (const part of REACH) {
      reach += part;
      const step = jitter.mul(size).mul(reach).toVar();
      const at = corner.add(direction.xy.mul(step).div(box)).toVar();
      const spot = atlasAt(view, kind, at);
      const cover = (texture(color, spot) as N).a.toVar();
      const surface = front((texture(normals, spot) as N).a.div(cover.max(0.05))).toVar();
      const z = depth.add(direction.z.mul(step));
      const inside = at.x.abs().lessThan(0.5).and(at.y.greaterThan(0)).and(at.y.lessThan(1));
      // Hinten ist die Krone ungefähr so tief wie vorn.
      const within = smoothstep(0, 0.35, surface.sub(z).div(size)).mul(smoothstep(0, 0.6, z.add(surface.max(0)).div(size).add(1)));
      passed.addAssign(within.mul(cover).mul(inside.select(1, 0)).mul(part));
    }
    return passed.mul(-DENSITY).exp();
  })();
  Object.assign(material, { selfShadowNode: open });
}

/** Aufgestellte Bilder für alles jenseits der Netze, der Kamera oder im Schatten der Sonne zugewandt. */
export function farMaterial(ground: GroundTextures, color: THREE.Texture, normals: THREE.Texture, frames: THREE.Vector2[]): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ metalness: 0, roughness: 0.75, side: THREE.DoubleSide });
  material.specularIntensity = 0.25;
  const frame = quietList(frames, 'vec2') as N;
  const at = vec2(0).toVarying('vFarUv') as N;
  const facing = float(0).toVarying('vFarYaw') as N;
  const card = vec4(0).toVarying('vFarCard') as N, spotAt = vec4(0).toVarying('vFarSpot') as N;
  const stand = (towards: () => N) => Fn(() => {
    const root = place(), size = form();
    const kind = attribute('kind', 'float') as N;
    const direction = unit(towards().xz).toVar();
    const angle = atan(direction.x, direction.y).sub(root.w).div(Math.PI * 2);
    const view = mod(floor(fract(angle).mul(VIEWS).add(0.5)), VIEWS);
    const box = frame.element(int(kind.add(0.5))).mul(vec2(size.x.add(size.z).mul(0.5), size.y)).toVar();
    const corner = positionGeometry.xy;
    at.assign(atlasAt(view, kind, corner));
    card.assign((vec4 as N)(direction, box));
    spotAt.assign((vec4 as N)(corner, view, kind));
    facing.assign(root.w);
    const sway = (windAt(ground, root.xz) as N).mul(corner.y.mul(corner.y).mul(box.y).mul(0.03));
    return still(root.xyz
      .add(vec3(direction.y, 0, direction.x.negate()).mul(corner.x.mul(box.x)))
      .add(xyz(sway.x, corner.y.mul(box.y).sub(0.05), sway.y)));
  })();
  material.positionNode = stand(() => eye.sub(place().xyz));
  material.castShadowPositionNode = stand(() => sun);
  const paint = (texture(color, at) as N).bias(float(FINER)).toVar();
  const seed = seedOf(place()).toVarying('vPlantSeed') as N;
  const tone = toneOf(seed);
  const shape = (texture(normals, at) as N).bias(float(FINER)).div(max(paint.a, 0.05)).toVar();
  const albedo = paint.rgb.div(max(paint.a, 0.05)).pow(2).mul(tone).mul(gaps(normals, color, at, shape.a, card.zw)).toVar();
  material.colorNode = albedo;
  const n = shape.rgb.mul(2).sub(1);
  material.normalNode = transformNormalToView(unit(turnY(n, facing)));
  translucent(material, albedo.mul(leafy(albedo)), 0.8);
  const shown = (moving: boolean) => covered(paint.a, at.mul(atlasPixels), 1, moving, AIRY).and(stageMask(2, true, moving));
  material.maskNode = shown(true);
  material.maskShadowNode = shown(false);
  const root = place().xyz.toVarying('vFarRoot') as N;
  crownShadow(material, normals, color, shape.a, { root, towards: card.xy, box: card.zw, corner: spotAt.xy, view: spotAt.z.add(0.5).floor(), kind: spotAt.w.add(0.5).floor() });
  return material;
}

/** Arten, aus denen der Wald der Fernsicht gemischt wird: erst Laub, dann Nadeln. */
const FOREST: readonly (readonly SpeciesName[])[] = [['linden', 'maple', 'ash', 'linden', 'birch', 'maple'], ['spruce', 'spruce', 'spruce', 'pine', 'spruce', 'spruce']];

/** Dieselben Bilder für die Bäume der Fernsicht, siehe `FarView.dressTrees`. */
export function forestMaterial(color: THREE.Texture, normals: THREE.Texture, hide: (position: N) => N): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ metalness: 0, roughness: 0.8, side: THREE.DoubleSide });
  material.specularIntensity = 0.2;
  const kinds = quietList(FOREST.flat().map((name, i) => FORMS_OF[name][i % FORMS_OF[name].length]!), 'float') as N;
  const spot = attribute('spot', 'vec3') as N, size = attribute('size', 'vec3') as N;
  const at = vec2(0).toVarying('vForestUv') as N;
  const facing = float(0).toVarying('vForestYaw') as N;
  const seed = float(0).toVarying('vForestSeed') as N;
  const card = vec4(0).toVarying('vForestCard') as N, spotAt = vec4(0).toVarying('vForestSpot') as N, root = vec3(0).toVarying('vForestRoot') as N;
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
    card.assign((vec4 as N)(direction, size.y.mul(2.2), size.x));
    spotAt.assign((vec4 as N)(corner, view, kind));
    root.assign(world);
    return hide(spot.add(vec3(direction.y, 0, direction.x.negate()).mul(corner.x.mul(size.y).mul(2.2))).add(vec3(0, corner.y.mul(size.x), 0)));
  })();
  const paint = (texture(color, at) as N).bias(float(FINER)).toVar();
  const tone = toneOf(seed);
  const shape = (texture(normals, at) as N).bias(float(FINER)).div(max(paint.a, 0.05)).toVar();
  const albedo = paint.rgb.div(max(paint.a, 0.05)).pow(2).mul(tone).mul(gaps(normals, color, at, shape.a, card.zw)).toVar();
  material.colorNode = albedo;
  const n = shape.rgb.mul(2).sub(1);
  material.normalNode = transformNormalToView(unit(turnY(n, facing)));
  translucent(material, albedo.mul(leafy(albedo)), 0.8);
  material.maskNode = covered(paint.a, at.mul(atlasPixels), 1, true, AIRY);
  crownShadow(material, normals, color, shape.a, { root, towards: card.xy, box: card.zw, corner: spotAt.xy, view: spotAt.z.add(0.5).floor(), kind: spotAt.w.add(0.5).floor() });
  return material;
}
