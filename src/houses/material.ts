import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, float, Fn, hash, mix, mx_noise_float, normalMap, normalWorldGeometry, positionWorld, select, sin, smoothstep,
  texture, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { KIND, LAYER_COUNT, TILES_PER_LAYER } from './layers.ts';

/** Ein Material für alle Häuser. Ebene, Farbe und Art stehen in den Ecken. */

const SIZE = 1024;
/** mittlere lineare Helligkeit jeder Texturebene, siehe tools/houses/textures.py */
const LAYER_MEAN = 0.35;
const ANISOTROPY = 8;
/** Leuchtdichte weißer Flächen im Schatten; hält Vorhänge und Zimmer im Verhältnis zur Umgebung. */
const INTERIOR_LIGHT = 0.42;
const GLASS_REFLECTANCE = 0.12;
const RENDER_RELIEF = 1.7;
/** Verwitterung am Putz: Spritzwasser, Regenläufer, Schmutz unter Fensterbänken */
const SPLASH = 0.26;
const STREAKS = 0.1;
const STAIN = 0.42;

export interface HouseMaterial {
  material: THREE.MeshStandardNodeMaterial;
  /** Helligkeit der Zimmer, vom Licht abhängig */
  interior: { value: number };
  dispose(): void;
}

async function loadLayers(url: string, colorSpace: THREE.ColorSpace): Promise<THREE.DataArrayTexture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const data = new Uint8Array(SIZE * SIZE * 4 * LAYER_COUNT);
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < LAYER_COUNT; i++) {
    context.drawImage(bitmap, 0, -i * SIZE);
    data.set(context.getImageData(0, 0, SIZE, SIZE).data, i * SIZE * SIZE * 4);
  }
  bitmap.close();
  const map = new THREE.DataArrayTexture(data, SIZE, SIZE, LAYER_COUNT);
  map.colorSpace = colorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = ANISOTROPY;
  map.needsUpdate = true;
  return map;
}

export async function createHouseMaterial(base: string): Promise<HouseMaterial> {
  const [albedo, surface] = await Promise.all([
    loadLayers(`${base}albedo.webp`, THREE.SRGBColorSpace),
    loadLayers(`${base}surface.jpg`, THREE.NoColorSpace),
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

  const p = positionWorld;
  const broad = mx_noise_float(p.mul(0.35));
  const fine = mx_noise_float(p.mul(vec3(2.3, 0.5, 2.3)));

  // Putz: Wolken, Regenläufer, Spritzwasser am Sockel
  const height = at.y.mul(1.2);
  const drops = mx_noise_float(p.mul(9));
  const splash = smoothstep(1.05, 0.2, height.add(fine.mul(0.35)).add(drops.mul(0.22))).mul(SPLASH);
  const streaks = smoothstep(0.1, 0.8, fine.add(broad.mul(0.4))).mul(STREAKS);
  // Unter Fensterbänken läuft Schmutz herunter, siehe stains() in house.ts.
  const run = mx_noise_float(p.mul(vec3(26, 1.6, 26))).mul(0.5).add(0.6).clamp(0, 1);
  const stain = metal.mul(run).mul(STAIN);
  const weathered = float(1).add(broad.mul(0.05)).sub(streaks).sub(splash).sub(stain);
  const dirt = mix(vec3(1), vec3(0.94, 0.9, 0.82), splash.mul(3).add(streaks).add(stain.mul(2)).clamp(0, 1));

  // Dach: jeder Ziegel etwas anders, Flechten und dunkle Bahnen
  const tile = at.mul(TILES_PER_LAYER).floor();
  const seed = hash(tile.x.add(tile.y.mul(157.31)).add(4096));
  const moss = smoothstep(0.1, 0.75, mx_noise_float(p.mul(1.7)).add(broad.mul(0.6)));
  const roofTone = seed.sub(0.5).mul(0.24).add(1).add(broad.mul(0.12));
  const lichen = mix(vec3(1), vec3(0.82, 0.86, 0.72), moss.mul(0.55));

  const plain = base3.div(LAYER_MEAN).mul(tint);
  const aged = select(isRender, dirt.mul(weathered), select(isRoof, lichen.mul(roofTone), vec3(1)));
  const contact = mix(float(1), ao, 0.55);
  const color = select(isGlass, vec3(GLASS_REFLECTANCE), plain.mul(aged).mul(contact)).clamp(0, 1);

  const xy = detail.xy.mul(2).sub(1).mul(select(isRender, float(RENDER_RELIEF), float(1)));
  const z = xy.dot(xy).oneMinus().max(0.05).sqrt();
  const bump = select(isGlass, vec3(0.5, 0.5, 1), vec3(xy, z).mul(0.5).add(0.5));

  const material = new THREE.MeshStandardNodeMaterial();
  material.colorNode = vec4(color, 1);
  material.normalNode = normalMap(bump);
  material.roughnessNode = select(isGlass, select(kind.equal(KIND.frosted), float(0.35), float(0.04)), detail.z.add(rough).clamp(0.05, 1));
  material.metalnessNode = select(isGlass, float(1), select(isRender, float(0), metal));
  material.aoNode = ao;

  // Zimmer hinter dem Glas: Der Blickstrahl läuft in einen gedachten Raum mit Vorhang.
  const room = Fn(() => {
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
    const t = tx.min(ty).min(long);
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
  });
  const frosted = vec3(0.3, 0.33, 0.33).mul(hash(at.mul(180).floor().dot(vec2(1, 91))).mul(0.25).add(0.75));
  const sky = vec3(0.03, 0.035, 0.04);
  const behind = select(kind.equal(KIND.glass), room(), select(kind.equal(KIND.frosted), frosted, sky));
  material.emissiveNode = select(isGlass, behind.mul(interior), select(isLamp, vec3(0.25, 0.22, 0.16).mul(interior), vec3(0)));

  return {
    material,
    interior,
    dispose() {
      material.dispose();
      albedo.dispose();
      surface.dispose();
    },
  };
}
