import * as THREE from 'three/webgpu';
import {
  attribute,
  cross,
  dFdx,
  dFdy,
  Fn,
  ivec2,
  positionLocal,
  positionView,
  select,
  sRGBTransferEOTF,
  textureLoad,
  vec3,
} from 'three/tsl';
import { isBroadleaf } from './broadleaves.ts';
import { FAR_SAMPLES, FAR_TREE, FAR_VERSION, HOUSE_VERTEX, type FarIndex, type FarTile } from './far-format.ts';
import { TILE_SIZE } from './grid.ts';
import type { FarKind } from './layer.ts';

/** Kacheln je Kante eines Blocks, in der Gemeinde und im Umland. Ein Block ist ein Zeichenaufruf je Art. */
const BLOCK = { inside: 4, outside: 16 };
/** Fernsicht liegt etwas tiefer, damit sie nicht durch halb geladene Kacheln scheint. */
const SINK = { ground: 1, houses: 0.4 };
/** Umland: Felder der Gemeinde, bis zu dieser Entfernung (Kacheln) wiederholt, mit jedem vierten Baum. */
const OUTSIDE = { reach: 24, trees: 6, treeStep: 4, seed: 7 };
const EDGE_SKIRT = 3;
const TREE_COLORS = { deciduous: 0x4c6330, conifer: 0x33472c };
const TREE_SIDES = 5;
/** Umriss einer Krone: Höhe und Radius als Anteil */
const CROWN = [
  { y: 0.15, r: 0.75 },
  { y: 0.65, r: 1 },
];
const KINDS: readonly FarKind[] = ['ground', 'houses', 'trees'];

interface Placement {
  tile: FarTile;
  /** Lage in Kacheln */
  ix: number;
  iz: number;
  /** Nummer der Quelle in far.json */
  source: number;
  outside: boolean;
}

/** Zeigt die ganze Gemeinde grob, bis nahe Schichten eine Kachel übernehmen. */
export class FarView {
  readonly object = new THREE.Group();
  private readonly index: FarIndex;
  private readonly bin: ArrayBuffer;
  private readonly overview: THREE.Texture;
  private readonly bySlot = new Map<string, number>();
  private readonly offsets: { houses: number; trees: number }[] = [];
  private readonly corners = new Map<string, number>();
  private readonly hidden: THREE.DataTexture;
  private readonly owned: { dispose(): void }[] = [];
  private readonly trees: THREE.Mesh[] = [];

  private constructor(index: FarIndex, bin: ArrayBuffer, overview: THREE.Texture) {
    this.index = index;
    this.bin = bin;
    this.overview = overview;
    this.object.name = 'Fernsicht';
    const { columns, rows } = index.grid;
    this.hidden = new THREE.DataTexture(new Uint8Array(columns * rows * 4), columns, rows);
    this.hidden.needsUpdate = true;
    this.owned.push(this.hidden, overview);

    let houses = index.tiles.length * FAR_SAMPLES * FAR_SAMPLES * 2;
    let trees = houses + index.tiles.reduce((n, t) => n + t.corners, 0) * HOUSE_VERTEX.bytes;
    index.tiles.forEach((tile, i) => {
      this.bySlot.set(`${tile.ix}_${tile.iz}`, i);
      this.offsets.push({ houses, trees });
      houses += tile.corners * HOUSE_VERTEX.bytes;
      trees += tile.trees * FAR_TREE.bytes;
    });
    this.spreadCorners();
    this.build();
  }

  /** null, wenn es keine Fernsicht gibt. */
  static async load(): Promise<FarView | null> {
    const root = `${import.meta.env.BASE_URL}far/`;
    const head = await fetch(`${root}far.json`);
    if (!head.ok || !head.headers.get('content-type')?.includes('json')) return null;
    const index = (await head.json()) as FarIndex;
    if (index.version !== FAR_VERSION) throw new Error('public/far/ ist veraltet, npm run world:far ausführen');
    const [bin, image] = await Promise.all([
      fetch(`${root}far.bin`).then((r) => r.arrayBuffer()),
      fetch(`${root}overview.webp`).then(async (r) => createImageBitmap(await r.blob())),
    ]);
    const overview = new THREE.Texture(image);
    overview.colorSpace = THREE.SRGBColorSpace;
    overview.flipY = false;
    overview.anisotropy = 8;
    overview.needsUpdate = true;
    return new FarView(index, bin, overview);
  }

  /** Blendet eine Art in einer Kachel aus, weil nahe Schichten sie zeigen. */
  setHidden(ix: number, iz: number, kind: FarKind, hidden: boolean): void {
    const { grid } = this.index;
    const at = ((iz - grid.iz) * grid.columns + ix - grid.ix) * 4 + KINDS.indexOf(kind);
    (this.hidden.image.data as Uint8Array)[at] = hidden ? 255 : 0;
    this.hidden.needsUpdate = true;
  }

  /**
   * Zeichnet die Bäume mit einer anderen Form und einem anderen Material. `look` bekommt die Funktion,
   * die Ecken ausgeblendeter Kacheln verschwinden lässt, und liest je Baum die Attribute
   * `spot` (Fuß, relativ zum Netz) und `size` (Höhe, Radius, Nadelbaum ja oder nein).
   */
  dressTrees(shape: THREE.BufferGeometry, look: (hide: (position: THREE.Node<'vec3'>) => THREE.Node<'vec3'>) => THREE.Material): void {
    const material = look((position) => this.unlessHidden(2, position));
    this.owned.push(material, shape);
    for (const mesh of this.trees) {
      mesh.geometry.index = shape.index;
      for (const name of ['position', 'normal']) mesh.geometry.setAttribute(name, shape.attributes[name]!);
      mesh.material = material;
    }
  }

  /** Grobe Bodenhöhe, auch im Umland. */
  heightAt(x: number, z: number): number {
    const [ix, iz] = [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
    const source = this.bySlot.get(`${ix}_${iz}`);
    const n = source === undefined ? 1 : FAR_SAMPLES - 1;
    const at = (c: number, r: number) =>
      source === undefined ? (this.corners.get(`${ix + c}_${iz + r}`) ?? 0) : this.sample(source, c, r);
    const u = (x / TILE_SIZE - ix) * n;
    const v = (z / TILE_SIZE - iz) * n;
    const [c, r] = [Math.min(Math.floor(u), n - 1), Math.min(Math.floor(v), n - 1)];
    const [fu, fv] = [u - c, v - r];
    return (at(c, r) * (1 - fu) + at(c + 1, r) * fu) * (1 - fv) + (at(c, r + 1) * (1 - fu) + at(c + 1, r + 1) * fu) * fv;
  }

  dispose(): void {
    for (const o of this.owned) o.dispose();
    (this.overview.image as ImageBitmap).close();
  }

  private sample(source: number, c: number, r: number): number {
    const at = (source * FAR_SAMPLES * FAR_SAMPLES + r * FAR_SAMPLES + c) * 2;
    return new DataView(this.bin).getInt16(at, true) / 100;
  }

  /** Führt die Höhen am Rand der Daten ins Umland fort und lässt sie zur mittleren Höhe auslaufen. */
  private spreadCorners(): void {
    const last = FAR_SAMPLES - 1;
    let sum = 0;
    this.index.tiles.forEach(({ ix, iz }, i) => {
      for (const [c, r] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const y = this.sample(i, c * last, r * last);
        this.corners.set(`${ix + c}_${iz + r}`, y);
        sum += y / 4;
      }
    });
    const mean = sum / this.index.tiles.length;
    let front = [...this.corners.keys()];
    const { grid } = this.index;
    const inReach = (ix: number, iz: number) =>
      ix >= grid.ix - OUTSIDE.reach &&
      iz >= grid.iz - OUTSIDE.reach &&
      ix <= grid.ix + grid.columns + OUTSIDE.reach &&
      iz <= grid.iz + grid.rows + OUTSIDE.reach;
    while (front.length > 0) {
      const next: string[] = [];
      for (const key of front) {
        const [ix, iz] = key.split('_').map(Number) as [number, number];
        const y = this.corners.get(key)!;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const neighbor = `${ix + dx}_${iz + dz}`;
          if (this.corners.has(neighbor) || !inReach(ix + dx, iz + dz)) continue;
          this.corners.set(neighbor, y + (mean - y) * 0.3);
          next.push(neighbor);
        }
      }
      front = next;
    }
  }

  private build(): void {
    const { grid, tiles } = this.index;
    const placements: Placement[] = tiles.map((tile, source) => ({ tile, source, ix: tile.ix, iz: tile.iz, outside: false }));
    const fields = tiles.flatMap((t, i) => (t.built ? [] : [i]));
    let seed = OUTSIDE.seed;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    if (fields.length > 0) {
      for (let iz = grid.iz - OUTSIDE.reach; iz < grid.iz + grid.rows + OUTSIDE.reach; iz++) {
        for (let ix = grid.ix - OUTSIDE.reach; ix < grid.ix + grid.columns + OUTSIDE.reach; ix++) {
          const source = fields[Math.floor(random() * fields.length)]!;
          if (!this.bySlot.has(`${ix}_${iz}`)) placements.push({ tile: tiles[source]!, source, ix, iz, outside: true });
        }
      }
    }
    const blocks = Map.groupBy(placements, ({ ix, iz, outside }) => {
      const size = outside ? BLOCK.outside : BLOCK.inside;
      return `${Math.floor(ix / size) * size}_${Math.floor(iz / size) * size}_${outside}`;
    });

    const ground = new THREE.MeshStandardNodeMaterial({ map: this.overview, roughness: 0.95 });
    ground.positionNode = this.unlessHidden(0, positionLocal);
    const houses = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    houses.positionNode = this.unlessHidden(1, positionLocal);
    houses.colorNode = sRGBTransferEOTF(attribute<'vec4'>('tint', 'vec4').rgb) as THREE.Node<'vec3'>;
    // Ebene Flächen: Die Normale folgt aus der Ableitung und spart ein Attribut.
    houses.normalNode = cross(dFdx(positionView), dFdy(positionView)).normalize();
    const trees = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
    const spot = attribute<'vec3'>('spot', 'vec3');
    const size = attribute<'vec3'>('size', 'vec3');
    trees.positionNode = this.unlessHidden(2, spot.add(positionLocal.mul(vec3(size.y, size.x, size.y))));
    const conifer = size.z;
    trees.colorNode = select(
      conifer.greaterThan(0.5),
      vec3(...new THREE.Color(TREE_COLORS.conifer).toArray()),
      vec3(...new THREE.Color(TREE_COLORS.deciduous).toArray()),
    );
    this.owned.push(ground, houses, trees);
    const crown = crownGeometry();
    this.owned.push(crown);

    for (const [key, members] of blocks) {
      const [ix, iz] = key.split('_').map(Number) as [number, number];
      const origin = new THREE.Vector3(ix * TILE_SIZE, 0, iz * TILE_SIZE);
      this.add(this.groundGeometry(members, origin), ground, origin);
      const housed = members.filter((m) => m.tile.corners > 0 && !m.outside);
      if (housed.length > 0) this.add(this.houseGeometry(housed, origin), houses, origin);
      const wooded = members.filter((m) => m.tile.trees > 0 && (!m.outside || this.isNearEdge(m)));
      if (wooded.length > 0) this.trees.push(this.add(this.treeGeometry(wooded, origin, crown), trees, origin));
    }
  }

  private isNearEdge({ ix, iz }: Placement): boolean {
    const { grid } = this.index;
    const n = OUTSIDE.trees;
    return ix >= grid.ix - n && iz >= grid.iz - n && ix < grid.ix + grid.columns + n && iz < grid.iz + grid.rows + n;
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, origin: THREE.Vector3): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(origin);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    this.object.add(mesh);
    this.owned.push(geometry);
    return mesh;
  }

  /** Legt alle Ecken ausgeblendeter Kacheln auf einen Punkt, dann bleibt vom Dreieck nichts übrig. */
  private unlessHidden(channel: 0 | 1 | 2, position: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
    const { hidden } = this;
    return Fn(() => {
      const slot = attribute<'vec4'>('slot', 'vec4');
      const state = textureLoad(hidden, ivec2(slot.xy));
      const value = [state.r, state.g, state.b][channel]!;
      return select(value.greaterThan(0.5).and(slot.z.lessThan(0.5)), vec3(0), position);
    })();
  }

  private slotOf({ ix, iz, outside }: Placement): [number, number, number, number] {
    const { grid } = this.index;
    return outside ? [0, 0, 1, 0] : [ix - grid.ix, iz - grid.iz, 0, 0];
  }

  private groundGeometry(members: Placement[], origin: THREE.Vector3): THREE.BufferGeometry {
    const { grid } = this.index;
    const position: number[] = [];
    const uv: number[] = [];
    const slot: number[] = [];
    const index: number[] = [];
    for (const m of members) {
      const n = m.outside ? 1 : FAR_SAMPLES - 1;
      const base = position.length / 3;
      const [x0, z0] = [m.ix * TILE_SIZE - origin.x, m.iz * TILE_SIZE - origin.z];
      const [col, row] = [m.tile.ix - grid.ix, m.tile.iz - grid.iz];
      const height = (c: number, r: number) =>
        m.outside ? this.corners.get(`${m.ix + c}_${m.iz + r}`)! : this.sample(m.source, c, r) - SINK.ground;
      const vertex = (c: number, r: number, drop = 0) => {
        position.push(x0 + (c / n) * TILE_SIZE, height(c, r) - drop, z0 + (r / n) * TILE_SIZE);
        uv.push((col + THREE.MathUtils.lerp(0.02, 0.98, c / n)) / grid.columns, (row + THREE.MathUtils.lerp(0.02, 0.98, r / n)) / grid.rows);
        slot.push(...this.slotOf(m));
        return position.length / 3 - 1;
      };
      for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++) vertex(c, r);
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const a = base + r * (n + 1) + c;
          index.push(a, a + n + 1, a + 1, a + n + 1, a + n + 2, a + 1);
        }
      }
      // Schürze zwischen Umland und Gemeinde, beide haben dort verschieden viele Punkte.
      const sides = [
        { dx: 0, dz: -1, at: (k: number) => [n - k, 0] },
        { dx: 1, dz: 0, at: (k: number) => [n, n - k] },
        { dx: 0, dz: 1, at: (k: number) => [k, n] },
        { dx: -1, dz: 0, at: (k: number) => [0, k] },
      ] as const;
      for (const { dx, dz, at } of sides) {
        if (this.bySlot.has(`${m.ix + dx}_${m.iz + dz}`) !== m.outside) continue;
        for (let k = 0; k < n; k++) {
          const [c0, r0] = at(k) as [number, number];
          const [c1, r1] = at(k + 1) as [number, number];
          const [a, b, c, d] = [vertex(c0, r0), vertex(c1, r1), vertex(c0, r0, EDGE_SKIRT), vertex(c1, r1, EDGE_SKIRT)];
          index.push(a, c, b, b, c, d);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('slot', new THREE.Uint8BufferAttribute(slot, 4));
    geometry.setIndex(index);
    return geometry;
  }

  private houseGeometry(members: Placement[], origin: THREE.Vector3): THREE.BufferGeometry {
    const count = members.reduce((n, m) => n + m.tile.corners, 0);
    const position = new Float32Array(count * 3);
    const tint = new Uint8Array(count * 4);
    const slots = new Uint8Array(count * 4);
    const view = new DataView(this.bin);
    let i = 0;
    for (const m of members) {
      const slot = this.slotOf(m);
      const [x0, z0] = [m.ix * TILE_SIZE - origin.x, m.iz * TILE_SIZE - origin.z];
      let at = this.offsets[m.source]!.houses;
      for (let k = 0; k < m.tile.corners; k++, i++, at += HOUSE_VERTEX.bytes) {
        position[i * 3] = x0 + view.getInt16(at, true) * HOUSE_VERTEX.scale;
        position[i * 3 + 1] = view.getInt16(at + 2, true) * HOUSE_VERTEX.scale - SINK.houses;
        position[i * 3 + 2] = z0 + view.getInt16(at + 4, true) * HOUSE_VERTEX.scale;
        const rgb = view.getUint16(at + 6, true);
        tint[i * 4] = ((rgb >> 11) * 255) / 31;
        tint[i * 4 + 1] = (((rgb >> 5) & 63) * 255) / 63;
        tint[i * 4 + 2] = ((rgb & 31) * 255) / 31;
        slots.set(slot, i * 4);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 4, true));
    geometry.setAttribute('slot', new THREE.BufferAttribute(slots, 4));
    return geometry;
  }

  private treeGeometry(members: Placement[], origin: THREE.Vector3, crown: THREE.BufferGeometry): THREE.BufferGeometry {
    const step = members[0]!.outside ? OUTSIDE.treeStep : 1;
    const count = members.reduce((n, m) => n + Math.ceil(m.tile.trees / step), 0);
    const spot = new Float32Array(count * 3);
    const size = new Float32Array(count * 3);
    const slots = new Uint8Array(count * 4);
    const view = new DataView(this.bin);
    let i = 0;
    for (const m of members) {
      const slot = this.slotOf(m);
      const [x0, z0] = [m.ix * TILE_SIZE, m.iz * TILE_SIZE];
      let at = this.offsets[m.source]!.trees;
      for (let k = 0; k < m.tile.trees; k += step, i++, at += FAR_TREE.bytes * step) {
        const packed = view.getUint16(at, true);
        const x = x0 + (packed & 0x7fff) * FAR_TREE.position;
        const z = z0 + view.getUint16(at + 2, true) * FAR_TREE.position;
        const y = m.outside ? this.heightAt(x, z) : view.getInt16(at + 4, true) * FAR_TREE.y;
        spot.set([x - origin.x, y, z - origin.z], i * 3);
        size.set([view.getUint8(at + 6) * FAR_TREE.height, view.getUint8(at + 7) * FAR_TREE.radius, isBroadleaf(x, z) ? 0 : packed >> 15], i * 3);
        slots.set(slot, i * 4);
      }
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = crown.index;
    geometry.setAttribute('position', crown.attributes.position!);
    geometry.setAttribute('normal', crown.attributes.normal!);
    geometry.setAttribute('spot', new THREE.InstancedBufferAttribute(spot, 3));
    geometry.setAttribute('size', new THREE.InstancedBufferAttribute(size, 3));
    geometry.setAttribute('slot', new THREE.InstancedBufferAttribute(slots, 4));
    geometry.instanceCount = count;
    const box = new THREE.Box3().setFromArray(spot).expandByScalar(40);
    geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    geometry.boundingBox = box;
    return geometry;
  }
}

/** Krone mit Höhe 1 und Radius 1, unten offen. */
function crownGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const index: number[] = [];
  CROWN.forEach(({ y, r }, ring) => {
    for (let s = 0; s < TREE_SIDES; s++) {
      const a = ((s + ring * 0.5) / TREE_SIDES) * Math.PI * 2;
      position.push(Math.cos(a) * r, y, Math.sin(a) * r);
      const [here, next] = [ring * TREE_SIDES + s, ring * TREE_SIDES + ((s + 1) % TREE_SIDES)];
      const above = here + TREE_SIDES;
      if (ring < CROWN.length - 1) index.push(here, above, next, next, above, next + TREE_SIDES);
      else index.push(here, CROWN.length * TREE_SIDES, next);
    }
  });
  position.push(0, 1, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  const normal = position.map((v, i) => (i % 3 === 1 ? v - 0.35 : v));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.normalizeNormals();
  geometry.setIndex(index);
  return geometry;
}
