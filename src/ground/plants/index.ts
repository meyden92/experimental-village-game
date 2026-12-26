import * as THREE from 'three/webgpu';
import type { FarView } from '../../world/far-view.ts';
import type { App } from '../../core/app.ts';
import type { CellPart, LayerFactory, Solid } from '../../world/layer.ts';
import { groundTextures, loadStack } from '../textures.ts';
import { bakeFarAtlas, type FarAtlas } from './far-atlas.ts';
import { BLEND, eye, farMaterial, forestMaterial, frame, leafMaterial, PLANT_RANGE, setLeafLayers, sun, woodMaterial, type PlantTextures } from './materials.ts';
import { BARKS, LEAVES, SPECIES, SPECIES_NAMES, type PlantLevel, type PlantMesh, type Species } from './shape.ts';
import { plantTrees, stockOf, STRIDE } from './stock.ts';

/** Bäume, Sträucher und Hecken aller geladenen Kacheln, je Art und Stufe ein Zeichenaufruf. */

/** Dahinter übernimmt die Fernsicht des Streamings. */
const END = 700;
/** So weit (m) lassen sich Stämme anfassen und erklettern. */
const SOLID = 60;
/** Der Bestand der Ferne wird neu verteilt, wenn sich die Kamera so weit bewegt hat. */
const FAR_STEP = 3;
/** Schatten reichen so weit ins Bild hinein. */
const SHADOW_REACH = 25;

const isHedge = (species: Species): boolean => species.crown === 'box';

/** Netze einer Stufe, die sich die Liste der Standorte teilen. */
class Batch {
  readonly meshes: THREE.Mesh[] = [];
  private capacity = 0;
  private count = 0;
  private place!: THREE.InstancedBufferAttribute;
  private form!: THREE.InstancedBufferAttribute;
  private kind: THREE.InstancedBufferAttribute | null = null;
  private readonly withKind: boolean;

  constructor(parts: [THREE.InstancedBufferGeometry, THREE.Material][], capacity: number, withKind = false) {
    this.withKind = withKind;
    for (const [geometry, material] of parts) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.meshes.push(mesh);
    }
    this.grow(capacity);
  }

  begin(): void {
    this.count = 0;
  }

  add(stock: Float32Array, i: number): void {
    if (this.count === this.capacity) this.grow(this.capacity * 2);
    this.place.array.set(stock.subarray(i, i + 4), this.count * 4);
    this.form.array.set(stock.subarray(i + 4, i + 8), this.count * 4);
    if (this.kind) this.kind.array[this.count] = stock[i + 8]!;
    this.count++;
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
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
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
    if (this.withKind) this.kind = make(1, this.kind);
    this.capacity = capacity;
    for (const mesh of this.meshes) {
      // Neue Puffergröße heißt neue Geometrie; die alte gibt ihre Grafikpuffer frei.
      const old = mesh.geometry;
      const next = new THREE.InstancedBufferGeometry();
      next.setIndex(old.index);
      for (const [name, attribute] of Object.entries(old.attributes)) next.setAttribute(name, attribute);
      next.setAttribute('place', this.place);
      next.setAttribute('form', this.form);
      if (this.kind) next.setAttribute('kind', this.kind);
      if (old.attributes.place) old.dispose();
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

function buildAll(): Promise<PlantLevel[][]> {
  const worker = new Worker(new URL('./plants.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<PlantLevel[][]>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<PlantLevel[][]>) => resolve(data);
    worker.onerror = (event) => reject(new Error(`Pflanzen: ${event.message}`));
  }).finally(() => worker.terminate());
}

class Plants {
  private readonly app: App;
  private readonly group = new THREE.Group();
  private readonly stock = new Map<string, Float32Array>();
  /** Je Art: nah, mittel und bei Hecken auch fern */
  private readonly near: Batch[][];
  private readonly far: Batch;
  private readonly atlas: FarAtlas;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly farAt = new THREE.Vector2(Infinity, Infinity);
  private light: THREE.Object3D | null = null;

  constructor(app: App, ground: Awaited<ReturnType<typeof groundTextures>>, maps: PlantTextures, plants: PlantLevel[][]) {
    this.app = app;
    this.group.name = 'Pflanzen';
    setLeafLayers((name) => LEAVES.indexOf(SPECIES[name].leaf));
    this.atlas = bakeFarAtlas(app.renderer, maps, plants, (mesh) => fill(new THREE.BufferGeometry(), mesh));
    this.near = SPECIES_NAMES.map((name, i) => {
      const hedge = isHedge(SPECIES[name]);
      const stages = hedge ? [0, 1, 2] : [0, 1];
      return stages.map((stage) => {
        const { leaves, wood } = plants[i]![stage]!;
        const parts: [THREE.InstancedBufferGeometry, THREE.Material][] = [[instanced(leaves), leafMaterial(ground, maps, name, stage, stage === 2)]];
        if (wood) parts.push([instanced(wood), woodMaterial(ground, maps, name, stage)]);
        return new Batch(parts, hedge ? 128 : 32);
      });
    });
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const card = new THREE.InstancedBufferGeometry();
    card.setIndex(quad.index);
    for (const [name, attribute] of Object.entries(quad.attributes)) card.setAttribute(name, attribute);
    this.far = new Batch([[card, farMaterial(ground, this.atlas.color, this.atlas.normal, this.atlas.frames)]], 4096, true);
    for (const batch of [...this.near.flat(), this.far]) this.group.add(...batch.meshes);
    app.scene.add(this.group);
  }

  add(id: string, stock: Float32Array): void {
    this.stock.set(id, stock);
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
    for (const stock of this.stock.values()) {
      for (let i = 0; i < stock.length; i += STRIDE) {
        const x = stock[i]!, y = stock[i + 1]!, z = stock[i + 2]!, range = stock[i + 7]!;
        const flat = Math.hypot(x - ex, z - ez);
        const away = Math.hypot(flat, y - ey) / range;
        const stages = this.near[stock[i + 8]!]!;
        const farStage = stages.length < 3;
        if (farStage && farMoved && away > middleEnd * (1 - BLEND) - FAR_STEP / range - 1) this.far.add(stock, i);
        if (away > middleEnd && farStage) continue;
        if (flat > SHADOW_REACH) {
          this.sphere.center.set(x, y + range * 4, z);
          this.sphere.radius = range * 12 + (flat < SHADOW_REACH * 3 ? 12 : 0);
          if (!this.frustum.intersectsSphere(this.sphere)) continue;
        }
        if (away < PLANT_RANGE.near) stages[0]!.add(stock, i);
        if (away > PLANT_RANGE.near * (1 - BLEND) && away < middleEnd) stages[1]!.add(stock, i);
        if (!farStage && away > middleEnd * (1 - BLEND)) stages[2]!.add(stock, i);
      }
    }
    for (const batch of this.near.flat()) batch.end();
    if (farMoved) {
      this.far.end();
      this.farAt.set(ex, ez);
    }
  }

  dispose(): void {
    this.app.scene.remove(this.group);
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

const imagesOf = (folder: string, names: readonly string[], kind: string) =>
  names.map((name) => `${import.meta.env.BASE_URL}ground/${folder}/${name}_${kind}.webp`);

export const plants: LayerFactory = async (app, world) => {
  const [ground, all, leafColor, leafNormal, barkColor, barkNormal] = await Promise.all([
    groundTextures(),
    buildAll(),
    loadStack(imagesOf('leaves', LEAVES, 'c'), 1024, true, imagesOf('leaves', LEAVES, 'a')),
    loadStack(imagesOf('leaves', LEAVES, 'n'), 1024, false),
    loadStack(imagesOf('bark', BARKS, 'c'), 512, true),
    loadStack(imagesOf('bark', BARKS, 'n'), 512, false),
  ]);
  const maps = { leafColor, leafNormal, barkColor, barkNormal };
  const system = new Plants(app, ground, maps, all);
  if (world.far) system.dress(world.far);
  await app.add(() => ({ update: () => system.update() }));
  return {
    id: 'pflanzen',
    replaces: 'trees',
    cellSize: 250,
    levels: [{ until: END }],
    build({ id, entry }): CellPart | null {
      const stock = stockOf(app.world!.tile(entry).tile);
      if (stock.length === 0) return null;
      system.add(id, stock);
      return { dispose: () => system.remove(id) };
    },
    dispose() {
      system.dispose();
      for (const map of Object.values(maps)) map.dispose();
    },
  };
};

/** Stämme zum Anstoßen und Klettern. Laub und Hecken lassen die Katze durch. */
export const plantSolids: LayerFactory = (_app, world) => {
  const trunks = SPECIES_NAMES.map((name) => {
    const { crown, trunk, height, branches } = SPECIES[name];
    if (crown === 'bush' || crown === 'box' || branches === 0) return null;
    const tall = height * 0.72;
    return new THREE.CylinderGeometry(trunk * 0.4, trunk * 1.1, tall, 8, 3).translate(0, tall / 2 - 0.1, 0);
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
        const [x, y, z, yaw, wide, up] = stock.slice(i, i + 6) as [number, number, number, number, number, number];
        const scale = Math.sqrt(wide * up);
        solids.push({
          id: `baum:${x}:${z}`, geometry, climbable: true, blocksCamera: false,
          matrix: new THREE.Matrix4().makeTranslation(x - cell.x, y, z - cell.z)
            .multiply(new THREE.Matrix4().makeRotationY(yaw)).scale(new THREE.Vector3(scale, scale, scale)),
        });
      }
      return solids.length > 0 ? { solids, dispose() {} } : null;
    },
    dispose() {
      for (const geometry of trunks) geometry?.dispose();
    },
  };
};
