import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute, dFdx, dFdy, float, Fn, hash, If, int, mix, normalMap, normalWorldGeometry, positionView, positionWorld, select, smoothstep,
  texture, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { crisp } from '../effects/detail.ts';
import { quality } from '../core/quality.ts';
import { fixedLevel, loadTexture } from '../core/textures.ts';
import { daylightIndoors, farRoom, porchLight } from '../night/windows.ts';
import { glassSurroundings, GLASS_REFLECTANCE, INTERIOR_LIGHT, multiwallGlow, paneSlope, room, satin, seenThrough } from './glass.ts';
import { KIND, layerOf, LAYERS, TILES_PER_LAYER } from './layers.ts';

/** Ein Material für alle Häuser. Ebene, Farbe und Art stehen in den Ecken. */

/** mittlere lineare Helligkeit jeder Texturebene, siehe tools/houses/textures.py */
export const LAYER_MEAN = 0.35;
const RENDER_RELIEF = 1.35;
/** Dasselbe, wo der Putz glatt gerieben ist */
const RENDER_SMOOTH = 0.4;
/** zweites, feineres Korn im Putz: so viel kleiner und so stark */
const RENDER_FINE = 3.1;
const RENDER_FINE_RELIEF = 1.1;
/** Fugen in der Ebene boards, Anteil der Breite */
const PLANK_EDGES = [0.123, 0.242, 0.352, 0.461, 0.561, 0.664, 0.777, 0.883];
const PLANK_LAYER = LAYERS.boards[1];
/** dunkle Fuge zwischen den Brettern: halbe Breite als Anteil der Ebene, Neigung der Brettkanten */
const GROOVE = 0.0065;
const GROOVE_TILT = 0.55;
/** Auf so viele Bildpunkte verkleinert, bleiben vom Putz nur noch Flecken übrig. */
const FLECK_TEXELS = 32;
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
/** Relief der Alterung in Metern: Risse und abgeplatzte Farbe liegen tiefer, Moos und Flechten stehen vor. */
const RELIEF = { crack: 0.004, flake: 0.0035, moss: 0.006, lichen: 0.0025, plank: 0.0015 };
/** Abstand der Proben dafür; bis zu dieser Entfernung in Metern voll und danach auslaufend */
const RELIEF_STEP = 0.006;
const RELIEF_REACH = [16, 28] as const;
/** Steiler als das wird keine Kante, sonst flimmert sie. */
const RELIEF_STEEPEST = 0.9;
/** Wohin Schmutz und Bewuchs die Farbe ziehen, linear */
const GRIME = vec3(0.42, 0.36, 0.28);
const SPRAY = vec3(0.2, 0.17, 0.13);
const ALGAE = vec3(0.6, 0.68, 0.4);
const MOSS_COLOR = vec3(0.075, 0.085, 0.03);
const LICHEN = vec3(0.4, 0.4, 0.31);
/** Grundputz unter abgeplatzter Farbe */
const UNDERCOAT = vec3(0.36, 0.33, 0.28);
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
const loaded = new Map<string, Promise<THREE.Texture>>();

function layers(id: string): Promise<THREE.Texture> {
  let map = loaded.get(id);
  if (!map) loaded.set(id, (map = loadTexture(id, { anisotropy: quality.name === 'mac' ? 8 : 16 })));
  return map;
}

export const loadAlbedo = () => layers('houses-albedo');
export const loadSurface = () => layers('houses-surface');

type Vec = 'float' | 'vec2' | 'vec3';
type Known<T extends readonly Node[]> = { [K in keyof T]: T[K] };

/**
 * Rechnet nur, wo condition gilt, sonst steht dort other. inputs werden vor der Verzweigung bestimmt:
 * Was erst darin entstünde, fehlte danach allen anderen Flächen, und Texturen brauchen dort feste Ableitungen.
 */
function onlyWhere<V extends Vec, const T extends readonly Node[]>(
  condition: Node<'bool'>, other: Node<V>, inputs: T, build: (...known: Known<T>) => Node<V>,
): Node<V> {
  return Fn(() => {
    const known = inputs.map((input) => (input as Node<'vec3'>).toVar()) as unknown as Known<T>;
    const result = (other as unknown as Node<'vec3'>).toVar();
    If(condition, () => {
      result.assign(build(...known) as unknown as Node<'vec3'>);
    });
    return result;
  })() as unknown as Node<V>;
}

export async function createHouseMaterial(environment: THREE.Texture): Promise<HouseMaterial> {
  const [albedo, surface, wear] = await Promise.all([
    loadAlbedo(),
    loadSurface(),
    layers('houses-wear'),
  ]);
  const interior = uniform(INTERIOR_LIGHT);
  const fleckLevel = fixedLevel(albedo, FLECK_TEXELS);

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
  const timber = onlyWhere(isPlank, float(0), [at.x, across], (x, inside) =>
    hash(PLANK_EDGES.reduce<Node<'float'>>((sum, edge) => sum.add(select(inside.greaterThan(edge), float(1), float(0))), x.floor().mul(PLANK_EDGES.length + 1)).add(2048))).toVar();
  // Abstand zur nächsten Fuge mit Vorzeichen
  const toGroove = onlyWhere(isPlank, float(1), [across], (inside) => [0, ...PLANK_EDGES, 1].reduce<Node<'float'>>((near, edge) => {
    const d = inside.sub(edge);
    return select(d.abs().lessThan(near.abs()), d, near);
  }, float(1))).toVar();
  const grainAt = sampleAt.add(vec2(0, timber)).toVar();
  const picture = texture(albedo, grainAt).depth(layer).rgb.toVar();
  const relief = texture(surface, grainAt).depth(layer).rgb;
  // Putz trägt dasselbe Korn noch einmal feiner und gedreht; die großen Flecken der Ebene treten zurück.
  const fineAt = vec2(sampleAt.x.mul(0.8).add(sampleAt.y.mul(0.6)), sampleAt.y.mul(0.8).sub(sampleAt.x.mul(0.6))).mul(RENDER_FINE);
  const fineX = crisp(dFdx(fineAt));
  const fineY = crisp(dFdy(fineAt));
  const fineRelief = onlyWhere(isRender, vec2(0), [fineAt, fineX, fineY], (where, dx, dy) =>
    texture(surface, where).depth(layer).grad(dx, dy).rg.mul(2).sub(1).mul(RENDER_FINE_RELIEF));
  // Nur das Korn zählt: Was die Ebenen an großen Flecken tragen, wiederholt sich je Kachel und gäbe ein Muster auf der Wand.
  const grain = onlyWhere(isRender, vec3(0), [picture, sampleAt, fineAt, fineX, fineY], (seen, coarse, where, dx, dy) => {
    const flecks = texture(albedo, coarse).depth(layer).level(fleckLevel).rgb;
    const fineGrain = texture(albedo, where).depth(layer).grad(dx, dy).rgb;
    const fineFlecks = texture(albedo, where).depth(layer).level(fleckLevel).rgb;
    return seen.div(flecks).sqrt().mul(fineGrain.div(fineFlecks).pow(vec3(0.8))).mul(LAYER_MEAN);
  });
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

  const wide = wearAt(place, 5.7, 0).toVar();
  const near = wearAt(place.add(vec2(1.3, 0.4)), 1.9, 0).toVar();
  const growth = wearAt(place.add(vec2(0.2, 0.9)), 2.3, 1).toVar();
  const cloud = wide.r.sub(0.5);
  const speck = near.b.sub(0.5);

  // Putz
  const height = at.y.mul(RENDER_LAYER);
  const edge = cloud.mul(0.5).add(speck.mul(0.35)).add(0.42);
  const splash = smoothstep(edge, edge.mul(0.15), height).mul(select(height.greaterThan(-0.6), float(1), float(0)));
  const underEave = ao.oneMinus().mul(smoothstep(0.9, 1.6, height));
  const drip = wide.g.mul(0.4).add(near.g.mul(0.6)).mul(underEave).mul(smoothstep(0.42, 0.62, wide.r)).mul(3).clamp(0, 1);
  const stain = metal.mul(near.g.mul(1.1).add(0.3)).clamp(0, 1);
  const shady = smoothstep(0.25, -0.25, n.x.mul(SUN[0]).add(n.z.mul(SUN[1])));
  const algae = smoothstep(0.7, 0.05, height.add(speck.mul(0.6)).sub(cloud.mul(0.5))).max(stain.mul(0.6)).mul(shady).mul(growth.g.mul(0.6).add(0.4));
  const crack = growth.r.mul(rough.clamp(0, 1));
  // Farbe platzt an alten Häusern ab, zuerst im Spritzwasser und unter nassen Stellen.
  // metal trägt am Putz, wie alt und nass die Stelle ist.
  const worn = metal.mul(0.45).add(rough.clamp(0, 1).mul(0.2)).toVar();
  const old = smoothstep(0.12, 0.35, metal.max(rough));
  const flakeOf = (patch: Node<'float'>, dots: Node<'float'>) => smoothstep(1, 1.018, patch.add(dots.sub(0.5).mul(0.22)).add(worn)).mul(old);
  const flake = select(isRender, flakeOf(near.r, near.b), float(0)).toVar();
  const soiled = splash.mul(SPLASH).add(drip.mul(DRIPS)).add(stain.mul(STAIN)).clamp(0, 0.92);
  const render = mix(vec3(1), GRIME, soiled)
    .mul(mix(vec3(1), ALGAE, algae.mul(0.55)))
    .mul(cloud.mul(CLOUDS).add(speck.mul(0.14)).add(1))
    .mul(mix(vec3(1), vec3(1.03, 0.99, 0.92), wide.b))
    .mul(crack.mul(0.62).oneMinus());

  // Dach: jeder Ziegel anders, Moos an der Traufe, dunkle Läufer.
  // Blech und helle Bahnen bleiben glatt: keine Ziegel, kaum Bewuchs, nur jede Bahn eine Spur anders.
  const isSheet = layer.equal(int(layerOf('trapezoid')));
  const pale = select(isRoof.and(isSheet.not()), smoothstep(0.35, 0.6, tint.dot(vec3(0.3, 0.6, 0.1))), float(0)).toVar();
  const clean = select(isRoof.and(isSheet), float(1), pale).toVar();
  const sheet = hash(flat.x.floor().add(733)).sub(0.5).mul(0.07).add(1);
  const cell = at.mul(TILES_PER_LAYER).floor();
  const seed = hash(cell.x.add(cell.y.mul(157.31)).add(4096));
  const fired = mix(select(seed.lessThan(0.05), vec3(0.74, 0.7, 0.69), select(seed.greaterThan(0.95), vec3(1.2, 1.1, 1.0), vec3(1)))
    .mul(hash(seed.mul(977)).sub(0.5).mul(0.18).add(1)), vec3(sheet), clean);
  const moss = growth.g.mul(smoothstep(3.4, 0.1, flat.y.sub(cloud.mul(3)))).mul(MOSS).add(smoothstep(0.55, 1, growth.g).mul(0.18)).mul(clean.mul(0.92).oneMinus()).clamp(0, 1);
  const mossy = smoothstep(3.4, 0.1, flat.y.sub(cloud.mul(3))).mul(MOSS).add(0.09).mul(clean.mul(0.92).oneMinus()).toVar();
  const roofWear = select(isRoof, fired, vec3(1))
    .mul(cloud.mul(mix(float(0.42), float(0.1), clean)).add(1))
    .mul(near.g.mul(mix(float(0.28), float(0.12), clean)).oneMinus());

  // Tor: Schmutz unten, Rost in Läufern
  const low = smoothstep(0.75, 0, flat.y.add(cloud.mul(0.6)));
  const rust = smoothstep(0.42, 0.85, near.g.mul(low.mul(0.8).add(0.18)).add(growth.b.mul(low.mul(0.7).add(0.12))));
  const gateDirt = low.mul(0.42).add(near.g.mul(0.16)).add(speck.mul(0.04)).clamp(0, 1);

  const plain = mix(base3, vec3(LAYER_MEAN), pale.mul(0.85)).div(LAYER_MEAN).mul(tint);
  // Holzschalung: jedes Brett eigen, zur Sonne ausgeblichen, unten Spritzer vom Boden
  const boarded = onlyWhere(isPlank, vec3(0), [picture, tint, timber, toGroove, speck, shady, edge, drip, growth.b, at.y.mul(PLANK_LAYER)], (seen, coat, own, gap, dots, shade, rim, run, patches, plankHeight) => {
    const bleached = shade.oneMinus().mul(0.3).add(0.2).add(hash(own.mul(613)).mul(0.24)).add(dots.mul(0.12)).clamp(0, 0.75);
    const spray = smoothstep(rim.mul(1.25), 0, plankHeight).mul(select(plankHeight.greaterThan(-0.6), float(1), float(0)));
    const planed = mix(vec3(LAYER_MEAN), seen, 0.72).div(LAYER_MEAN).mul(coat).mul(own.sub(0.5).mul(0.44).add(1)).toVar();
    const silver = vec3(planed.dot(vec3(0.35, 0.5, 0.15))).mul(vec3(1.5, 1.4, 1.26)).add(0.02);
    // Farbe blättert in Fasern ab, zuerst unten, an den Brettkanten und an einzelnen Brettern. Nur Rot und Grün sind gestrichen, Braun ist lasiert.
    const hue = coat.g.div(coat.r.max(0.01));
    const paintwork = smoothstep(0.5, 0.4, hue).max(smoothstep(1.05, 1.2, hue));
    const weak = patches.mul(0.5).add(dots.mul(0.9)).add(seen.r.sub(LAYER_MEAN).mul(1.1)).add(hash(own.mul(331)).mul(0.34)).add(smoothstep(1.3, 0, plankHeight).mul(0.24)).add(smoothstep(0.025, 0, gap.abs()).mul(0.16));
    const flaked = smoothstep(0.48, 0.58, weak).mul(paintwork);
    const bare = vec3(0.27, 0.25, 0.225).mul(seen.div(LAYER_MEAN));
    const groove = smoothstep(GROOVE, GROOVE * 0.35, gap.abs());
    return mix(mix(mix(planed, silver, bleached), bare, flaked.mul(0.85)), SPRAY, spray.mul(0.7)).mul(run.mul(0.35).oneMinus()).mul(groove.mul(0.9).oneMinus());
  });
  const roofed = mix(mix(plain.mul(roofWear), LICHEN, growth.b.mul(clean.mul(0.96).oneMinus()).mul(0.5)), MOSS_COLOR, moss);
  const painted = mix(plain.mul(mix(vec3(1), GRIME, gateDirt)).mul(cloud.mul(0.2).add(1)), RUST, rust.mul(0.85));
  const tarnished = plain.mul(near.g.mul(0.4).oneMinus()).mul(cloud.mul(0.7).add(speck.mul(0.5)).add(1));
  const aged = select(isRender, mix(plain, UNDERCOAT.mul(base3.div(LAYER_MEAN)), flake.mul(0.85)).mul(render), select(onRoof, roofed, select(isPainted, painted, select(isAged, tarnished, select(isPlank, boarded, plain.mul(speck.mul(0.1).add(1)))))));
  const contact = mix(float(1), ao, 0.55);
  const color = select(isGlass, vec3(GLASS_REFLECTANCE), aged.mul(contact)).clamp(0, 1);

  // Beulen im Tor: Neigung der Flecken. Ohne crisp(), damit beide Proben dieselbe Stufe lesen wie near.
  const dent = onlyWhere(isPainted, vec2(0), [place, dFdx(place).div(1.9), dFdy(place).div(1.9), near.b], (where, dx, dy, middle) => {
    const beside = (x: number, y: number) => texture(wear, where.add(vec2(x, y)).div(1.9)).depth(int(0)).grad(dx, dy).b.sub(middle);
    return vec2(beside(0.04, 0), beside(0, 0.04)).mul(DENTS);
  });
  // Dieselben Masken als Relief: Höhe an drei Stellen, daraus die Neigung. Nur in der Nähe.
  const distance = positionView.z.negate();
  const isWorn = isRender.or(onRoof).or(isPlank).and(distance.lessThan(RELIEF_REACH[1]));
  const wornRelief = onlyWhere(isWorn, vec2(0), [place, dFdx(place), dFdy(place), near, growth, distance], (where, dx, dy, middle, grown, far) => {
    const heightOf = (dots: Node<'vec3'>, growing: Node<'vec3'>): Node<'float'> => select(
      isRender,
      growing.r.mul(rough.clamp(0, 1)).mul(-RELIEF.crack).sub(flakeOf(dots.r, dots.b).mul(RELIEF.flake)),
      select(onRoof, growing.g.sub(0.07).mul(mossy).clamp(0, 1).mul(RELIEF.moss).add(growing.b.sub(0.07).max(0).mul(clean.oneMinus()).mul(RELIEF.lichen)), smoothstep(0.42, 0.62, growing.b.mul(0.5).add(dots.b.mul(0.5))).mul(-RELIEF.plank)),
    );
    const beside = (x: number, y: number) => {
      const spot = where.add(vec2(x, y));
      const dots = texture(wear, spot.add(vec2(1.3, 0.4)).div(1.9)).depth(int(0)).grad(dx.div(1.9), dy.div(1.9)).rgb;
      const growing = texture(wear, spot.add(vec2(0.2, 0.9)).div(2.3)).depth(int(1)).grad(dx.div(2.3), dy.div(2.3)).rgb;
      return heightOf(dots, growing);
    };
    const here = heightOf(middle, grown).toVar();
    // place.y zeigt nach unten, v nach oben.
    const slope = vec2(here.sub(beside(RELIEF_STEP, 0)), beside(0, RELIEF_STEP).sub(here)).div(RELIEF_STEP);
    return slope.clamp(-RELIEF_STEEPEST, RELIEF_STEEPEST).mul(smoothstep(RELIEF_REACH[0], RELIEF_REACH[1], far).oneMinus());
  });
  // Von Hand verrieben: Hier bleiben die Rillen stehen, dort ist die Fläche glatter und nur das feine Korn zu sehen.
  const rubbed = smoothstep(0.3, 0.7, wide.r.mul(0.65).add(near.r.mul(0.35)));
  const xy = detail.xy.mul(2).sub(1).mul(select(isRender, mix(float(RENDER_SMOOTH), float(RENDER_RELIEF), rubbed), float(1))).add(fineRelief.mul(rubbed.mul(0.4).oneMinus())).add(dent).add(wornRelief)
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

  const sky = vec3(0.03, 0.035, 0.04).mul(daylightIndoors);
  const behind = select(kind.equal(KIND.glass), room(at, paint.rgb, kind.equal(KIND.glass)), select(kind.equal(KIND.frosted), satin(at, paint.r), sky));
  const glow = multiwallGlow(at, tint, near.g.mul(0.5).add(cloud));
  material.emissiveNode = select(isGlass, select(isMultiwall, glow, behind.mul(interior).mul(seenThrough())), select(isLamp, vec3(0.25, 0.22, 0.16).mul(daylightIndoors).add(porchLight()).mul(interior), vec3(0)));

  const far = new THREE.MeshStandardNodeMaterial();
  far.colorNode = select(isGlass, vec3(GLASS_REFLECTANCE), plain.mul(contact).mul(select(isRoof, fired, select(isRender, FAR_RENDER, vec3(1))))).clamp(0, 1);
  far.roughnessNode = select(isGlass, float(0.08), float(0.85));
  far.metalnessNode = select(isGlass, float(1), float(0));
  far.aoNode = ao;
  far.envNode = glassSurroundings(environment, isGlass);
  far.emissiveNode = select(isGlass, FAR_ROOM.mul(daylightIndoors).add(select(kind.equal(KIND.glass).or(kind.equal(KIND.frosted)), farRoom(paint.r), vec3(0))).mul(interior), vec3(0));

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
