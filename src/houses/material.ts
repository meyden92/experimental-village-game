import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute, float, hash, int, mix, normalMap, normalWorldGeometry, positionWorld, select, smoothstep,
  texture, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { glassSurroundings, GLASS_REFLECTANCE, INTERIOR_LIGHT, multiwallGlow, paneSlope, room, satin, seenThrough } from './glass.ts';
import { KIND, LAYER_COUNT, layerOf, LAYERS, TILES_PER_LAYER } from './layers.ts';

/** Ein Material für alle Häuser. Ebene, Farbe und Art stehen in den Ecken. */

const SIZE = 1024;
/** mittlere lineare Helligkeit jeder Texturebene, siehe tools/houses/textures.py */
export const LAYER_MEAN = 0.35;
const ANISOTROPY = 8;
const RENDER_RELIEF = 1.3;
/** zweites, feineres Korn im Putz: so viel kleiner und so stark */
const RENDER_FINE = 3.1;
const RENDER_FINE_RELIEF = 1.1;
/** Fugen in der Ebene boards, Anteil der Breite */
const PLANK_EDGES = [0.123, 0.242, 0.352, 0.461, 0.561, 0.664, 0.777, 0.883];
const PLANK_LAYER = LAYERS.boards[1];
/** dunkle Fuge zwischen den Brettern: halbe Breite als Anteil der Ebene, Neigung der Brettkanten */
const GROOVE = 0.0065;
const GROOVE_TILT = 0.55;
/** Verkleinerungsstufe, in der vom Putz nur noch Flecken übrig sind */
const FLECK_LEVEL = 5;
const WOOD_GRAIN = 0.4;
/** Richtung zur Sonne, waagrecht (x, z), siehe src/sky/sun.ts; entscheidet, wo Algen wachsen. */
const SUN = [-1, -0.07] as const;
/** Kantenlängen der Putz- und Ziegelebenen in Metern */
const RENDER_LAYER = LAYERS.renderCoarse[1];
const ROOF_LAYER = LAYERS.pantile;
/** Stärke der Alterung */
const CLOUDS = 0.13;
const SPLASH = 0.62;
const DRIPS = 0.75;
const STAIN = 0.8;
const MOSS = 0.95;
const DENTS = 0.12;
/** Wohin Schmutz und Bewuchs die Farbe ziehen, linear */
const GRIME = vec3(0.42, 0.36, 0.28);
const SPRAY = vec3(0.2, 0.17, 0.13);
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

export async function createHouseMaterial(base: string, environment: THREE.Texture): Promise<HouseMaterial> {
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
  const isGlass = kind.greaterThan(KIND.glass - 0.5).and(kind.lessThan(KIND.skylight + 0.5)).or(kind.equal(KIND.multiwall));
  const isMultiwall = kind.equal(KIND.multiwall);
  const isRender = kind.equal(KIND.render);
  const isPlank = kind.equal(KIND.plank);
  const isRoof = kind.equal(KIND.roof);
  const isLamp = kind.equal(KIND.lamp);

  // Jedes Brett zeigt ein anderes Stück der Maserung, sonst wiederholen sich die Astlöcher.
  const across = at.x.fract();
  const board = PLANK_EDGES.reduce<Node<'float'>>((sum, edge) => sum.add(select(across.greaterThan(edge), float(1), float(0))), at.x.floor().mul(PLANK_EDGES.length + 1)).toVar();
  const timber = hash(board.add(2048)).toVar();
  // Abstand zur nächsten Fuge mit Vorzeichen
  const toGroove = [0, ...PLANK_EDGES, 1].reduce<Node<'float'>>((near, edge) => {
    const d = across.sub(edge);
    return select(d.abs().lessThan(near.abs()), d, near);
  }, float(1)).toVar();
  const grainAt = sampleAt.add(vec2(0, select(isPlank, timber, float(0)))).toVar();
  const picture = texture(albedo, grainAt).depth(layer).rgb;
  const relief = texture(surface, grainAt).depth(layer).rgb;
  // Putz trägt dasselbe Korn noch einmal feiner und gedreht; die großen Flecken der Ebene treten zurück.
  const fineAt = vec2(sampleAt.x.mul(0.8).add(sampleAt.y.mul(0.6)), sampleAt.y.mul(0.8).sub(sampleAt.x.mul(0.6))).mul(RENDER_FINE);
  const fineRelief = texture(surface, fineAt).depth(layer).rg.mul(2).sub(1);
  const fineGrain = texture(albedo, fineAt).depth(layer).rgb.div(LAYER_MEAN);
  // Nur das Korn zählt: Was die Ebenen an großen Flecken tragen, wiederholt sich je Kachel und gäbe ein Muster auf der Wand.
  const flecks = texture(albedo, sampleAt).depth(layer).level(float(FLECK_LEVEL)).rgb;
  const fineFlecks = texture(albedo, fineAt).depth(layer).level(float(FLECK_LEVEL)).rgb.div(LAYER_MEAN);
  const grain = picture.div(flecks).sqrt().mul(fineGrain.div(fineFlecks).pow(vec3(0.8))).mul(LAYER_MEAN);
  // Gestrichenes und gehobeltes Holz zeigt weniger Maserung als die alte Schalung der Vorlage.
  const smooth = layer.equal(int(layerOf('boards'))).or(layer.equal(int(layerOf('timber')))).and(isPlank.not());
  const base3 = select(isRender, grain, select(smooth, mix(vec3(LAYER_MEAN), picture, WOOD_GRAIN), picture));
  const detail = relief;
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

  // Holzschalung: jedes Brett eigen, zur Sonne ausgeblichen, unten Spritzer vom Boden
  const plankHeight = at.y.mul(PLANK_LAYER);
  const bleached = shady.oneMinus().mul(0.3).add(0.2).add(hash(timber.mul(613)).mul(0.24)).add(speck.mul(0.12)).clamp(0, 0.75);
  const spray = smoothstep(edge.mul(1.25), 0, plankHeight).mul(select(plankHeight.greaterThan(-0.6), float(1), float(0)));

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
  const planed = mix(vec3(LAYER_MEAN), base3, 0.72).div(LAYER_MEAN).mul(tint).mul(timber.sub(0.5).mul(0.44).add(1)).toVar();
  const silver = vec3(planed.dot(vec3(0.35, 0.5, 0.15))).mul(vec3(1.5, 1.4, 1.26)).add(0.02);
  // Farbe blättert in Fasern ab, zuerst unten, an den Brettkanten und an einzelnen Brettern. Nur Rot und Grün sind gestrichen, Braun ist lasiert.
  const paintwork = smoothstep(0.5, 0.4, tint.g.div(tint.r.max(0.01))).max(smoothstep(1.05, 1.2, tint.g.div(tint.r.max(0.01))));
  const weak = growth.b.mul(0.5).add(speck.mul(0.9)).add(picture.r.sub(LAYER_MEAN).mul(1.1)).add(hash(timber.mul(331)).mul(0.34)).add(smoothstep(1.3, 0, plankHeight).mul(0.24)).add(smoothstep(0.025, 0, toGroove.abs()).mul(0.16));
  const flaked = smoothstep(0.48, 0.58, weak).mul(paintwork);
  const bare = vec3(0.27, 0.25, 0.225).mul(picture.div(LAYER_MEAN));
  const groove = smoothstep(GROOVE, GROOVE * 0.35, toGroove.abs());
  const boarded = mix(mix(mix(planed, silver, bleached), bare, flaked.mul(0.85)), SPRAY, spray.mul(0.7)).mul(drip.mul(0.35).oneMinus()).mul(groove.mul(0.9).oneMinus());
  const roofed = mix(mix(plain.mul(roofWear), LICHEN, growth.b.mul(0.5)), MOSS_COLOR, moss);
  const painted = mix(plain.mul(mix(vec3(1), GRIME, gateDirt)).mul(cloud.mul(0.2).add(1)), RUST, rust.mul(0.85));
  const tarnished = plain.mul(near.g.mul(0.4).oneMinus()).mul(cloud.mul(0.7).add(speck.mul(0.5)).add(1));
  const aged = select(isRender, plain.mul(render), select(onRoof, roofed, select(isPainted, painted, select(isAged, tarnished, select(isPlank, boarded, plain.mul(speck.mul(0.1).add(1)))))));
  const contact = mix(float(1), ao, 0.55);
  const color = select(isGlass, vec3(GLASS_REFLECTANCE), aged.mul(contact)).clamp(0, 1);

  // Beulen im Tor: Neigung der Flecken
  const dent = vec2(wearAt(place.add(vec2(0.04, 0)), 1.9, 0).b.sub(near.b), wearAt(place.add(vec2(0, 0.04)), 1.9, 0).b.sub(near.b)).mul(DENTS);
  const xy = detail.xy.mul(2).sub(1).mul(select(isRender, float(RENDER_RELIEF), float(1))).add(select(isRender, fineRelief.mul(RENDER_FINE_RELIEF), vec2(0))).add(select(isPainted, dent, vec2(0)))
    .add(select(isPlank, vec2(toGroove.sign().mul(smoothstep(GROOVE * 3, GROOVE, toGroove.abs())).mul(-GROOVE_TILT), 0), vec2(0)));
  const z = xy.dot(xy).oneMinus().max(0.05).sqrt();
  const bump = select(isGlass, vec3(select(isMultiwall, vec2(0), paneSlope(at, paint.r)), 1), vec3(xy, z)).mul(0.5).add(0.5);

  const material = new THREE.MeshStandardNodeMaterial();
  material.colorNode = vec4(color, 1);
  material.normalNode = normalMap(bump);
  material.roughnessNode = select(isGlass, select(kind.equal(KIND.frosted), float(0.2), select(isMultiwall, float(0.16), float(0.04))), detail.z.add(select(isRender, float(0), rough)).add(select(isPainted, gateDirt.mul(0.3).add(rust.mul(0.4)), select(onRoof, moss.mul(0.3), float(0)))).clamp(0.05, 1));
  material.metalnessNode = select(isGlass, float(1), select(isRender.or(isPainted), float(0), metal));
  material.aoNode = ao;
  material.envNode = glassSurroundings(environment, isGlass);

  const sky = vec3(0.03, 0.035, 0.04);
  const behind = select(kind.equal(KIND.glass), room(at, paint.rgb, kind.equal(KIND.glass)), select(kind.equal(KIND.frosted), satin(at), sky));
  const glow = multiwallGlow(at, tint, near.g.mul(0.5).add(cloud));
  material.emissiveNode = select(isGlass, select(isMultiwall, glow, behind.mul(interior).mul(seenThrough())), select(isLamp, vec3(0.25, 0.22, 0.16).mul(interior), vec3(0)));

  const far = new THREE.MeshStandardNodeMaterial();
  far.colorNode = select(isGlass, vec3(GLASS_REFLECTANCE), plain.mul(contact).mul(select(isRoof, fired, select(isRender, FAR_RENDER, vec3(1))))).clamp(0, 1);
  far.roughnessNode = select(isGlass, float(0.08), float(0.85));
  far.metalnessNode = select(isGlass, float(1), float(0));
  far.aoNode = ao;
  far.envNode = glassSurroundings(environment, isGlass);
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
