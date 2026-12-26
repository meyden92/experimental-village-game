import * as THREE from 'three/webgpu';
import { attribute, float, Fn, mix, normalize, normalLocal, positionLocal, sin, texture, time, transformNormalToView, uv, vec2, vec3 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { splitCutout } from '../core/cutout.ts';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { App, ShadowView } from '../core/app.ts';
import { catClearance } from '../cat/occlusion.ts';
import { groundTiles } from '../ground/index.ts';
import { groundTextures, type GroundTextures } from '../ground/textures.ts';
import { outsideMap } from '../props/field.ts';
import { still, windAt } from '../ground/wind.ts';
import layout from '../../tools/yard/plants/layout.json';

/**
 * Bäume und Sträucher rund um den Hof der 19a, aus Scans von Poly Haven oder daraus gewachsen.
 * Netze und Texturen machen tools/yard/plants/reduce.py und grow.py, die Standorte stehen in layout.json.
 */

const ROOT = `${import.meta.env.BASE_URL}yard/plants/`;
/** Bis zu diesen Entfernungen (m) stehen die feine und die mittlere Stufe. */
const RANGES = { tree: [36, 90], shrub: [14, 36] } as const;
/** Radius des Stamms am Boden, Anteil der Höhe */
const TRUNK = { ash: 0.018, lime: 0.02, spruce: 0.014 } as const;
/**
 * Stufe in einer Schattenkarte nach der Größe ihrer Bildpunkte (m). Lichte Laubkronen brauchen
 * die mittlere Stufe, sonst fällt kein Lichtspiel durch ihren Schatten.
 */
const shadeLevel = (species: Species, texel: number): number => (texel < 0.03 && (species === 'lime' || species === 'ash') ? 1 : 2);
/** Kacheln, in denen der Hof liegt */
const YARD_TILES = ['-3_-3', '-3_-2'];
/**
 * Laub in der Schattenkarte: so viele Mipmapstufen feiner lesen, ab dieser Deckung wirft es Schatten.
 * `missing`: Anteil der Zweige, die keinen werfen. Die grobe Stufe einer Fichte ist sonst eine Wand.
 */
const SHADE = { sharper: -2.5, cutoff: 0.55, missing: { ash: 0, lime: 0, bush: 0, spruce: 0.65, shrub: 0 } };
/** Ganz ausgeblendet hinter dieser Entfernung */
const END = 260;
/** Verschiebung der Mipmap-Stufe im Laub */
const SHARPER = -1;

/** Farbton je Art, multipliziert mit dem Foto, und Anteil des Lichts, das durch das Laub scheint */
const LOOK = {
  ash: { tint: [0.95, 1.08, 0.72], glow: 0.8, rough: 0.6, wind: 1 },
  lime: { tint: [1.02, 1.08, 0.62], glow: 0.75, rough: 0.55, wind: 1 },
  bush: { tint: [0.98, 1.06, 0.6], glow: 0.8, rough: 0.5, wind: 0.7 },
  spruce: { tint: [0.72, 0.9, 0.7], glow: 0.25, rough: 0.7, wind: 0.5 },
  shrub: { tint: [0.86, 0.98, 0.6], glow: 0.9, rough: 0.5, wind: 0.8 },
} as const;
type Species = keyof typeof LOOK;
/** Sträucher: ohne Stamm zum Klettern, früher in einer gröberen Stufe */
const low = (species: string): boolean => species === 'shrub' || species === 'bush';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

function image(name: string, color: boolean, repeat: boolean): Promise<THREE.Texture> {
  return new THREE.TextureLoader().loadAsync(`${ROOT}${name}.webp`).then((map) => {
    map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.flipY = false;
    map.anisotropy = 8;
    map.wrapS = map.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    return map;
  });
}

/** Der Stamm schwankt mit den Böen, das Laub zittert zusätzlich. */
function sway(ground: GroundTextures, strength: number, leaf: boolean): N {
  return Fn(() => {
    // G Zufallswert je Blatt, B Höhe in der Pflanze
    const extra = attribute('color', 'vec4') as N;
    // Die Pflanzen stehen schon in Weltmetern, das Netz selbst liegt am Nullpunkt.
    const world = positionLocal as N;
    const wind = windAt(ground, world.xz) as N;
    const bend = extra.b.mul(extra.b).mul(0.35 * strength);
    const shiver = leaf ? sin(time.mul(6).add(extra.g.mul(60))).mul(0.012 * strength).add(wind.x.mul(0.06 * strength)) : float(0);
    return still(positionLocal.add(vec3(wind.x.mul(bend).add(shiver), shiver.mul(0.7), wind.y.mul(bend).add(shiver.mul(0.5)))));
  })();
}

function leafMaterial(ground: GroundTextures, species: Species, color: THREE.Texture, normal: THREE.Texture): THREE.NodeMaterial {
  const { tint, glow, rough, wind } = LOOK[species];
  const material = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, metalness: 0, roughness: rough });
  material.name = `Hof ${species} Laub`;
  const extra = attribute('color', 'vec4') as N;
  // Schärfere Mipmaps: Einzelne Blätter und Lücken sollen auch aus 20 m noch zu sehen sein.
  const sample = (texture(color, uv()) as N).bias(SHARPER).toVar();
  const each = extra.g.toVarying('vYardLeaf') as N;
  const hue = vec3(each.mul(0.16).add(0.92), each.mul(0.08).add(0.96), float(1.05).sub(each.mul(0.14)));
  const paint = sample.rgb.mul(vec3(...tint)).mul(hue).toVar();
  // Das Innere der Krone ist dunkler, aber nie schwarz: Licht scheint durch die Blätter.
  const open = extra.r.toVarying('vYardOpen') as N;
  material.colorNode = paint.mul(mix(0.5, 1, open));
  material.aoNode = mix(0.28, 1, open);
  const relief = (texture(normal, uv()) as N).bias(SHARPER).xy.mul(2).sub(1);
  const base = normalize((normalLocal as N).toVarying('vYardNormal')) as N;
  material.normalNode = transformNormalToView(normalize(base.add(vec3(relief.x, relief.y, relief.x.sub(relief.y).mul(0.6)))));
  material.thicknessColorNode = paint.mul(vec3(1.25, 1.2, 0.5)).mul(glow).mul(mix(0.35, 1, open));
  material.thicknessDistortionNode = float(0.35);
  material.thicknessAmbientNode = float(0.12);
  material.thicknessAttenuationNode = float(0.7);
  material.thicknessPowerNode = float(2.2);
  material.thicknessScaleNode = float(1.8);
  // Nur wenig Ausgleich für kleine Mipmaps, sonst schließen sich die Lücken und die Krone wirkt wie geknetet.
  const coarse = (uv() as N).fwidth().length().mul(1448).max(1).log2();
  material.maskNode = sample.a.mul(coarse.mul(0.015).add(1)).greaterThan(0.45).and(catClearance());
  material.maskShadowNode = sample.a.greaterThan(0.4);
  material.positionNode = sway(ground, wind, true);
  return material;
}

function woodMaterial(ground: GroundTextures, species: Species, color: THREE.Texture, normal: THREE.Texture): THREE.NodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ map: color, normalMap: normal, roughness: 0.92, metalness: 0 });
  material.name = `Hof ${species} Holz`;
  const extra = attribute('color', 'vec4') as N;
  const moss = extra.b.oneMinus().pow(14).mul(0.35);
  material.colorNode = mix((texture(color, uv()) as N).rgb.mul(vec2(1, 0.95).xyy), vec3(0.05, 0.065, 0.02), moss).mul(mix(0.55, 1, extra.r));
  material.positionNode = sway(ground, LOOK[species].wind, false);
  material.maskNode = catClearance();
  return material;
}

interface Part {
  /** Lage im Modell, hebt die Quantisierung der Geometrie auf */
  matrix: THREE.Matrix4;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  shade: THREE.Material;
  /** Laub: stanzt vorab die Tiefe aus */
  depth?: THREE.Material;
}

interface Kind {
  /** Netze je Fassung und Stufe, fein zuerst */
  parts: Map<string, Part[]>;
  heights: number[];
  materials: THREE.Material[];
  maps: THREE.Texture[];
}

/** Zeichnet nichts, wirft nur Schatten. */
function shadeMaterial(ground: GroundTextures, species: Species, leaf: THREE.Texture | null): THREE.NodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  material.name = `Hof ${species} Schatten`;
  // In groben Mipmaps verschwimmt das Laub zu einer geschlossenen Fläche und kein Lichtfleck fällt mehr durch die Krone.
  if (leaf) material.maskShadowNode = (texture(leaf, uv()) as N).bias(float(SHADE.sharper)).a.greaterThan(SHADE.cutoff)
    .and((attribute('color', 'vec4') as N).g.toVarying('vShadeLeaf').greaterThan(SHADE.missing[species]));
  material.positionNode = sway(ground, LOOK[species].wind, leaf !== null);
  return material;
}

/** Alle Pflanzen einer Fassung in einer Stufe, ein Zeichenaufruf je Netz. */
class Batch {
  readonly meshes: THREE.InstancedMesh[];
  private readonly parts: Part[];
  private count = 0;

  /** `layer`: Ebene der Schattenkarte, 0 für das Bild */
  constructor(parts: Part[], capacity: number, layer: number) {
    const shadows = layer !== 0;
    this.parts = shadows ? parts : parts.flatMap((part) => (part.depth ? [part, { ...part, material: part.depth }] : [part]));
    this.meshes = this.parts.map(({ geometry, material, shade }) => {
      const mesh = new THREE.InstancedMesh(geometry, shadows ? shade : material, capacity);
      mesh.castShadow = shadows;
      mesh.receiveShadow = !shadows;
      mesh.frustumCulled = false;
      mesh.layers.set(layer);
      return mesh;
    });
  }

  begin(): void {
    this.count = 0;
  }

  add(matrix: THREE.Matrix4): void {
    this.meshes.forEach((mesh, i) => mesh.setMatrixAt(this.count, placed.multiplyMatrices(matrix, this.parts[i]!.matrix)));
    this.count++;
  }

  end(): void {
    for (const mesh of this.meshes) {
      mesh.count = this.count;
      mesh.visible = this.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

async function loadKind(ground: GroundTextures, loader: GLTFLoader, species: Species): Promise<Kind> {
  const { scene } = await loader.loadAsync(`${ROOT}${species}.glb`);
  scene.updateMatrixWorld(true);
  const kind: Kind = { parts: new Map(), heights: [], materials: [], maps: [] };
  const byPart = new Map<string, Promise<Pick<Part, 'material' | 'shade' | 'depth'>>>();
  const materialOf = (part: string): Promise<Pick<Part, 'material' | 'shade' | 'depth'>> => {
    let made = byPart.get(part);
    if (!made) {
      const leaf = part === 'leaf';
      made = Promise.all([image(`${species}_${part}_c`, true, !leaf), image(`${species}_${part}_n`, false, !leaf)]).then(([color, normal]) => {
        kind.maps.push(color, normal);
        const material = leaf ? leafMaterial(ground, species, color, normal) : woodMaterial(ground, species, color, normal);
        const shade = shadeMaterial(ground, species, leaf ? color : null);
        const depth = leaf && new URLSearchParams(location.search).has('vorab') ? splitCutout(material) : undefined;
        kind.materials.push(material, shade, ...(depth ? [depth] : []));
        return { material, shade, ...(depth && { depth }) };
      });
      byPart.set(part, made);
    }
    return made;
  };
  const jobs: Promise<void>[] = [];
  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const [, variant, level, part] = /^v(\d+)_l(\d+)_(\w+?)$/.exec(node.name) ?? [];
    if (!variant || !level || !part) throw new Error(`Unbekanntes Netz in ${species}.glb: ${node.name}`);
    const geometry = node.geometry as THREE.BufferGeometry;
    if (part === 'leaf' && level === '0') {
      geometry.computeBoundingBox();
      kind.heights[Number(variant)] = geometry.boundingBox!.clone().applyMatrix4(node.matrixWorld).max.y;
    }
    const matrix = node.matrixWorld.clone();
    jobs.push(materialOf(part).then((looks) => {
      const key = `${variant}/${level}`;
      const list = kind.parts.get(key) ?? [];
      list.push({ geometry, matrix, ...looks });
      kind.parts.set(key, list);
    }));
  });
  await Promise.all(jobs);
  return kind;
}

const frustum = new THREE.Frustum();
const projection = new THREE.Matrix4();
const placed = new THREE.Matrix4();

export async function createYardPlants(app: App): Promise<{ update(): void; dispose(): void }> {
  const ground = await groundTextures();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const names = [...new Set(layout.map((p) => p.species))] as Species[];
  const kinds = new Map(await Promise.all(names.map(async (name) => [name, await loadKind(ground, loader, name)] as const)));
  const root = new THREE.Group();
  root.name = 'Gehölze am Hof';

  interface Form { species: Species; parts: Part[][]; capacity: number; levels: Batch[]; shades: Map<number, Batch> }
  const forms = new Map<string, Form>();
  const plants = layout.map(({ species, variant, x, z, h, wide, yaw }, id) => {
    const key = `${species}/${variant}`;
    const kind = kinds.get(species as Species)!;
    if (!forms.has(key)) {
      const capacity = layout.filter((p) => p.species === species && p.variant === variant).length;
      const parts = [0, 1, 2].map((level) => kind.parts.get(`${variant}/${level}`)!);
      forms.set(key, { species: species as Species, parts, capacity, levels: parts.map((p) => new Batch(p, capacity, 0)), shades: new Map() });
    }
    const size = h / kind.heights[variant]!;
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(size * wide, size, size * wide),
    );
    // Die Kugel umschließt die ganze Krone, auch schief stehende Äste.
    return { id, x, z, h, matrix, sphere: new THREE.Sphere(new THREE.Vector3(x, 0, z), h), form: forms.get(key)!, ranges: low(species) ? RANGES.shrub : RANGES.tree };
  });
  const batches = [...forms.values()].flatMap(({ levels }) => levels);
  for (const batch of batches) root.add(...batch.meshes);
  app.scene.add(root);

  const trunk = new THREE.CylinderGeometry(0.5, 1, 1, 8, 1).translate(0, 0.5, 0);
  const solids = layout.flatMap(({ species, x, z, h }, i) => (low(species) ? [] : [{ id: `hofbaum:${i}`, x, z, h, thick: h * TRUNK[species as keyof typeof TRUNK] }]));
  const trunks = solids.map(({ thick, h }) => trunk.clone().scale(thick, h * 0.5, thick));

  let settled = false;
  /** Je Schattenkarte, welche Pflanzen zuletzt darin standen */
  const shaded = new Map<number, string>();
  /** Jede Karte bekommt nur die Pflanzen, die in ihren Ausschnitt fallen. */
  const shade = (shadows: readonly ShadowView[]): void => {
    if (!root.visible) return;
    for (const view of shadows) {
      const inside = plants.filter(({ sphere: { center, radius } }) => !outsideMap(view, center.x, center.y, center.z, radius));
      const key = `${settled} ${inside.map((p) => p.id).join()}`;
      if (shaded.get(view.layer) === key) continue;
      shaded.set(view.layer, key);
      for (const form of forms.values()) {
        let batch = form.shades.get(view.layer);
        if (!batch) {
          form.shades.set(view.layer, (batch = new Batch(form.parts[shadeLevel(form.species, view.texel)]!, form.capacity, view.layer)));
          root.add(...batch.meshes);
        }
        batch.begin();
        for (const plant of inside) if (plant.form === form) batch.add(plant.matrix);
        batch.end();
      }
    }
  };
  app.beforeDraw.add(shade);
  return {
    update() {
      const { position } = app.camera;
      root.visible = Math.hypot(position.x + 595, position.z + 505) < END;
      if (!root.visible) return;
      if (!settled) {
        // Die Höhe des Hofs steht erst fest, wenn der Boden seiner beiden Kacheln gerechnet ist.
        const ground = app.world && groundTiles(app.world);
        settled = ground != null && YARD_TILES.every((id) => ground.peek(id) !== null);
        for (const plant of plants) {
          const y = app.ground.heightAt(plant.x, plant.z) - 0.05;
          plant.matrix.elements[13] = y;
          plant.sphere.center.y = y + plant.h * 0.5;
        }
        if (settled) {
          solids.forEach(({ id, x, z }, i) => app.colliders.add(id, trunks[i]!, {
            matrix: new THREE.Matrix4().makeTranslation(x, app.ground.heightAt(x, z) - 0.1, z), climbable: true, blocksCamera: false,
          }));
        }
      }
      app.camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(app.camera.projectionMatrix, app.camera.matrixWorldInverse), app.camera.coordinateSystem, app.camera.reversedDepth);
      for (const batch of batches) batch.begin();
      for (const { x, z, matrix, sphere, form, ranges } of plants) {
        const distance = Math.hypot(x - position.x, z - position.z);
        if (frustum.intersectsSphere(sphere)) form.levels[distance < ranges[0] ? 0 : distance < ranges[1] ? 1 : 2]!.add(matrix);
      }
      for (const batch of batches) batch.end();
    },
    dispose() {
      app.beforeDraw.delete(shade);
      app.scene.remove(root);
      for (const { id } of solids) app.colliders.remove(id);
      for (const { levels, shades } of forms.values()) for (const batch of [...levels, ...shades.values()]) for (const mesh of batch.meshes) mesh.dispose();
      for (const kind of kinds.values()) {
        for (const list of kind.parts.values()) for (const { geometry } of list) geometry.dispose();
        for (const thing of [...kind.materials, ...kind.maps]) thing.dispose();
      }
    },
  };
}
