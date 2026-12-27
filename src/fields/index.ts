import * as THREE from 'three/webgpu';
import { meetsTunnel } from '../cat/occlusion.ts';
import type { SystemFactory } from '../core/app.ts';
import { groundTextures } from '../ground/textures.ts';
import { MOODS } from '../sky/moods.ts';
import { sunDirection } from '../sky/sun.ts';
import { GROUND_PIXELS, TILE_SIZE } from '../world/grid.ts';
import type { World } from '../world/world.ts';
import { sampleTerrain } from '../world/terrain.ts';
import { fieldsIn, smoothstep } from './data.ts';
import { clodGeometry, createClodMaterial, createPlantMaterial, createRidgeMaterial, ridgeGeometry } from './materials.ts';
import { loadPlants } from './plants.ts';
import {
  clodEnd, CLODS, NEAR_END, PLANT_SETS, scatterClods, scatterPlants, scatterRidges, scatterWild, STRIDE, WILD, WILD_END, WILD_PATCH, wildShare, type PlantSet, type Wild, type WildLists,
} from './scatter.ts';

/** Pflanzen, Dämme und Feldrain rund um die Kamera. Die ferne Fläche der Felder steht in canopy.ts. */

/** Stücke, die je Bild neu verteilt werden dürfen */
const PER_FRAME = 6;
/** So viele Stücke bleiben im Speicher */
const KEEP = 900;
/** Dämme: Kantenlänge der Stücke, Entfernung der feinen und der groben Form */
const RIDGES = { patch: 8, fine: 13, until: NEAR_END.potato };
/** Was so nah hinter der Kamera steht, wirft noch Schatten ins Bild. */
const BEHIND = 5;
/** Bis hierhin (m) steht etwas zwischen Kamera und Katze. */
const TUNNEL_REACH = 12;
/** Stufen wechseln je Exemplar etwas früher oder später, dann sieht man keine Kante. */
const BLUR = 0.26;
/** Steiler als diese Neigung blickt man von oben auf das Feld. */
const STEEP = 0.12;
/** Von diesen Stauden bleiben in der Ferne nur wenige. Sonst steht der Rain von oben als Kette weißer Punkte da. */
const BLOOMS: ReadonlySet<Wild> = new Set(['parsley', 'daisy']);
const CAPACITY = 1024;

interface Patch<T> {
  data: T;
  box: THREE.Box3;
  used: number;
}

/** Ein Netz, dessen Exemplare bei jeder Kamerabewegung neu gewählt werden */
class Pool {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
  private a = new Float32Array(CAPACITY * 4);
  private b = new Float32Array(CAPACITY * 4);
  private count = 0;
  /** Die ersten Bilder zeichnen auch leere Netze, damit ihr Shader beim Laden entsteht. */
  private warming = 4;
  private readonly source: THREE.BufferGeometry;

  constructor(source: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean) {
    this.source = source;
    this.mesh = new THREE.Mesh(this.geometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = castShadow;
  }

  private geometry(): THREE.InstancedBufferGeometry {
    const geometry = new THREE.InstancedBufferGeometry();
    for (const [name, data] of Object.entries(this.source.attributes)) geometry.setAttribute(name, data);
    geometry.setIndex(this.source.index);
    for (const name of ['a', 'b'] as const) {
      const attribute = new THREE.InstancedBufferAttribute(this[name], 4);
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    geometry.instanceCount = 0;
    return geometry;
  }

  begin(): void {
    this.count = 0;
  }

  add(from: Float32Array, i: number, scale = 1): void {
    if (this.count * 4 === this.a.length) {
      const wider = (old: Float32Array<ArrayBuffer>) => {
        const next = new Float32Array(old.length * 2);
        next.set(old);
        return next;
      };
      [this.a, this.b] = [wider(this.a), wider(this.b)];
    }
    const at = this.count++ * 4;
    const { a, b } = this;
    a[at] = from[i]!;
    a[at + 1] = from[i + 1]!;
    a[at + 2] = from[i + 2]!;
    a[at + 3] = from[i + 3]! * scale;
    b[at] = from[i + 4]!;
    b[at + 1] = from[i + 5]!;
    b[at + 2] = from[i + 6]!;
    b[at + 3] = from[i + 7]!;
  }

  end(): void {
    if (this.warming > 0) {
      this.warming--;
      if (this.count === 0) this.add(new Float32Array([1e5, -1e4, 1e5, 0.001, 1, 0, 0, 1]), 0);
    }
    const { mesh, count } = this;
    mesh.visible = count > 0;
    if (count > 0) {
      if ((mesh.geometry.attributes.a as THREE.BufferAttribute).array !== this.a) {
        const old = mesh.geometry;
        mesh.geometry = this.geometry();
        // Gemeinsame Attribute bleiben, nur die Listen gehören diesem Netz.
        for (const name of Object.keys(old.attributes)) if (name !== 'a' && name !== 'b') old.deleteAttribute(name);
        old.setIndex(null);
        old.dispose();
      }
      for (const name of ['a', 'b'] as const) {
        const attribute = mesh.geometry.attributes[name] as THREE.InstancedBufferAttribute;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * 4);
        attribute.needsUpdate = true;
      }
    }
    mesh.geometry.instanceCount = count;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

/** Stücke der Welt, die einmal verteilt und dann behalten werden */
class Patches<T> {
  private readonly items = new Map<string, Patch<T>>();
  private readonly size: number;
  private readonly build: (x: number, z: number) => T | null;
  private readonly world: World;

  constructor(world: World, size: number, build: (x: number, z: number) => T | null) {
    [this.world, this.size, this.build] = [world, size, build];
  }

  /** Ruft `visit` für jedes sichtbare Stück bis `until` auf und baut höchstens `budget` neue. Gibt zurück, was vom Budget bleibt. */
  each(at: { x: number; z: number }, frustum: THREE.Frustum, until: number, frame: number, budget: number, visit: (data: T, box: THREE.Box3) => void): number {
    const { size } = this;
    const { x, z } = at;
    const missing: { px: number; pz: number; d: number }[] = [];
    for (let pz = Math.floor((z - until) / size); pz <= Math.floor((z + until) / size); pz++) {
      for (let px = Math.floor((x - until) / size); px <= Math.floor((x + until) / size); px++) {
        const d = Math.hypot(Math.max(px * size - x, x - (px + 1) * size, 0), Math.max(pz * size - z, z - (pz + 1) * size, 0));
        if (d > until) continue;
        const patch = this.items.get(`${px}_${pz}`);
        if (!patch) {
          missing.push({ px, pz, d });
          continue;
        }
        patch.used = frame;
        if (d > BEHIND && !frustum.intersectsBox(patch.box)) continue;
        visit(patch.data, patch.box);
      }
    }
    missing.sort((p, q) => p.d - q.d);
    for (const { px, pz } of missing) {
      if (budget <= 0) return -1;
      // Auch der Rand des Stücks braucht geladenes Gelände.
      const [x0, z0] = [px * size, pz * size];
      if (![[0, 0], [size, 0], [0, size], [size, size]].every(([dx, dz]) => this.world.tileAt(x0 + dx! * 0.999, z0 + dz! * 0.999))) continue;
      const data = this.build(x0, z0);
      if (!data) continue;
      budget--;
      const middle = this.world.tileAt(x0, z0)!;
      const y = sampleTerrain(middle.heights, middle.entry, x0, z0);
      this.items.set(`${px}_${pz}`, { data, box: new THREE.Box3(new THREE.Vector3(x0 - 1, y - 3, z0 - 1), new THREE.Vector3(x0 + size + 1, y + 4, z0 + size + 1)), used: frame });
    }
    if (this.items.size > KEEP) for (const [key, patch] of this.items) if (frame - patch.used > 600) this.items.delete(key);
    return budget;
  }
}

export const fields: SystemFactory = async (app) => {
  const { world } = app;
  if (!world) return {};
  const [textures, plants] = await Promise.all([groundTextures(), loadPlants()]);
  const group = new THREE.Group();
  group.name = 'Felder';
  const { sun } = MOODS[app.params.mood];
  const toSun = sunDirection(sun.elevation, sun.azimuth);
  const open = createPlantMaterial(textures, plants.atlas, toSun, false);
  const masked = createPlantMaterial(textures, plants.atlas, toSun, true);
  const soil = createRidgeMaterial(textures);
  const pools: Pool[] = [];
  const pool = (geometry: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean) => {
    const made = new Pool(geometry, material, castShadow);
    pools.push(made);
    group.add(made.mesh);
    return made;
  };
  const nearest = (name: string) => name.endsWith('-0') || name === 'wheat-1' || name === 'barley-1' || WILD.includes(name as (typeof WILD)[number]);
  const shades = (name: string) => !name.endsWith('-2');
  const byPart = new Map([...plants.parts].map(([name, geometry]) => [
    name, { open: pool(geometry, open, shades(name)), masked: nearest(name) ? pool(geometry, masked, shades(name)) : null },
  ]));
  const [fineRidge, plainRidge] = [ridgeGeometry(28, 12), ridgeGeometry(5, 6)];
  const ridges = { fine: pool(fineRidge, soil, true), plain: pool(plainRidge, soil, false) };
  const clod = clodGeometry(), crumbs = createClodMaterial(textures);
  const clods = pool(clod, crumbs, false);
  app.scene.add(group);

  const heightAt = (x: number, z: number): number => {
    const data = world.tileAt(x, z);
    return data ? sampleTerrain(data.heights, data.entry, x, z) : 0;
  };
  const soft = new Set(['field', 'meadow', 'soil'].map((name) => world.index.groundClasses.indexOf(name)));
  const isOpen = (x: number, z: number): boolean => {
    const data = world.tileAt(x, z);
    if (!data) return false;
    const pixel = (at: number, corner: number) => Math.min(GROUND_PIXELS - 1, Math.floor(((at - corner) / TILE_SIZE) * GROUND_PIXELS));
    return soft.has(data.classes[pixel(z, data.entry.iz * TILE_SIZE) * GROUND_PIXELS + pixel(x, data.entry.ix * TILE_SIZE)]!);
  };

  const none = new Float32Array(0);
  const sets = PLANT_SETS.map((set) => ({
    set,
    parts: set.levels.map(([name, until]) => ({ pools: byPart.get(name)!, until })),
    patches: new Patches<Float32Array>(world, set.patch, (x, z) => {
      const near = fieldsIn(x, z, x + set.patch, z + set.patch);
      return near.some(({ crop }) => crop === set.crop) ? scatterPlants(set, near, x, z, heightAt) : none;
    }),
  }));
  const ridgePatches = new Patches<Float32Array>(world, RIDGES.patch, (x, z) => {
    const near = fieldsIn(x, z, x + RIDGES.patch, z + RIDGES.patch);
    return near.length ? scatterRidges(near, x, z, RIDGES.patch, heightAt) : none;
  });
  const clodPatches = new Patches<Float32Array>(world, CLODS.patch, (x, z) => {
    const near = fieldsIn(x, z, x + CLODS.patch, z + CLODS.patch);
    return near.length ? scatterClods(near, x, z, heightAt) : none;
  });
  const wild = new Patches<WildLists>(world, WILD_PATCH, (x, z) => {
    const trees = new Set([0, WILD_PATCH].flatMap((dx) => [0, WILD_PATCH].flatMap((dz) => world.tileAt(x + dx, z + dz)?.tile.trees ?? [])));
    const near = [...trees].filter((t) => t.x > x - 6 && t.x < x + WILD_PATCH + 6 && t.z > z - 6 && t.z < z + WILD_PATCH + 6);
    return scatterWild(x, z, near, isOpen, heightAt);
  });

  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const last = new THREE.Matrix4().makeScale(0, 0, 0);
  const small = new THREE.Box3();
  let frame = 0;
  let unfinished = true;

  /** Steht dieses Exemplar zwischen Kamera und Katze? */
  const hides = (list: Float32Array, i: number): boolean => {
    small.min.set(list[i]! - 0.4, list[i + 1]! - 0.1, list[i + 2]! - 0.4);
    small.max.set(list[i]! + 0.4, list[i + 1]! + 1.2, list[i + 2]! + 0.4);
    return meetsTunnel(small);
  };

  const choosePlants = (set: PlantSet, parts: (typeof sets)[number]['parts'], list: Float32Array, box: THREE.Box3) => {
    const { x, y, z } = app.camera.position;
    const tunnel = box.distanceToPoint(app.camera.position) < TUNNEL_REACH && meetsTunnel(box);
    for (let i = 0; i < list.length; i += STRIDE) {
      const distance = Math.hypot(list[i]! - x, list[i + 1]! - y, list[i + 2]! - z);
      const at = distance * (1 + (list[i + 6]! - 0.5) * BLUR);
      if (at < set.from) continue;
      // Büschel über der fernen Fläche rauen nur ihre Oberkante auf. Von oben sähe man ihr Raster.
      if (set.from > 0 && set.patch > 8 && y - list[i + 1]! > distance * STEEP * (0.6 + 0.8 * list[i + 6]!)) continue;
      const level = parts.find(({ until }) => at < until);
      if (!level) continue;
      const { open: free, masked: seen } = level.pools;
      (seen && tunnel && hides(list, i) ? seen : free).add(list, i);
    }
  };

  function choose(budget: number, at: { x: number; z: number } = app.camera.position): boolean {
    frame++;
    const { camera } = app;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
    for (const p of pools) p.begin();
    let left = budget;
    const after = (rest: number) => void (left = Math.min(left, rest));
    for (const { set, parts, patches } of sets) {
      after(patches.each(at, frustum, parts.at(-1)!.until * (1 + BLUR / 2), frame, left, (list, box) => {
        if (list.length > 0) choosePlants(set, parts, list, box);
      }));
    }
    after(ridgePatches.each(at, frustum, RIDGES.until, frame, left, (list) => {
      const { x, z } = camera.position;
      for (let i = 0; i < list.length; i += STRIDE) (Math.hypot(list[i]! - x, list[i + 1]! - z) < RIDGES.fine ? ridges.fine : ridges.plain).add(list, i);
    }));
    after(clodPatches.each(at, frustum, CLODS.until, frame, left, (list) => {
      const { x, y, z } = camera.position;
      for (let i = 0; i < list.length; i += STRIDE) if (Math.hypot(list[i]! - x, list[i + 1]! - y, list[i + 2]! - z) < clodEnd(list[i + 3]!)) clods.add(list, i);
    }));
    after(wild.each(at, frustum, WILD_END, frame, left, (lists, box) => {
      const { x, y, z } = camera.position;
      const tunnel = box.distanceToPoint(camera.position) < TUNNEL_REACH && meetsTunnel(box);
      for (const name of WILD) {
        const list = lists[name];
        const { open: free, masked: seen } = byPart.get(name)!;
        for (let i = 0; i < list.length; i += STRIDE) {
          const distance = Math.hypot(list[i]! - x, list[i + 1]! - y, list[i + 2]! - z);
          const undergrowth = list[i + 7]! < 0;
          const few = BLOOMS.has(name) && !undergrowth ? 1 - 0.95 * smoothstep(28, 95, distance) : 1;
          const share = few * (undergrowth ? Math.max(wildShare(distance), 0.55) : wildShare(distance));
          const rank = list[i + 6]!;
          if (distance > WILD_END || rank > share) continue;
          // Was bleibt, wird größer, unter Bäumen bis zur Höhe eines Strauchs; kurz vor seiner Grenze schrumpft ein Exemplar in den Boden.
          const grown = 1 + (undergrowth ? 1.5 : 0.1) * smoothstep(50, 200, distance);
          const scale = grown * (1 + (1 - share) * 0.3) * Math.min((share - rank) * 8 + (share > 0.99 ? 1 : 0), 1) * Math.min((WILD_END - distance) / 30, 1);
          (seen && tunnel && hides(list, i) ? seen : free).add(list, i, scale);
        }
      }
    }));
    for (const p of pools) p.end();
    return left >= 0;
  }

  return {
    update() {
      app.camera.updateMatrixWorld();
      matrix.multiplyMatrices(app.camera.projectionMatrix, app.camera.matrixWorldInverse);
      if (!unfinished && frame > 6 && matrix.equals(last)) return;
      last.copy(matrix);
      unfinished = !choose(PER_FRAME);
      if (unfinished) app.changed();
    },
    async prepare(x, z) {
      choose(Infinity, { x, z });
      unfinished = true;
    },
    dispose() {
      app.scene.remove(group);
      for (const p of pools) p.dispose();
      for (const geometry of [...plants.parts.values(), fineRidge, plainRidge, clod]) geometry.dispose();
      for (const material of [open, masked, soil, crumbs]) material.dispose();
      plants.atlas.dispose();
    },
  };
};
