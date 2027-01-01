import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, dFdx, dFdy, float, Fn, fract, int, max, mix, normalMap, normalWorldGeometry, positionWorld, select, smoothstep,
  struct, texture, transformNormalToView, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { App } from '../core/app.ts';
import { loadPixels, loadTexture } from '../core/textures.ts';
import { crisp } from '../effects/detail.ts';
import { soak } from '../sky/wetness.ts';
import { aggregate, footprint } from './aggregate.ts';
import { LOOKS } from './materials.ts';
import { layerIndex, TEXTURE_MEAN, type GroundTextures, type Layer } from './textures.ts';
import { createPebbles } from './pebbles.ts';
import { createYardScatter, type Piece } from './yard-scatter.ts';
import { LAWN_SIZE, YARD, type YardData } from './yard-data.ts';

const ROOT = `${import.meta.env.BASE_URL}yard/`;
const PACKED_SIZE = 1024;
/** Bildpunkte der Kiesmaske je Meter, nur um leere Zellen zu überspringen */
const GRAVEL_PER_METER = 4;
/** Dahinter übernimmt der Kachelboden, siehe die Stufen in index.ts. */
const END = 260;

/** Materialien des Hofs: Ebene, Kantenlänge in Metern, mittlere Albedo (linear), Relief */
const MATTER = {
  lawn: { ...LOOKS.lawn, bump: 0.8 },
  soil: { layer: 'soil', size: 1.3, color: [0.165, 0.143, 0.106], bump: 1.1 },
  loose: { layer: 'gravel', size: 0.5, color: [0.4, 0.342, 0.25], bump: 1.8 },
  packed: { layer: 'limestone', size: 0.8, color: [0.47, 0.408, 0.31], bump: 0.9 },
  moss: { layer: 'moss', size: 1.1, color: [0.095, 0.108, 0.036], bump: 1 },
  /** Körniger Beton, darüber die Flecken alter Platten */
  slab: { layer: 'concrete', size: 1.05, color: [0.262, 0.257, 0.238], bump: 1.15 },
  slabAge: { layer: 'slab-grey', size: 1.9, color: [1, 1, 1], bump: 0.8 },
} as const satisfies Record<string, { layer: Layer; size: number; color: readonly number[]; bump: number }>;
type Matter = (typeof MATTER)[keyof typeof MATTER];
/** Graues Pflaster mit leichtem Mauveton und heller Terrassenbelag, als Faktor auf den Beton */
const MAUVE = [0.7, 0.625, 0.65] as const;
const PALE = [2, 1.98, 1.95] as const;
const SAND = [0.12, 0.1, 0.072] as const;
/** Frischer Bruch zeigt den hellen Zuschlag im Beton. */
const BROKEN = [0.4, 0.37, 0.32] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const vec = (c: readonly number[]): N => vec3(c[0]!, c[1]!, c[2]!);
const Result = struct({ color: 'vec4', bump: 'vec2' }, 'YardSurface') as N;

/** Nach einem Schauer wird auch der Hof nass, sonst bleibt alles wie es ist. */
const drench = (color: N, roughness: N, slope: N, noise: THREE.Texture): N => {
  const wet = soak({ color, roughness, slope }, noise);
  return Result(vec4(wet.color, wet.roughness), wet.slope);
};

let loaded: Promise<YardData> | null = null;

/** Höhen und Rasen des Hofs, einmal geladen. */
export function yardData(): Promise<YardData> {
  loaded ??= Promise.all([
    fetch(`${ROOT}height.bin`).then(async (r) => {
      if (!r.ok) throw new Error(`height.bin: ${r.status}`);
      return new Int16Array(await r.arrayBuffer());
    }),
    loadPixels(`${ROOT}lawn.png`, LAWN_SIZE),
  ]).then(([heights, { data }]) => ({ heights, lawn: Uint8Array.from({ length: LAWN_SIZE ** 2 }, (_, i) => data[i * 4]!) }));
  return loaded;
}

function mapOf(pixels: Uint8ClampedArray, size: number): THREE.DataTexture {
  const map = new THREE.DataTexture(new Uint8Array(pixels.buffer), size, size);
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

interface YardTextures {
  ground: GroundTextures;
  mask: THREE.Texture;
  packed: THREE.Texture;
}

const planOf = (): N => positionWorld.xz.sub(vec2(YARD.x, YARD.z)).div(YARD.size);

/** Farbe, Neigung und Höhe eines Materials an einer Stelle in Metern. */
function sample({ color, normal }: GroundTextures, { layer, size, color: paint, bump }: Matter, at: N, dx: N, dy: N) {
  const [p, px, py] = [at.div(size), crisp(dx.div(size)), crisp(dy.div(size))];
  const index = int(layerIndex(layer));
  const detail = (texture(normal, p) as N).depth(index).grad(px, py).rgb.toVar();
  return {
    color: (texture(color, p) as N).depth(index).grad(px, py).rgb.div(TEXTURE_MEAN).mul(vec(paint)).toVar() as N,
    bump: detail.xy.mul(2).sub(1).mul(bump).toVar() as N,
    height: detail.z,
  };
}

function landMaterial({ ground, mask, packed }: YardTextures): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  material.userData.soaked = true;
  const surface = Fn(() => {
    const at = positionWorld.xz.toVar();
    const dx = dFdx(at).toVar(), dy = dFdy(at).toVar();
    const plan = planOf().toVar();
    const share = (texture(mask, plan) as N).toVar();
    const tight = (texture(packed, plan) as N).r.toVar();
    const fine = (texture(ground.noise, at.div(1.1)) as N).toVar();
    const broad = (texture(ground.noise, at.div(13)) as N).toVar();
    const take = (matter: Matter) => sample(ground, matter, at, dx, dy);

    const lawn = take(MATTER.lawn);
    const color = lawn.color, bump = lawn.bump, height = lawn.height.toVar();
    /** Das höhere Material schiebt sich vor: Steine aus der Erde, Erde in den Rasen. */
    const over = (next: ReturnType<typeof sample>, amount: N, sharp: number) => {
      const t = smoothstep(float(0.5 - sharp), float(0.5 + sharp), amount.add(next.height.sub(height).mul(0.45).mul(amount.mul(amount.oneMinus()).mul(4)))).toVar();
      color.assign(mix(color, next.color, t));
      bump.assign(mix(bump, next.bump, t));
      height.assign(mix(height, next.height, t));
    };
    over(take(MATTER.soil), share.g, 0.16);
    const loose = take(MATTER.loose), firm = take(MATTER.packed);
    const press = smoothstep(0.3, 0.7, tight.add(firm.height.sub(loose.height).mul(0.35))).toVar();
    over({ color: mix(loose.color, firm.color, press), bump: mix(loose.bump, firm.bump, press), height: mix(loose.height, firm.height, press) }, share.a, 0.12);
    // Feinsplitt in der Spur: gerechnete Körner bleiben auch dicht vor der Kamera scharf
    const chips = aggregate(at, footprint(), [0.0125, 0.0075, 0.0048]);
    const gritty = share.a.mul(press.mul(0.75).add(0.25)).toVar();
    color.mulAssign(mix(float(1), chips.tone, gritty));
    bump.addAssign(vec2(chips.slope.x, chips.slope.y.negate()).mul(gritty).mul(0.9));
    // Ab etwa 5 m mittelt sich das Korn weg. Dort zeichnet dieselbe Textur in groß Nester, Rillen und helle Brocken.
    const far = smoothstep(2.5, 9, positionWorld.sub(cameraPosition).length()).mul(share.a).toVar();
    const nests = sample(ground, MATTER.loose, at.mul(0.153).add(3.7), dx.mul(0.153), dy.mul(0.153));
    const mottle = nests.color.g.div(MATTER.loose.color[1]).clamp(0.35, 1.8).toVar();
    color.mulAssign(mix(float(1), mottle.mul(0.75).add(0.22).mul(1), far));
    bump.addAssign(nests.bump.mul(far).mul(1.1));
    // Fugensand unter dem Pflaster
    const joint = (attribute('color', 'vec4') as N).r;
    color.assign(mix(color, vec(SAND).mul(fine.b.mul(0.6).add(0.7)).mul(broad.g.sub(0.5).mul(1.3).add(1)), joint));
    over(take(MATTER.moss), share.r.mul(0.95), 0.2);

    const tone = broad.r.sub(0.5).mul(0.24).add(fine.g.sub(0.5).mul(0.14)).add(1);
    const cavity = smoothstep(0, 0.4, height).mul(0.4).add(0.6);
    // Nasse und fleckige Stellen sind dunkler und glatter.
    const wet = share.b.mul(fine.b.mul(0.5).add(0.6)).clamp(0, 1).toVar();
    // Festgefahrene Spuren sind glatt, hell und staubig, der lose Kies daneben ist gröber und dunkler
    color.mulAssign(mix(float(1), mix(vec3(0.94, 0.92, 0.88), vec3(1.12, 1.1, 1.05), press), share.a));
    bump.mulAssign(mix(float(1), mix(float(1.15), float(0.55), press), share.a));
    color.mulAssign(tone.mul(cavity).mul(wet.mul(0.5).oneMinus()));
    return drench(color, mix(float(0.96), float(0.7), wet), bump, ground.noise);
  });
  const result = (surface as N)().toVar();
  const fade = smoothstep(18, 60, positionWorld.sub(cameraPosition).length()).oneMinus();
  material.colorNode = result.get('color').rgb;
  material.roughnessNode = result.get('color').a;
  const slope = result.get('bump').mul(fade);
  // Texturen liegen nach Osten und Süden, grün zeigt im Bild nach oben, also nach Norden.
  material.normalNode = transformNormalToView(normalWorldGeometry.add(vec3(slope.x, 0, slope.y.negate())).normalize());
  return material;
}

function pavingMaterial({ ground, mask }: YardTextures): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  material.userData.soaked = true;
  const surface = Fn(() => {
    // An den senkrechten Kanten läuft das Muster nach unten weiter.
    const world = positionWorld.xz.add(normalWorldGeometry.xz.mul(positionWorld.y)).toVar();
    const wx = dFdx(world).toVar(), wy = dFdy(world).toVar();
    const own = uv().toVar();
    const ox = dFdx(own).toVar(), oy = dFdy(own).toVar();
    // R Helligkeit, G Farbton, B frischer Bruch, A Verschattung
    const each = (attribute('color', 'vec4') as N).toVar();
    const share = (texture(mask, planOf()) as N).toVar();
    const fine = (texture(ground.noise, world.div(0.8)) as N).toVar();
    const spots = (texture(ground.noise, own.div(0.55)) as N).toVar();
    const broad = (texture(ground.noise, world.div(9)) as N).toVar();

    // Große Platten altern jede für sich, über das kleine Pflaster laufen die Flecken hinweg.
    const slab = each.g.lessThan(0.5).toVar() as N;
    const grain = sample(ground, MATTER.slab, own, ox, oy);
    const age = sample(ground, MATTER.slabAge, select(slab, own, world.mul(0.6)), select(slab, ox, wx.mul(0.6)), select(slab, oy, wy.mul(0.6)));
    const color = grain.color.mul(age.color.g.pow(0.55).clamp(0.5, 1.5)).toVar() as N;
    const bump = grain.bump.add(age.bump).toVar() as N;
    color.mulAssign(select(slab, vec(PALE), mix(vec3(0.82), vec(MAUVE), smoothstep(0.6, 0.72, each.g))));
    color.mulAssign(each.r.sub(0.5).mul(select(slab, 0.42, 0.95)).add(1).mul(fine.r.sub(0.5).mul(0.16).add(1)));
    color.mulAssign(select(slab, 1, broad.r.sub(0.5).mul(0.5).add(broad.g.sub(0.5).mul(0.3)).add(1)));
    // Über viele Steine hinweg: hell getretene, sandige Flächen neben dunklen, selten begangenen
    const trodden = smoothstep(0.36, 0.64, (texture(ground.noise, world.div(4.3).add(0.37)) as N).b.mul(0.7).add(broad.r.mul(0.3))).toVar();
    color.mulAssign(select(slab, vec3(1), mix(vec3(0.72, 0.72, 0.75), vec3(1.2, 1.16, 1.07), trodden)));
    // Zuschlag im Beton, auf dem kleinen Pflaster gröber zu sehen als auf den Platten
    const chips = aggregate(own, footprint(), [0.0075, 0.0045]);
    const shows = select(slab, float(0.45), float(0.85)).toVar();
    color.mulAssign(mix(float(1), chips.tone, shows));
    bump.addAssign(vec2(chips.slope.x, chips.slope.y.negate()).mul(shows).mul(0.8));
    // Flechten: kleine helle Flecken auf alten Platten
    const lichen = select(slab, smoothstep(0.7, 0.78, spots.a).mul(0.5), smoothstep(0.62, 0.82, fine.a).mul(0.22)).mul(smoothstep(0.45, 0.7, broad.b));
    color.assign(mix(color, vec3(0.42, 0.41, 0.34), lichen));
    color.assign(mix(color, vec(BROKEN).mul(spots.r.mul(0.5).add(0.7)), smoothstep(0.35, 0.8, each.b.add(spots.g.sub(0.5).mul(0.4))).mul(0.55)));

    const soil = sample(ground, MATTER.soil, world, wx, wy);
    const dirt = smoothstep(0.2, 0.85, share.g.add(soil.height.sub(0.5).mul(0.35))).toVar();
    color.assign(mix(color, soil.color.mul(1.35), dirt.mul(select(slab, 0.6, 0.22))));
    bump.assign(mix(bump, soil.bump, dirt.mul(0.3)));
    const stones = sample(ground, MATTER.loose, world, wx, wy);
    const grit = smoothstep(0.35, 0.6, share.a.add(stones.height.sub(0.5).mul(0.5))).toVar();
    color.assign(mix(color, stones.color, grit));
    bump.assign(mix(bump, stones.bump, grit));
    const moss = sample(ground, MATTER.moss, world, wx, wy);
    const green = smoothstep(0.4, 0.72, share.r.add(fine.b.sub(0.5).mul(0.35))).toVar();
    color.assign(mix(color, moss.color.mul(fine.g.add(0.5)), green.mul(0.92)));

    // Seitenflächen stecken im Fugendreck. Sauber leuchten sie in tiefer Sonne wie heller Mörtel
    const side = smoothstep(0.85, 0.35, normalWorldGeometry.y).toVar();
    color.assign(mix(color, mix(vec(SAND).mul(0.3), moss.color.mul(0.45), smoothstep(0.5, 0.75, broad.b)), side.mul(0.92)));
    const stain = share.b.mul(spots.b.mul(0.4).add(0.7)).clamp(0, 1).toVar();
    color.mulAssign(stain.mul(0.55).oneMinus().mul(each.a));
    // Jeder Stein ist verschieden abgetreten: glatte glänzen im Gegenlicht, raue bleiben stumpf.
    const worn = fract(each.r.mul(17.3).add(each.g.mul(5.1))).toVar();
    const polish = mix(float(0.92), float(0.8), worn.mul(worn)).add(fine.b.sub(0.5).mul(0.16));
    return drench(color, mix(mix(polish, float(0.5), stain), float(1), max(green, dirt)).clamp(0.4, 1), bump.mul(green.mul(0.4).oneMinus()).mul(worn.mul(-0.7).add(1.35)), ground.noise);
  });
  const result = (surface as N)().toVar();
  const fade = smoothstep(18, 60, positionWorld.sub(cameraPosition).length()).oneMinus();
  material.colorNode = result.get('color').rgb;
  material.roughnessNode = result.get('color').a;
  const slope = result.get('bump').mul(fade);
  material.normalNode = (normalMap as N)(vec3(slope.x.mul(0.5).add(0.5), slope.y.mul(-0.5).add(0.5), 1));
  return material;
}

/** Hängt den Hof ein und blendet ihn in der Ferne aus. */
export async function createYard(app: App, ground: GroundTextures): Promise<{ pieces: ReadonlyMap<string, Piece>; update(): void; dispose(): void }> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gravelSize = YARD.size * GRAVEL_PER_METER;
  const [{ scene }, mask, packed, scatter, gravel, levels] = await Promise.all([
    loader.loadAsync(`${ROOT}ground.glb`),
    // R Moos, G Erde, B dunkle Flecken, A Kies
    loadTexture('yard-mask', { repeat: false }),
    loadPixels(`${ROOT}ground-packed.webp`, PACKED_SIZE).then(({ data }) => mapOf(data, PACKED_SIZE)),
    createYardScatter(app, ground),
    loadPixels(`${ROOT}ground-gravel.webp`, gravelSize),
    fetch(`${ROOT}level.bin`).then(async (r) => {
      if (!r.ok) throw new Error(`level.bin: ${r.status}`);
      return new Int16Array(await r.arrayBuffer());
    }),
  ]);
  const isGravel = (x: number, z: number) => gravel.data[(Math.floor((z - YARD.z) * GRAVEL_PER_METER) * gravelSize + Math.floor((x - YARD.x) * GRAVEL_PER_METER)) * 4]! > 50;
  const pebbles = createPebbles(app, ground, mask, packed, levels, isGravel, MATTER.loose);
  const textures = { ground, mask, packed };
  const materials: Record<string, THREE.Material> = { 'yard-land': landMaterial(textures), 'yard-paving': pavingMaterial(textures) };
  const root = new THREE.Group();
  root.name = 'Hof Block 1';
  root.position.set(-592, 0, -510);
  root.add(scene);
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const material = materials[(child.material as THREE.Material).name];
    if (!material) throw new Error(`Unbekanntes Material im Hof: ${(child.material as THREE.Material).name}`);
    child.material = material;
    child.receiveShadow = true;
    child.castShadow = false;
  });
  app.scene.add(root);
  const center = new THREE.Vector3(YARD.x + YARD.size / 2, 0, YARD.z + YARD.size / 2);
  return {
    pieces: scatter.pieces,
    update() {
      root.visible = app.camera.position.distanceTo(center) < END;
      scatter.update();
      pebbles.update();
    },
    dispose() {
      app.scene.remove(root);
      scatter.dispose();
      pebbles.dispose();
      scene.traverse((child) => child instanceof THREE.Mesh && child.geometry.dispose());
      for (const material of Object.values(materials)) material.dispose();
      mask.dispose();
      packed.dispose();
    },
  };
}
