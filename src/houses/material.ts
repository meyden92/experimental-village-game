import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute, cameraPosition, float, Fn, hash, int, mix, normalMap, normalWorldGeometry, positionWorld, select, sin, smoothstep,
  texture, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { KIND, LAYER_COUNT, LAYERS, TILES_PER_LAYER } from './layers.ts';

/** Ein Material für alle Häuser. Ebene, Farbe und Art stehen in den Ecken. */

const SIZE = 1024;
/** mittlere lineare Helligkeit jeder Texturebene, siehe tools/houses/textures.py */
export const LAYER_MEAN = 0.35;
const ANISOTROPY = 8;
/** Leuchtdichte weißer Flächen im Schatten; hält Vorhänge und Zimmer im Verhältnis zur Umgebung. */
export const INTERIOR_LIGHT = 0.42;
const GLASS_REFLECTANCE = 0.12;
const RENDER_RELIEF = 1.7;
/** Richtung zur Sonne, waagrecht (x, z), siehe src/sky/sun.ts; entscheidet, wo Algen wachsen. */
const SUN = [-1, -0.07] as const;
/** Kantenlängen der Putz- und Ziegelebenen in Metern */
const RENDER_LAYER = LAYERS.renderCoarse[1];
const ROOF_LAYER = LAYERS.pantile;
/** Stärke der Alterung */
const CLOUDS = 0.24;
const SPLASH = 0.62;
const DRIPS = 0.75;
const STAIN = 0.8;
const MOSS = 0.95;
const DENTS = 0.12;
/** Wohin Schmutz und Bewuchs die Farbe ziehen, linear */
const GRIME = vec3(0.42, 0.36, 0.28);
const ALGAE = vec3(0.6, 0.68, 0.4);
const MOSS_COLOR = vec3(0.075, 0.085, 0.03);
const LICHEN = vec3(0.4, 0.4, 0.31);
const RUST = vec3(0.2, 0.075, 0.025);

/** mittlere Alterung des Putzes und Helligkeit der Zimmer aus der Ferne */
const FAR_RENDER = vec3(0.91, 0.9, 0.88);
const FAR_ROOM = vec3(0.12, 0.115, 0.1);

export interface HouseMaterial {
  material: THREE.MeshStandardNodeMaterial;
  /** ohne Relief, Alterung und Zimmer, für Häuser ab der Fernstufe */
  far: THREE.MeshStandardNodeMaterial;
  /** Helligkeit der Zimmer, vom Licht abhängig */
  interior: { value: number };
  dispose(): void;
}

/** Beide Hausmaterialien teilen sich die Texturen; dispose() gibt nur den Grafikspeicher frei. */
const loaded = new Map<string, Promise<THREE.DataArrayTexture>>();

function layers(url: string, colorSpace: THREE.ColorSpace, count: number = LAYER_COUNT): Promise<THREE.DataArrayTexture> {
  let map = loaded.get(url);
  if (!map) loaded.set(url, (map = loadLayers(url, colorSpace, count)));
  return map;
}

export const loadAlbedo = (base: string) => layers(`${base}albedo.webp`, THREE.SRGBColorSpace);
export const loadSurface = (base: string) => layers(`${base}surface.jpg`, THREE.NoColorSpace);

async function loadLayers(url: string, colorSpace: THREE.ColorSpace, count: number): Promise<THREE.DataArrayTexture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const data = new Uint8Array(SIZE * SIZE * 4 * count);
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < count; i++) {
    context.drawImage(bitmap, 0, -i * SIZE);
    data.set(context.getImageData(0, 0, SIZE, SIZE).data, i * SIZE * SIZE * 4);
  }
  bitmap.close();
  const map = new THREE.DataArrayTexture(data, SIZE, SIZE, count);
  map.colorSpace = colorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = ANISOTROPY;
  map.needsUpdate = true;
  return map;
}

/**
 * Zimmer hinter dem Glas: Der Blickstrahl läuft in einen gedachten Raum mit Vorhang.
 * at: Meter ab Fenstermitte, y nach oben. paint: Zufallswert, Vorhang / 8, halbe Breite / 4.
 */
export function room(at: Node<'vec2'>, paint: Node<'vec3'>): Node<'vec3'> {
  return Fn(() => {
    const n = normalWorldGeometry;
    const view = positionWorld.sub(cameraPosition).normalize();
    const right = vec3(0, 1, 0).cross(n).normalize();
    const deep = view.dot(n).negate().max(0.05);
    const ray = vec2(view.dot(right), view.y).div(deep);
    const s = paint.r;
    const curtain = paint.g.mul(8).add(0.5).floor();
    const half = paint.b.mul(4);
    const hit = (depth: number) => at.add(ray.mul(depth));

    const wide = s.mul(1.3).add(1.5);
    const long = s.mul(7.3).fract().mul(2).add(2.6);
    const offset = s.mul(13.7).fract().sub(0.5).mul(1.4);
    const x = at.x.add(offset);
    const tx = select(ray.x.greaterThan(0), wide.sub(x), wide.negate().sub(x)).div(select(ray.x.abs().lessThan(1e-4), float(1e-4), ray.x));
    const ty = select(ray.y.greaterThan(0), float(1.6).sub(at.y), float(-0.9).sub(at.y)).div(select(ray.y.abs().lessThan(1e-4), float(1e-4), ray.y));
    // Breite Fenster reichen über den gedachten Raum hinaus, dort ist die Wand schon erreicht.
    const t = tx.min(ty).min(long).max(0);
    const end = vec2(x, at.y).add(ray.mul(t));
    const paper = mix(vec3(0.5, 0.45, 0.36), vec3(0.42, 0.45, 0.46), s.mul(5.1).fract());
    const floorOrCeiling = select(ray.y.greaterThan(0), vec3(0.6), vec3(0.2, 0.13, 0.08));
    const wall = select(ty.lessThan(tx).and(ty.lessThan(long)), floorOrCeiling, paper);
    const block = hash(end.x.mul(1.4).add(s.mul(50)).floor().add(512));
    const furniture = smoothstep(0.02, 0, end.y.sub(block.mul(1.5).sub(0.7))).mul(select(t.greaterThan(long.sub(0.01)), float(0.75), float(0)));
    const light = t.mul(-0.55).exp().mul(0.3).add(0.02);
    const inside = wall.mul(furniture.oneMinus()).add(vec3(0.12, 0.08, 0.05).mul(furniture)).mul(light);

    // Stores und Schals: Falten aus Sinuswellen, 6 cm hinter der Scheibe
    const c = hit(0.06);
    const folds = sin(c.x.mul(46).add(sin(c.x.mul(17).add(s.mul(40))).mul(1.8))).mul(0.5).add(0.5);
    const cloth = mix(vec3(0.82, 0.8, 0.75), vec3(0.78, 0.7, 0.58), smoothstep(0.6, 0.9, s.mul(3.3).fract()));
    const lit = cloth.mul(folds.mul(0.4).add(0.45));
    const sides = smoothstep(0.55, 0.6, c.x.abs().div(half).add(folds.mul(0.05)));
    const lace = smoothstep(0.03, 0, c.y.sub(0.52).sub(sin(c.x.mul(50)).abs().mul(0.03)));
    const net = float(0.6).add(folds.mul(0.22));
    const cover = select(curtain.equal(1), sides, select(curtain.equal(2), net, select(curtain.equal(3), lace.mul(0.85), select(curtain.equal(4), net.max(sides), float(0)))));
    // Oben im Fenster schattet der Sturz.
    return mix(inside, lit.mul(0.55), cover);
  })();
}

export async function createHouseMaterial(base: string): Promise<HouseMaterial> {
  const [albedo, surface, wear] = await Promise.all([
    loadAlbedo(base),
    loadSurface(base),
    layers(`${base}wear.webp`, THREE.NoColorSpace, 2),
  ]);
  const interior = uniform(INTERIOR_LIGHT);

  const data = varying(attribute<'vec4'>('surface', 'vec4').mul(255));
  const paint = varying(attribute<'vec4'>('tint', 'vec4'));
  const layer = data.x.add(0.5).floor().toInt();
  const kind = data.w.add(0.5).floor();
  const rough = data.y.div(255).mul(2).sub(1);
  const metal = data.z.div(255);
  const at = uv();
  // Zeile 0 der Bilder liegt oben, v zeigt nach oben.
  const sampleAt = vec2(at.x, at.y.oneMinus());
  const base3 = texture(albedo, sampleAt).depth(layer).rgb;
  const detail = texture(surface, sampleAt).depth(layer).rgb;
  const isGlass = kind.greaterThan(KIND.glass - 0.5).and(kind.lessThan(KIND.skylight + 0.5));
  const isRender = kind.equal(KIND.render);
  const isRoof = kind.equal(KIND.roof);
  const isLamp = kind.equal(KIND.lamp);
  const tint = paint.rgb.pow(vec3(2.2));
  const ao = paint.a;

  // Alterung: Masken aus tools/houses/textures.py. Ebene 0: Flecken, Läufer, Sprenkel. Ebene 1: Risse, Moos, Flechten.
  const p = positionWorld;
  const n = normalWorldGeometry;
  const along = p.x.mul(n.z).sub(p.z.mul(n.x));
  const onWall = vec2(along, p.y.negate());
  const wearAt = (where: Node<'vec2'>, meters: number, depth: 0 | 1) => texture(wear, where.div(meters)).depth(int(depth)).rgb;
  const isTile = kind.equal(KIND.tile);
  const isPainted = kind.equal(KIND.painted);
  const isAged = kind.equal(KIND.aged);
  const onRoof = isRoof.or(isTile);
  // Meter auf der Dachfläche, v ab Traufe; am Tor Meter ab der unteren Ecke
  const flat = select(isRoof, at.mul(vec2(ROOF_LAYER[0], ROOF_LAYER[1])), at);
  const place = select(onRoof, vec2(flat.x, flat.y.negate()).add(n.xz.mul(3.7)), select(isPainted, vec2(flat.x, flat.y.negate()).add(0.37), onWall));

  const wide = wearAt(place, 5.7, 0);
  const near = wearAt(place.add(vec2(1.3, 0.4)), 1.9, 0);
  const growth = wearAt(place.add(vec2(0.2, 0.9)), 2.3, 1);
  const cloud = wide.r.sub(0.5);
  const speck = near.b.sub(0.5);

  // Putz
  const height = at.y.mul(RENDER_LAYER);
  const edge = cloud.mul(0.5).add(speck.mul(0.35)).add(0.42);
  const splash = smoothstep(edge, edge.mul(0.15), height).mul(select(height.greaterThan(-0.6), float(1), float(0)));
  const underEave = ao.oneMinus().mul(smoothstep(0.9, 1.6, height));
  const drip = wide.g.mul(0.4).add(near.g.mul(0.6)).mul(underEave.mul(2.2).add(0.22)).clamp(0, 1);
  const stain = metal.mul(near.g.mul(1.1).add(0.3)).clamp(0, 1);
  const shady = smoothstep(0.25, -0.25, n.x.mul(SUN[0]).add(n.z.mul(SUN[1])));
  const algae = smoothstep(0.7, 0.05, height.add(speck.mul(0.6)).sub(cloud.mul(0.5))).max(stain.mul(0.6)).mul(shady).mul(growth.g.mul(0.6).add(0.4));
  const crack = growth.r.mul(rough.clamp(0, 1));
  const soiled = splash.mul(SPLASH).add(drip.mul(DRIPS)).add(stain.mul(STAIN)).clamp(0, 0.92);
  const render = mix(vec3(1), GRIME, soiled)
    .mul(mix(vec3(1), ALGAE, algae.mul(0.55)))
    .mul(cloud.mul(CLOUDS).add(speck.mul(0.14)).add(1))
    .mul(mix(vec3(1), vec3(1.03, 0.99, 0.92), wide.b))
    .mul(crack.mul(0.62).oneMinus());

  // Dach: jeder Ziegel anders, Moos an der Traufe, dunkle Läufer
  const cell = at.mul(TILES_PER_LAYER).floor();
  const seed = hash(cell.x.add(cell.y.mul(157.31)).add(4096));
  const fired = select(seed.lessThan(0.05), vec3(0.74, 0.7, 0.69), select(seed.greaterThan(0.95), vec3(1.2, 1.1, 1.0), vec3(1)))
    .mul(hash(seed.mul(977)).sub(0.5).mul(0.18).add(1));
  const moss = growth.g.mul(smoothstep(3.4, 0.1, flat.y.sub(cloud.mul(3)))).mul(MOSS).add(smoothstep(0.55, 1, growth.g).mul(0.18)).clamp(0, 1);
  const roofWear = select(isRoof, fired, vec3(1))
    .mul(cloud.mul(0.42).add(1))
    .mul(near.g.mul(0.28).oneMinus());

  // Tor: Schmutz unten, Rost in Läufern
  const low = smoothstep(0.75, 0, flat.y.add(cloud.mul(0.6)));
  const rust = smoothstep(0.42, 0.85, near.g.mul(low.mul(0.8).add(0.18)).add(growth.b.mul(low.mul(0.7).add(0.12))));
  const gateDirt = low.mul(0.42).add(near.g.mul(0.16)).add(speck.mul(0.04)).clamp(0, 1);

  const plain = base3.div(LAYER_MEAN).mul(tint);
  const roofed = mix(mix(plain.mul(roofWear), LICHEN, growth.b.mul(0.5)), MOSS_COLOR, moss);
  const painted = mix(plain.mul(mix(vec3(1), GRIME, gateDirt)).mul(cloud.mul(0.2).add(1)), RUST, rust.mul(0.85));
  const tarnished = plain.mul(near.g.mul(0.4).oneMinus()).mul(cloud.mul(0.7).add(speck.mul(0.5)).add(1));
  const aged = select(isRender, plain.mul(render), select(onRoof, roofed, select(isPainted, painted, select(isAged, tarnished, plain.mul(speck.mul(0.1).add(1))))));
  const contact = mix(float(1), ao, 0.55);
  const color = select(isGlass, vec3(GLASS_REFLECTANCE), aged.mul(contact)).clamp(0, 1);

  // Beulen im Tor: Neigung der Flecken
  const dent = vec2(wearAt(place.add(vec2(0.04, 0)), 1.9, 0).b.sub(near.b), wearAt(place.add(vec2(0, 0.04)), 1.9, 0).b.sub(near.b)).mul(DENTS);
  const xy = detail.xy.mul(2).sub(1).mul(select(isRender, float(RENDER_RELIEF), float(1))).add(select(isPainted, dent, vec2(0)));
  const z = xy.dot(xy).oneMinus().max(0.05).sqrt();
  const bump = select(isGlass, vec3(0.5, 0.5, 1), vec3(xy, z).mul(0.5).add(0.5));

  const material = new THREE.MeshStandardNodeMaterial();
  material.colorNode = vec4(color, 1);
  material.normalNode = normalMap(bump);
  material.roughnessNode = select(isGlass, select(kind.equal(KIND.frosted), float(0.35), float(0.04)), detail.z.add(select(isRender, float(0), rough)).add(select(isPainted, gateDirt.mul(0.3).add(rust.mul(0.4)), select(onRoof, moss.mul(0.3), float(0)))).clamp(0.05, 1));
  material.metalnessNode = select(isGlass, float(1), select(isRender.or(isPainted), float(0), metal));
  material.aoNode = ao;

  const frosted = vec3(0.3, 0.33, 0.33).mul(hash(at.mul(180).floor().dot(vec2(1, 91))).mul(0.25).add(0.75));
  const sky = vec3(0.03, 0.035, 0.04);
  const behind = select(kind.equal(KIND.glass), room(at, paint.rgb), select(kind.equal(KIND.frosted), frosted, sky));
  material.emissiveNode = select(isGlass, behind.mul(interior), select(isLamp, vec3(0.25, 0.22, 0.16).mul(interior), vec3(0)));

  const far = new THREE.MeshStandardNodeMaterial();
  far.colorNode = select(isGlass, vec3(GLASS_REFLECTANCE), plain.mul(contact).mul(select(isRoof, fired, select(isRender, FAR_RENDER, vec3(1))))).clamp(0, 1);
  far.roughnessNode = select(isGlass, float(0.08), float(0.85));
  far.metalnessNode = select(isGlass, float(1), float(0));
  far.aoNode = ao;
  far.emissiveNode = select(isGlass, FAR_ROOM.mul(interior), vec3(0));

  return {
    material,
    far,
    interior,
    dispose() {
      material.dispose();
      far.dispose();
      albedo.dispose();
      surface.dispose();
      wear.dispose();
    },
  };
}
