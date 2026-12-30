import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cross, float, Fn, fract, int, materialReference, normalLocal, positionGeometry, select, sin, smoothstep, texture,
  transformNormalToView, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { App } from '../core/app.ts';
import { catPush, clearCamera } from './near-cat.ts';
import { GARDEN } from '../core/texture-sets.ts';
import { splitCutout } from '../core/cutout.ts';
import { loadTexture } from '../core/textures.ts';
import type { GroundTextures } from './textures.ts';
import { still, windAt, windBefore } from './wind.ts';
import { YARD } from './yard-data.ts';
import { quality } from '../core/quality.ts';

/**
 * Steinchen, Moos, Laub und Unkraut im Hof der 19a. Modelle und Lagen kommen aus
 * tools/yard/ground/scatter.py. Gezeigt werden nur Felder in der Nähe und im Bild.
 */
const ROOT = `${import.meta.env.BASE_URL}yard/`;
/** Zahlen je Stück in scatter.bin */
const STRIDE = 7;
/** Kantenlänge eines Feldes in Metern */
const FIELD = 3;
const FIELDS = YARD.size / FIELD;

/** Zeichnet vor Pflanzen nur ihre Tiefe. Licht und Farbe entstehen dann bloß für das vorderste Blatt, im Staudenbeet spart das 4 ms. */
export function addDepth(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.NodeMaterial>): void {
  const depth = mesh.material.userData['depth'] as THREE.NodeMaterial | undefined;
  if (!depth) return;
  const first = new THREE.Mesh(mesh.geometry, depth);
  first.frustumCulled = false;
  first.matrixAutoUpdate = false;
  first.renderOrder = -1;
  mesh.add(first);
}

export type Sort = 'stone' | 'leaf' | 'twig' | 'plant';
/** Modell und Material eines Kleinteils, auch für die Straßenränder */
export interface Piece {
  geometry(): THREE.InstancedBufferGeometry;
  material: THREE.NodeMaterial;
  sort: Sort;
}
/** So weit sichtbar: Meter je Meter Halbmesser, mindestens und höchstens Meter */
const seen = (per: number, low: number, high: number) => ({ per: per * quality.detail, low: low * quality.detail, high: high * quality.detail });
export const RANGE: Record<Sort, { per: number; low: number; high: number }> = {
  stone: seen(800, 3.5, 13),
  leaf: seen(700, 8, 20),
  twig: seen(200, 8, 16),
  plant: seen(270, 7, 34),
};
/** Ab hier (m) haben Pflanzen nur noch diesen Anteil ihrer Halme und Blätter. */
const THIN = { from: 4, share: 0.33, garden: 0.7, least: 120 } as const;
/** Kalkstein und einzelne dunklere Kiesel, linear */
const STONES = [[0.5, 0.44, 0.34], [0.42, 0.37, 0.29], [0.36, 0.33, 0.27], [0.56, 0.51, 0.42]] as const;
/** Trockenes Laub */
const LEAVES = [[0.2, 0.105, 0.045], [0.27, 0.165, 0.075], [0.13, 0.075, 0.042], [0.34, 0.24, 0.085]] as const;
const TWIG = [0.16, 0.115, 0.08] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const vec = (c: readonly number[]): N => vec3(c[0]!, c[1]!, c[2]!);

interface Directory {
  sheets: string[];
  models: { model: string; start: number; count: number; sheet?: number }[];
}

const pick = (colors: readonly (readonly number[])[], at: N): N => {
  const step = at.mul(4);
  return select(step.lessThan(1), vec(colors[0]!), select(step.lessThan(2), vec(colors[1]!), select(step.lessThan(3), vec(colors[2]!), vec(colors[3]!))));
};

/** Die Scans sind verschieden dunkel belichtet, hier auf die Helligkeit lebender Blätter gebracht */
const GAIN: Record<string, number> = { bermuda: 4.2, tuft: 3.6, dry: 2, dock: 4.6, nettle: 3, dandelion: 2.6, celandine: 1.6, periwinkle: 1.15, border: 0.95, vegetable: 1, blossom: 0.8 };
const RISE = /dandelion|dock/;

interface Looks {
  material: THREE.NodeMaterial;
  /** siehe addDepth */
  depth: THREE.NodeMaterial | null;
}

/**
 * Kopie für ein Bild. Ebene im Bild, Aufhellung und Streckung in die Höhe stehen am Material (`print`) statt im Shader, den sich
 * so alle Bilder teilen.
 */
function printed({ material, depth }: Looks, sheet: number, gain: number, rise: number): THREE.NodeMaterial {
  const print = new THREE.Vector4(sheet, gain, rise);
  const own = Object.assign(material.clone(), { print });
  if (depth) own.userData['depth'] = Object.assign(depth.clone(), { print });
  return own;
}

function pieceMaterial(textures: GroundTextures, sort: Sort, sheets: THREE.Texture, grown: boolean): Looks {
  const print = materialReference('print', 'vec4') as N;
  const thin = sort === 'plant' || sort === 'leaf';
  const material = thin
    ? new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.68, metalness: 0 })
    : new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const normal = vec3(0, 1, 0).toVarying('vPieceNormal') as N;
  const luck = vec2(0).toVarying('vPieceLuck') as N;
  const high = float(0).toVarying('vPieceHigh') as N;
  /** Gartenpflanzen: im Inneren der Staude kommt wenig Licht an */
  const deep = float(1).toVarying('vPieceDeep') as N;
  const { per, low, high: most } = RANGE[sort];

  material.positionNode = Fn(() => {
    const place = attribute('place', 'vec4') as N;
    const turn = attribute('turn', 'vec4') as N;
    const rotate = (v: N) => v.add(cross(turn.xyz, cross(turn.xyz, v).add(v.mul(turn.w))).mul(2));
    const root = place.xyz.toVar();
    const seed = fract(sin(root.xz.dot(vec2(127.1, 311.7))).mul(vec2(4375.85, 2297.13))).toVar();
    luck.assign(seed);
    const distance = root.sub(cameraPosition).length();
    const end = place.w.mul(attribute('radius', 'float')).mul(per).clamp(low, most).mul(seed.x.mul(0.35).add(0.65)).toVar();
    const size = place.w.mul(smoothstep(end, end.mul(0.72), distance)).toVar();
    // Die gescannten Blätter liegen flach gepresst, gewachsen stehen sie auf.
    const local = rotate(sort === 'plant' ? positionGeometry.mul(vec3(1, print.z, 1)) : positionGeometry).mul(size).toVar();
    // Kleine Steine bekommen Licht von den Nachbarn, das hier sonst fehlt.
    // Blätter sieht man meist von oben: Zeigt die Fläche nach unten, gilt ihre andere Seite, sonst wären sie schwarz.
    const face = rotate(normalLocal).toVar() as N;
    normal.assign(face.mul(thin ? select(face.y.lessThan(0), -1, 1) : 1).add(vec3(0, grown ? 0.4 : thin ? 1 : 0.7, 0)));
    if (grown) deep.assign(positionGeometry.xz.length().add(positionGeometry.y.mul(0.8)).div(attribute('radius', 'float')).smoothstep(0.1, 1).mul(0.6).add(0.4));
    high.assign(sort === 'plant' ? positionGeometry.y.div(0.14).clamp(0, 1) : 0);
    // Aus der Ferne sieht man nur die Flanken der Steine, dort darf der Kies nicht dunkler werden als seine Fläche
    if (sort === 'stone') {
      const afar = smoothstep(0.8, 3, distance).toVar();
      deep.assign(afar.mul(0.3).add(1));
      local.y.mulAssign(afar.mul(-0.5).add(1));
    }
    let before: N;
    if (sort === 'plant') {
      const push = catPush(root).toVar();
      const wind = windAt(textures, root.xz).toVar();
      const limber = local.y.mul(high).toVar();
      const give = push.z.mul(0.55).oneMinus(), clear = clearCamera(root).toVar();
      const sway = wind.mul(0.55).add(push.xy.mul(1.2));
      local.addAssign(vec3(sway.x, 0, sway.y).mul(limber));
      // Unmittelbar vor der Kamera stünden Halme sonst wie Drähte durchs ganze Bild
      const short = grown ? 1 : smoothstep(0.7, 2.6, distance).mul(0.62).add(0.38);
      local.mulAssign(vec3(1, give, 1).mul(clear).mul(short));
      const back = windBefore(textures, root.xz, wind, distance).mul(0.55).mul(limber).mul(clear);
      before = vec3(back.x, 0, back.y);
    }
    return still(select(size.lessThan(0.0005), vec3(root.x, -1000, root.z), root.add(local)), before);
  })();
  material.normalNode = transformNormalToView(normal.normalize());

  const shade = grown ? luck.y.mul(0.65).add(0.62) : luck.y.mul(0.4).add(sort === 'plant' ? 1 : 0.8);
  let color: N;
  if (sort === 'plant') {
    const take = (texture(sheets, uv()) as N).depth(int(print.x.add(0.5))) as N;
    // Am Boden dunkler, weil dort wenig Himmel hinkommt.
    color = take.rgb.mul(print.y).mul(shade).mul(high.mul(0.25).add(0.75)).mul(vec3(luck.x.mul(0.3).add(0.88), 1, 0.9));
    if (grown) color = color.mul(deep);
    material.maskNode = take.a.greaterThan(0.4);
  } else {
    const grain = (texture(textures.noise, positionGeometry.xz.mul(sort === 'stone' ? 0.6 : 0.4).add(luck)) as N).r;
    color = (sort === 'stone' ? pick(STONES, luck.x) : sort === 'leaf' ? pick(LEAVES, luck.x).mul((attribute('color', 'vec4') as N).rgb) : vec(TWIG))
      .mul(shade).mul(grain.mul(0.6).add(0.7));
    if (sort === 'stone') color = color.mul(deep);
  }
  material.colorNode = vec4(color, 1);
  if (material instanceof THREE.MeshSSSNodeMaterial) {
    material.thicknessColorNode = color.mul(sort === 'plant' ? vec3(1.2, 1.15, 0.55) : vec3(1.1, 0.8, 0.5));
    material.thicknessDistortionNode = float(0.3);
    material.thicknessAmbientNode = float(0.12);
    material.thicknessAttenuationNode = float(0.5);
    material.thicknessPowerNode = float(3);
    material.thicknessScaleNode = float(grown ? 0.8 : 2);
  }
  return { material, depth: sort === 'plant' ? splitCutout(material) : null };
}

/** Alle Stücke eines Modells, nach Feldern und darin nach Größe geordnet, große zuerst. */
class Pieces {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>;
  readonly reach: number;
  /** Nur Felder, die weiter weg sind als `from` und näher als `reach` */
  readonly from: number;
  /** Bis hierher (m) ist jedes Stück zu sehen, dahinter zählt die Größe mal perSize. */
  private readonly sure: number;
  private readonly perSize: number;
  private readonly place: Float32Array;
  private readonly turn: Float32Array;
  /** Erstes Stück je Feld, dahinter das Ende */
  private readonly starts = new Uint32Array(FIELDS * FIELDS + 1);
  private readonly shown: [THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute];
  private count = 0;

  constructor(geometry: THREE.InstancedBufferGeometry, material: THREE.NodeMaterial, sort: Sort, data: Int16Array, [from, to]: readonly [number, number] = [0, Infinity]) {
    const count = data.length / STRIDE;
    const fieldOf = (i: number) => {
      const at = (value: number) => Math.min(Math.max(Math.floor((value / 1000 + YARD.size / 2) / FIELD), 0), FIELDS - 1);
      return at(data[i * STRIDE + 2]!) * FIELDS + at(data[i * STRIDE]!);
    };
    const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => fieldOf(a) - fieldOf(b) || data[b * STRIDE + 4]! - data[a * STRIDE + 4]!);
    this.place = new Float32Array(count * 4);
    this.turn = new Float32Array(count * 4);
    const euler = new THREE.Euler();
    const quaternion = new THREE.Quaternion();
    let largest = 0;
    order.forEach((i, k) => {
      const [x, y, z, yaw, size, tiltX, tiltZ] = data.subarray(i * STRIDE, (i + 1) * STRIDE) as unknown as [number, number, number, number, number, number, number];
      this.place.set([YARD.x + YARD.size / 2 + x / 1000, y / 1000, YARD.z + YARD.size / 2 + z / 1000, size / 10000], k * 4);
      quaternion.setFromEuler(euler.set(tiltX / 10000, yaw / 5000, tiltZ / 10000, 'XZY')).toArray(this.turn, k * 4);
      largest = Math.max(largest, size / 10000);
      this.starts[fieldOf(i) + 1]!++;
    });
    for (let f = 0; f < FIELDS * FIELDS; f++) this.starts[f + 1]! += this.starts[f]!;
    const { per, low, high } = RANGE[sort];
    const { radius } = (geometry.computeBoundingSphere(), geometry.boundingSphere!);
    geometry.setAttribute('radius', new THREE.InstancedBufferAttribute(new Float32Array(count).fill(radius), 1));
    this.sure = low;
    this.perSize = radius * per;
    this.reach = Math.min(Math.max(largest * radius * per, low), high, to);
    this.from = from;

    this.shown = [new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4), new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)];
    for (const attribute of this.shown) attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('place', this.shown[0]);
    geometry.setAttribute('turn', this.shown[1]);
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    addDepth(this.mesh);
  }

  begin(): void {
    this.count = 0;
  }
  /** `away`: Entfernung des Feldes. Stücke, die von dort nicht mehr zu sehen sind, bleiben weg. */
  add(field: number, away: number): void {
    const from = this.starts[field]!;
    let to = this.starts[field + 1]!;
    if (away > this.sure) {
      const least = away / this.perSize;
      let low = from;
      while (low < to) {
        const middle = (low + to) >> 1;
        if (this.place[middle * 4 + 3]! > least) low = middle + 1;
        else to = middle;
      }
    }
    if (from === to) return;
    this.shown[0].array.set(this.place.subarray(from * 4, to * 4), this.count * 4);
    this.shown[1].array.set(this.turn.subarray(from * 4, to * 4), this.count * 4);
    this.count += to - from;
  }
  end(): void {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const attribute of this.shown) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * 4);
      attribute.needsUpdate = true;
    }
  }
}

/** Entpackt ein Modell in Meter. */
function unpack(source: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  const packed = source.getAttribute('position');
  const position = new THREE.Float32BufferAttribute(new Float32Array(packed.count * 3), 3);
  const point = new THREE.Vector3();
  for (let i = 0; i < packed.count; i++) {
    point.fromBufferAttribute(packed, i).applyMatrix4(matrix);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.setIndex(source.index);
  geometry.setAttribute('position', position);
  for (const name of ['normal', 'uv', 'color']) {
    const attribute = source.getAttribute(name);
    if (attribute) geometry.setAttribute(name, attribute);
  }
  return geometry;
}

/** Dieselbe Pflanze mit weniger Halmen: behält ganze zusammenhängende Teile. */
export function thinOut(index: ArrayLike<number>, vertices: number, share: number): number[] {
  const parent = Uint32Array.from({ length: vertices }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  for (let i = 0; i < index.length; i += 3) {
    parent[root(index[i + 1]!)] = root(index[i]!);
    parent[root(index[i + 2]!)] = root(index[i]!);
  }
  const kept: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    if (((root(index[i]!) * 0.6180339887) % 1) < share) kept.push(index[i]!, index[i + 1]!, index[i + 2]!);
  }
  return kept;
}

const sortOf = (model: string): Sort => (model.startsWith('stone') ? 'stone' : model.startsWith('leaf') ? 'leaf' : model.startsWith('twig') ? 'twig' : 'plant');

export async function createYardScatter(app: App, ground: GroundTextures): Promise<{ pieces: ReadonlyMap<string, Piece>; update(): void; dispose(): void }> {
  const [{ scene }, directory, data] = await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${ROOT}scatter.glb`),
    fetch(`${ROOT}scatter.json`).then((r) => r.json() as Promise<Directory>),
    fetch(`${ROOT}scatter.bin`).then(async (r) => new Int16Array(await r.arrayBuffer())),
  ]);
  const [scans, garden] = await Promise.all([loadTexture('scatter'), loadTexture('garden')]);
  scene.updateMatrixWorld(true);
  const models = new Map<string, THREE.Mesh>();
  scene.traverse((child) => {
    // GLTFLoader streicht Sonderzeichen aus Namen, das Original steht in userData.
    if (child instanceof THREE.Mesh) models.set(String(child.userData['name'] ?? child.name), child);
  });
  const materials = new Map<string, THREE.NodeMaterial>();
  const plains = new Map<string, Looks>();
  const kit = new Map<string, Piece>();
  const group = new THREE.Group();
  group.name = 'Hof 19a, Kleinteile';
  group.matrixAutoUpdate = false;
  const pieces = directory.models.flatMap(({ model, start, count, sheet = 0 }) => {
    const source = models.get(model);
    if (!source) throw new Error(`Modell fehlt in scatter.glb: ${model}`);
    const sort = sortOf(model);
    const key = `${sort}${sheet}`;
    let material = materials.get(key);
    if (!material) {
      const name = directory.sheets[sheet]!;
      const page = (GARDEN as readonly string[]).indexOf(name);
      const build = `${sort} ${page >= 0}`;
      const plain = plains.get(build) ?? pieceMaterial(ground, sort, page < 0 ? scans : garden, page >= 0);
      plains.set(build, plain);
      material = printed(plain, page < 0 ? sheet : page, GAIN[name] ?? 2.5, RISE.test(name) ? 1.7 : 1);
      materials.set(key, material);
    }
    kit.set(model, { geometry: () => unpack(source.geometry, source.matrixWorld), material, sort });
    // Manche Modelle stehen nur in den Beeten des Orts, nicht im Hof
    if (count === 0) return [];
    const own = data.subarray(start * STRIDE, (start + count) * STRIDE);
    const full = unpack(source.geometry, source.matrixWorld);
    const index = full.index!;
    if (sort !== 'plant' || index.count < THIN.least * 3) return [new Pieces(full, material, sort, own)];
    const less = unpack(source.geometry, source.matrixWorld);
    less.setIndex(thinOut(index.array, full.getAttribute('position').count, model.startsWith('garden') ? THIN.garden : THIN.share));
    return [new Pieces(full, material, sort, own, [0, THIN.from]), new Pieces(less, material, sort, own, [THIN.from, Infinity])];
  });
  for (const { mesh } of pieces) group.add(mesh);
  app.scene.add(group);

  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const box = new THREE.Box3();
  const furthest = Math.max(...pieces.map((p) => p.reach));
  // Auch eine leere Auswahl muss einmal gesetzt werden, sonst zeichnet WebGPU unendlich viele Stücke.
  let shown: string | null = null;
  return {
    pieces: kit,
    update() {
      const { camera } = app;
      camera.updateMatrixWorld();
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
      const fields: [number, number][] = [];
      for (let r = 0; r < FIELDS; r++) {
        for (let c = 0; c < FIELDS; c++) {
          const x = YARD.x + c * FIELD, z = YARD.z + r * FIELD;
          box.min.set(x - 0.2, camera.position.y - 6, z - 0.2);
          box.max.set(x + FIELD + 0.2, camera.position.y + 6, z + FIELD + 0.2);
          const dx = Math.max(box.min.x - camera.position.x, camera.position.x - box.max.x, 0);
          const dz = Math.max(box.min.z - camera.position.z, camera.position.z - box.max.z, 0);
          const away = Math.hypot(dx, dz);
          // Ganze Meter genügen, so ändert sich die Auswahl selten.
          if (away < furthest && frustum.intersectsBox(box)) fields.push([r * FIELDS + c, Math.floor(away)]);
        }
      }
      const key = fields.join(';');
      if (key === shown) return;
      shown = key;
      for (const item of pieces) {
        item.begin();
        for (const [field, away] of fields) if (away >= item.from && away < item.reach) item.add(field, away);
        item.end();
      }
    },
    dispose() {
      app.scene.remove(group);
      for (const { mesh } of pieces) mesh.geometry.dispose();
      for (const material of materials.values()) {
        material.dispose();
        (material.userData['depth'] as THREE.NodeMaterial | undefined)?.dispose();
      }
      scans.dispose();
      garden.dispose();
    },
  };
}
