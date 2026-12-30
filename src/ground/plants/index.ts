import { standing } from '../../core/standing.ts';
import * as THREE from 'three/webgpu';
import { sampleTerrain } from '../../world/terrain.ts';
import type { FarView } from '../../world/far-view.ts';
import type { App, ShadowView } from '../../core/app.ts';
import type { CellPart, LayerFactory, Solid } from '../../world/layer.ts';
import { outsideMap } from '../../props/field.ts';
import { loadTexture } from '../../core/textures.ts';
import { groundTextures } from '../textures.ts';
import { trunkSolid } from '../../yard/trunk.ts';
import { bakeFarAtlas, type FarAtlas } from './far-atlas.ts';
import { groupStock, type GroupedStock } from './groups.ts';
import { BLEND, eye, farMaterial, forestMaterial, frame, glossy, isGlossy, leafBuild, leafMaterial, PLANT_RANGE, sun, traitsOf, woodBuild, woodMaterial, type PlantTextures, type Traits } from './materials.ts';
import { quality } from '../../core/quality.ts';
import type { PlantOrder } from './plants.worker.ts';
import { FORMS, FORMS_OF, HEDGE_PIECE, MIDDLE_CARDS, NEAR_FINER, type PlantLevel, type PlantMesh, type Species } from './shape.ts';
import { plantTrees, stockOf, STRIDE } from './stock.ts';

/**
 * Bäume, Sträucher und Hecken aller geladenen Kacheln, je Wuchsform und Stufe ein Zeichenaufruf.
 * Das Bild und jede Schattenkarte haben eigene Listen und zeichnen nur, was dort vorkommt.
 */

/** Dahinter übernimmt die Fernsicht des Streamings. */
const END = 700;
/** So weit (m) lassen sich Stämme anfassen und erklettern. */
const SOLID = 60;
/** Der Bestand der Ferne wird neu verteilt, wenn sich die Kamera so weit bewegt hat. */
const FAR_STEP = 3;
/** In Schattenkarten mit gröberen Bildpunkten (m) sieht man die Wuchsform nicht, dort genügt die Grundform. */
const FORM_TEXEL = 0.05;

/** Grundform zu jeder Form */
const plain = FORMS.map(({ species }) => FORMS_OF[species][0]!);

const isHedge = (species: Species): boolean => species.crown === 'box';

type Part = [THREE.InstancedBufferGeometry, THREE.Material];
/** Was jede Liste für sich hat */
const OWN = ['place', 'form', 'kind'];

/** Netze einer Stufe, die sich die Liste der Standorte teilen. */
class Batch {
  readonly meshes: THREE.Mesh[] = [];
  private capacity = 0;
  private count = 0;
  private place!: THREE.InstancedBufferAttribute;
  private form!: THREE.InstancedBufferAttribute;
  private kind: THREE.InstancedBufferAttribute | null = null;
  private readonly parts: Part[];
  /** Fehlt bei den Bildern der Ferne, dort steht je Pflanze ihre Form in `kind`. */
  private readonly traits: Traits | null;

  /** `layer`: Ebene der Schattenkarte, 0 für das Bild */
  constructor(parts: Part[], capacity: number, layer: number, traits: Traits | null) {
    this.parts = parts;
    this.traits = traits;
    for (const [geometry, material] of parts) {
      const mesh = new THREE.Mesh(geometry, material);
      if (traits) mesh.userData['traits'] = traits;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = layer !== 0;
      mesh.receiveShadow = layer === 0;
      mesh.layers.set(layer);
      this.meshes.push(mesh);
    }
    this.grow(capacity);
  }

  begin(): void {
    this.count = 0;
  }

  /** `range` ersetzt die Reichweite der Stufen, nach der das Material ein- und ausblendet. */
  add(stock: Float32Array, i: number, range = stock[i + 7]!): void {
    if (this.count === this.capacity) this.grow(this.capacity * 2);
    this.place.array.set(stock.subarray(i, i + 4), this.count * 4);
    this.form.array.set(stock.subarray(i + 4, i + 8), this.count * 4);
    this.form.array[this.count * 4 + 3] = range;
    if (this.kind) this.kind.array[this.count] = stock[i + 8]!;
    this.count++;
  }

  /** Dieselben Netze mit eigener Liste für eine Schattenkarte */
  forMap(layer: number): Batch {
    return new Batch(this.parts, 32, layer, this.traits);
  }

  end(): void {
    for (const mesh of this.meshes) {
      (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.count;
      mesh.visible = this.count > 0;
    }
    for (const attribute of [this.place, this.form, this.kind]) {
      if (!attribute || this.count === 0) continue;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { geometry, material } of this.meshes) {
      geometry.dispose();
      (material as THREE.Material).dispose();
    }
  }

  private grow(capacity: number): void {
    const make = (size: number, old?: THREE.InstancedBufferAttribute | null) => {
      const array = new Float32Array(capacity * size);
      if (old) array.set(old.array as Float32Array);
      return new THREE.InstancedBufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage);
    };
    this.place = make(4, this.place);
    this.form = make(4, this.form);
    if (!this.traits) this.kind = make(1, this.kind);
    this.capacity = capacity;
    for (const mesh of this.meshes) {
      // Neue Puffergröße heißt neue Geometrie; die alte gibt ihre Grafikpuffer frei.
      const old = mesh.geometry;
      const next = new THREE.InstancedBufferGeometry();
      next.instanceCount = this.count;
      next.setIndex(old.index);
      for (const [name, attribute] of Object.entries(old.attributes)) next.setAttribute(name, attribute);
      next.setAttribute('place', this.place);
      next.setAttribute('form', this.form);
      if (this.kind) next.setAttribute('kind', this.kind);
      if (old.attributes.place) {
        // Die Ecken gehören allen Listen dieser Stufe und bleiben.
        old.setIndex(null);
        for (const name of Object.keys(old.attributes)) if (!OWN.includes(name)) old.deleteAttribute(name);
        old.dispose();
      }
      mesh.geometry = next;
    }
  }
}

function instanced(mesh: PlantMesh): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  fill(geometry, mesh);
  return geometry;
}
function fill(geometry: THREE.BufferGeometry, { position, normal, uv, extra, index }: PlantMesh): THREE.BufferGeometry {
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('extra', new THREE.BufferAttribute(extra, 4));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

let shapes: Promise<PlantLevel[][]> | null = null;
/** Die Netze aller Formen, einmal gerechnet für Bild und Stoß */
const buildAll = (): Promise<PlantLevel[][]> => (shapes ??= compute());

function compute(): Promise<PlantLevel[][]> {
  const worker = new Worker(new URL('./plants.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<PlantLevel[][]>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<PlantLevel[][]>) => resolve(data);
    worker.onerror = (event) => reject(new Error(`Pflanzen: ${event.message}`));
    const order: PlantOrder = {
      url: new URL(`${import.meta.env.BASE_URL}ground/plants.bin`, location.href).href,
      finer: { mac: NEAR_FINER, hoch: 1.8, max: 2.4 }[quality.name],
      middle: { mac: MIDDLE_CARDS, hoch: 4000, max: 7000 }[quality.name],
    };
    worker.postMessage(order);
  }).finally(() => worker.terminate());
}

class Plants {
  private readonly app: App;
  private readonly group = new THREE.Group();
  private readonly stock = new Map<string, GroupedStock>();
  /** Je Form: nah, mittel und bei Hecken auch fern */
  private readonly near: Batch[][];
  private readonly far: Batch;
  private readonly atlas: FarAtlas;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly farAt = new THREE.Vector2(Infinity, Infinity);
  /** Umkreis je Form bei Maßstab 1: halbe Höhe, Weite, halbe Länge */
  private readonly extents = FORMS.map(({ shape }) => {
    const { height, radius } = shape;
    return { height: height * 1.06, radius: radius * 1.5, half: isHedge(shape) ? HEDGE_PIECE / 2 : 0 };
  });
  private readonly maps = new Map<number, { near: Batch[][]; far: Batch }>();
  private light: THREE.Object3D | null = null;

  constructor(app: App, ground: Awaited<ReturnType<typeof groundTextures>>, maps: PlantTextures, plants: PlantLevel[][]) {
    this.app = app;
    this.group.name = 'Pflanzen';
    standing(this.group);
    this.atlas = bakeFarAtlas(app.renderer, maps, plants, (mesh) => fill(new THREE.BufferGeometry(), mesh));
    // Arten gleicher Bauart teilen sich die Materialien, sonst entstünden neue Shader.
    const shared = new Map<string, THREE.NodeMaterial>();
    const once = (key: string, make: () => THREE.NodeMaterial) => shared.get(key) ?? shared.set(key, make()).get(key)!;
    this.near = FORMS.map(({ species: name, shape }, i) => {
      const hedge = isHedge(shape);
      const traits = traitsOf(name);
      const stages = hedge ? [0, 1, 2] : [0, 1];
      return stages.map((stage) => {
        const { leaves, wood } = plants[i]![stage]!;
        const build = leafBuild(name, stage);
        const plain = once(build, () => leafMaterial(ground, maps, name, stage, stage === 2));
        const parts: Part[] = [[instanced(leaves), isGlossy(name) ? once(`${build} glänzend`, () => glossy(plain)) : plain]];
        if (wood) parts.push([instanced(wood), once(woodBuild(name, stage), () => woodMaterial(ground, maps, name, stage))]);
        return new Batch(parts, hedge ? 128 : 32, 0, traits);
      });
    });
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const card = new THREE.InstancedBufferGeometry();
    card.setIndex(quad.index);
    for (const [name, attribute] of Object.entries(quad.attributes)) card.setAttribute(name, attribute);
    this.far = new Batch([[card, farMaterial(ground, this.atlas.color, this.atlas.normal, this.atlas.frames)]], 4096, 0, null);
    for (const batch of [...this.near.flat(), this.far]) this.group.add(...batch.meshes);
    app.scene.add(this.group);
  }

  add(id: string, stock: Float32Array): void {
    this.stock.set(id, groupStock(stock, this.extents));
    this.farAt.set(Infinity, Infinity);
  }
  remove(id: string): void {
    this.stock.delete(id);
    this.farAt.set(Infinity, Infinity);
  }

  /** Gibt den Bäumen der Fernsicht dieselben Bilder wie den eigenen. */
  dress(far: FarView): void {
    const { color, normal } = this.atlas;
    far.dressTrees(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), (hide) => forestMaterial(color, normal, hide));
  }

  update(): void {
    const { camera } = this.app;
    camera.updateMatrixWorld();
    eye.value.copy(camera.position);
    frame.value = (frame.value + 1) % 64;
    this.followSun();
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth);
    const { x: ex, y: ey, z: ez } = camera.position;
    const farMoved = Math.hypot(this.farAt.x - ex, this.farAt.y - ez) > FAR_STEP;
    for (const batch of this.near.flat()) batch.begin();
    if (farMoved) this.far.begin();
    const middleEnd = PLANT_RANGE.middle;
    const { hiding } = this.app;
    for (const { stock, spheres, groups } of this.stock.values()) {
      for (const group of groups) {
        const inView = this.sees(group.x, group.y, group.z, group.radius) && !hiding?.sphere(group.x, group.y, group.z, group.radius);
        if (!inView && !farMoved) continue;
        for (let i = group.from; i < group.to; i += STRIDE) {
          const x = stock[i]!, y = stock[i + 1]!, z = stock[i + 2]!, range = stock[i + 7]!;
          const flat = Math.hypot(x - ex, z - ez);
          const away = Math.hypot(flat, y - ey) / range;
          const stages = this.near[stock[i + 8]!]!;
          const farStage = stages.length < 3;
          if (farStage && farMoved && away > middleEnd * (1 - BLEND) - FAR_STEP / range - 1) this.far.add(stock, i);
          if (!inView || (away > middleEnd && farStage)) continue;
          const s = (i / STRIDE) * 4;
          if (!this.sees(spheres[s]!, spheres[s + 1]!, spheres[s + 2]!, spheres[s + 3]!)) continue;
          if (hiding?.sphere(spheres[s]!, spheres[s + 1]!, spheres[s + 2]!, spheres[s + 3]!)) continue;
          if (away < PLANT_RANGE.near) stages[0]!.add(stock, i);
          if (away > PLANT_RANGE.near * (1 - BLEND) && away < middleEnd) stages[1]!.add(stock, i);
          if (!farStage && away > middleEnd * (1 - BLEND)) stages[2]!.add(stock, i);
        }
      }
    }
    for (const batch of this.near.flat()) batch.end();
    if (farMoved) {
      this.far.end();
      this.farAt.set(ex, ez);
    }
  }

  /** Jede Schattenkarte, die jetzt entsteht, bekommt nur die Pflanzen in ihrem Ausschnitt. */
  shade(shadows: readonly ShadowView[]): void {
    for (const shadow of shadows) if (shadow.due && !shadow.solid) this.fill(shadow);
  }

  private fill(shadow: ShadowView): void {
    let map = this.maps.get(shadow.layer);
    if (!map) {
      map = { near: this.near.map((stages) => stages.map((batch) => batch.forMap(shadow.layer))), far: this.far.forMap(shadow.layer) };
      this.maps.set(shadow.layer, map);
      for (const batch of [...map.near.flat(), map.far]) this.group.add(...batch.meshes);
    }
    const all = [...map.near.flat(), map.far];
    for (const batch of all) batch.begin();
    const { near, middle } = PLANT_RANGE;
    const shaped = shadow.texel < FORM_TEXEL;
    const fine = shaped && quality.shadows.fine;
    const { x: ex, y: ey, z: ez } = this.app.camera.position;
    for (const { stock, spheres, groups } of this.stock.values()) {
      for (const group of groups) {
        if (outsideMap(shadow, group.x, group.y, group.z, group.radius)) continue;
        for (let i = group.from; i < group.to; i += STRIDE) {
          const s = (i / STRIDE) * 4;
          if (outsideMap(shadow, spheres[s]!, spheres[s + 1]!, spheres[s + 2]!, spheres[s + 3]!)) continue;
          const range = stock[i + 7]!;
          const distance = Math.hypot(stock[i]! - ex, stock[i + 1]! - ey, stock[i + 2]! - ez);
          const away = distance / range;
          const stages = map.near[stock[i + 8]!]!;
          const last = stages[2] ?? map.far;
          if (away > middle * (1 - BLEND)) last.add(stock, i);
          if (away >= middle) continue;
          if (!fine && away < near) {
            // So liegt die Pflanze für das Material mitten in der mittleren Stufe. Die Grundform spart Aufrufe.
            (shaped ? stages : map.near[plain[stock[i + 8]!]!]!)[1]!.add(stock, i, (distance * 2) / (near + middle));
            continue;
          }
          if (away < near) stages[0]!.add(stock, i);
          if (away > near * (1 - BLEND)) stages[1]!.add(stock, i);
        }
      }
    }
    for (const batch of all) batch.end();
  }

  private sees(x: number, y: number, z: number, radius: number): boolean {
    this.sphere.center.set(x, y, z);
    this.sphere.radius = radius;
    return this.frustum.intersectsSphere(this.sphere) || (this.app.mirrored?.intersectsSphere(this.sphere) ?? false);
  }

  dispose(): void {
    this.app.scene.remove(this.group);
    for (const { near, far } of this.maps.values()) for (const batch of [...near.flat(), far]) batch.dispose();
    for (const batch of [...this.near.flat(), this.far]) batch.dispose();
    this.atlas.dispose();
  }

  private followSun(): void {
    if (!this.light?.parent) {
      this.light = null;
      this.app.scene.traverse((o) => {
        if (o.castShadow && (o as THREE.Light).isLight) this.light ??= o;
      });
    }
    if (!this.light) return;
    const target = (this.light as THREE.DirectionalLight).target;
    sun.value.copy(this.light.position);
    if (target) sun.value.sub(target.position);
    sun.value.normalize();
  }
}

export const plants: LayerFactory = async (app, world) => {
  const [ground, all, leafColor, leafNormal, barkColor, barkNormal] = await Promise.all([
    groundTextures(),
    buildAll(),
    loadTexture('leaves-color'),
    loadTexture('leaves-normal'),
    loadTexture('bark-color'),
    loadTexture('bark-normal'),
  ]);
  const maps = { leafColor, leafNormal, barkColor, barkNormal };
  const system = new Plants(app, ground, maps, all);
  if (world.far) system.dress(world.far);
  await app.add(() => ({ update: () => system.update() }));
  const shade = (shadows: readonly ShadowView[]) => system.shade(shadows);
  app.beforeDraw.add(shade);
  return {
    id: 'pflanzen',
    replaces: 'trees',
    cellSize: 250,
    levels: [{ until: END }],
    build({ id, entry }): CellPart | null {
      const { tile, heights } = app.world!.tile(entry);
      const stock = stockOf(tile, (x, z) => sampleTerrain(heights, entry, x, z));
      if (stock.length === 0) return null;
      system.add(id, stock);
      return { dispose: () => system.remove(id) };
    },
    dispose() {
      app.beforeDraw.delete(shade);
      system.dispose();
      for (const map of Object.values(maps)) map.dispose();
    },
  };
};

/** Stämme zum Anstoßen und Klettern. Laub und Hecken lassen die Katze durch. */
export const plantSolids: LayerFactory = async (_app, world) => {
  const plants = await buildAll();
  const trunks = FORMS.map(({ shape }, i) => {
    const { crown, height, branches } = shape;
    const wood = plants[i]![0]!.wood;
    if (!wood || crown === 'bush' || crown === 'box' || branches === 0) return null;
    return trunkSolid(fill(new THREE.BufferGeometry(), wood), new THREE.Matrix4(), height * 0.72, 0.3);
  });
  return {
    id: 'staemme',
    cellSize: 62.5,
    levels: [{ until: SOLID }],
    build(cell): CellPart | null {
      const stock: number[] = [];
      plantTrees(world.tile(cell.entry).tile.trees.filter((t) => cell.contains(t.x, t.z)), stock);
      const solids: Solid[] = [];
      for (let i = 0; i < stock.length; i += STRIDE) {
        const geometry = trunks[stock[i + 8]!];
        if (!geometry) continue;
        const [x, y, z, yaw, wide, up, deep] = stock.slice(i, i + 7) as [number, number, number, number, number, number, number];
        solids.push({
          id: `baum:${x}:${z}`, geometry, climbable: true, blocksCamera: false,
          matrix: new THREE.Matrix4().makeTranslation(x - cell.x, y, z - cell.z)
            .multiply(new THREE.Matrix4().makeRotationY(yaw)).scale(new THREE.Vector3(wide, up, deep)),
        });
      }
      return solids.length > 0 ? { solids, dispose() {} } : null;
    },
    dispose() {
      for (const geometry of trunks) geometry?.dispose();
    },
  };
};
