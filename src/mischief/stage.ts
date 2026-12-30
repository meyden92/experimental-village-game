import * as THREE from 'three/webgpu';
import { attribute, vec3 } from 'three/tsl';
import type { Kit, KitPart } from '../props/kit.ts';
import type { Driven, PartName, PropMaterials } from '../props/materials.ts';

/**
 * Zeichnet alles, was aus der Ausstattung herausgelöst ist: umgeworfene Töpfe, Scherben, Beute im Maul. Gleiche Netze
 * teilen sich einen Zeichenaufruf. Jedes Stück bringt seine Lage aus diesem und dem letzten Bild mit, sonst verschmiert es im Flug.
 */

/** Bis zu diesen Entfernungen (m) gelten die Stufen der Modelle, danach ist nichts mehr zu sehen. */
const LEVELS = [9, 22, 65];
/** Ort und Größe, Drehung, dasselbe im Bild davor, Farbe und Muster */
const STRIDE = 20;
const ORIGIN_GRID = 256;
const GREY = new THREE.Color(0xbcbcbc);

/** Ein gezeichnetes Stück */
export interface Actor {
  model: string;
  /** Nur diese Teile, etwa die Pflanze ohne ihren Topf */
  only?: (part: PartName) => boolean;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: number;
  tint: THREE.Color;
  hidden?: boolean;
}

export const actor = (model: string, color: string | null = null): Actor => ({
  model, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: 1, tint: color ? new THREE.Color(color) : GREY.clone(),
});

interface Last {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

export class Stage {
  readonly object = new THREE.Group();
  private readonly kit: Kit;
  private readonly materials: PropMaterials;
  private readonly draws = new Map<KitPart, Draw>();
  private readonly byPart = new Map<PartName, THREE.NodeMaterial>();
  private readonly last = new WeakMap<Actor, Last>();

  constructor(kit: Kit, materials: PropMaterials) {
    this.kit = kit;
    this.materials = materials;
    this.object.name = 'Unfug';
  }

  /** Legt für jede Art von Netz eines an, damit die Shader beim Laden entstehen und nicht beim ersten Scherbenhaufen. */
  warmUp(models: readonly string[]): void {
    const seen = new Set<string>();
    for (const model of models) {
      for (const part of this.kit.get(model)?.[0] ?? []) {
        const look = `${part.part} ${layoutOf(part.geometry)}`;
        if (seen.has(look)) continue;
        seen.add(look);
        this.drawOf(part).reserve(1);
      }
    }
  }

  show(actors: Iterable<Actor>, eye: THREE.Vector3): void {
    const { position: origin } = this.object;
    const [ox, oz] = [Math.round(eye.x / ORIGIN_GRID) * ORIGIN_GRID, Math.round(eye.z / ORIGIN_GRID) * ORIGIN_GRID];
    if (origin.x !== ox || origin.z !== oz) {
      origin.set(ox, 0, oz);
      this.object.updateMatrixWorld(true);
    }
    for (const draw of this.draws.values()) draw.count = 0;
    for (const one of actors) {
      const distance = one.position.distanceTo(eye);
      const level = LEVELS.findIndex((far) => distance < far);
      if (one.hidden || level < 0) continue;
      let last = this.last.get(one);
      if (!last) this.last.set(one, (last = { position: one.position.clone(), quaternion: one.quaternion.clone() }));
      for (const part of this.kit.get(one.model)![level]!) if (!one.only || one.only(part.part)) this.drawOf(part).put(one, last, origin);
      last.position.copy(one.position);
      last.quaternion.copy(one.quaternion);
    }
    for (const draw of this.draws.values()) draw.upload();
  }

  dispose(): void {
    this.object.removeFromParent();
    // Die Ecken gehören dem Baukasten, die Materialien räumt loadPropMaterials auf.
    for (const { mesh } of this.draws.values()) mesh.dispose?.();
  }

  private drawOf(part: KitPart): Draw {
    let draw = this.draws.get(part);
    if (draw) return draw;
    let material = this.byPart.get(part.part);
    if (!material) {
      this.byPart.set(part.part, (material = this.materials.driven(part.part, instanced())));
      material.name = `Unfug ${part.part}`;
    }
    this.draws.set(part, (draw = new Draw(part.geometry, material)));
    this.object.add(draw.mesh);
    draw.mesh.updateMatrixWorld(true);
    return draw;
  }
}

/** Lage aus den Werten je Exemplar statt aus einer Matrix je Netz */
function instanced(): Driven {
  const [place, turn, oldPlace, oldTurn, look] = ['looseA', 'looseB', 'looseC', 'looseD', 'looseE'].map((name) => attribute<'vec4'>(name, 'vec4')) as unknown as [Vec4, Vec4, Vec4, Vec4, Vec4];
  const rotated = (v: THREE.Node<'vec3'>, q: Vec4) => v.add(q.xyz.cross(q.xyz.cross(v).add(v.mul(q.w))).mul(2)) as unknown as THREE.Node<'vec3'>;
  return {
    tint: look.rgb.toVarying() as unknown as THREE.Node<'vec3'>,
    shift: vec3(look.a, look.a.mul(0.37), look.a.mul(1.7)),
    turn: (position, normal) => ({
      position: rotated(position.mul(place.w) as unknown as THREE.Node<'vec3'>, turn).add(place.xyz) as unknown as THREE.Node<'vec3'>,
      normal: rotated(normal, turn),
      previous: rotated(position.mul(place.w) as unknown as THREE.Node<'vec3'>, oldTurn).add(oldPlace.xyz) as unknown as THREE.Node<'vec3'>,
    }),
  };
}
type Vec4 = THREE.Node<'vec4'>;

class Draw {
  readonly mesh: THREE.Mesh & { dispose?(): void };
  count = 0;
  private buffer: THREE.InstancedInterleavedBuffer | null = null;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material) {
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'Unfug';
    this.mesh.frustumCulled = this.mesh.visible = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  put({ position, quaternion, scale, tint }: Actor, last: Last, origin: THREE.Vector3): void {
    const { array } = this.reserve(this.count + 1);
    const o = this.count++ * STRIDE;
    const target = array as Float32Array;
    target[o] = position.x - origin.x;
    target[o + 1] = position.y;
    target[o + 2] = position.z - origin.z;
    target[o + 3] = scale;
    quaternion.toArray(target as unknown as number[], o + 4);
    target[o + 8] = last.position.x - origin.x;
    target[o + 9] = last.position.y;
    target[o + 10] = last.position.z - origin.z;
    last.quaternion.toArray(target as unknown as number[], o + 12);
    tint.toArray(target as unknown as number[], o + 16);
    // Das Muster der Flecken wandert nicht mit, es hängt am Stück.
    target[o + 19] = tint.r * 7 + tint.g * 3;
  }

  upload(): void {
    this.mesh.visible = this.count > 0;
    if (!this.buffer || this.count === 0) return;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.count;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * STRIDE);
    this.buffer.needsUpdate = true;
  }

  reserve(count: number): THREE.InstancedInterleavedBuffer {
    if (this.buffer && this.buffer.count >= count) return this.buffer;
    const capacity = Math.max(4, THREE.MathUtils.ceilPowerOfTwo(count));
    const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE);
    buffer.setUsage(THREE.DynamicDrawUsage);
    if (this.buffer) (buffer.array as Float32Array).set(this.buffer.array as Float32Array);
    const { geometry: shared } = this.mesh;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(shared.index);
    for (const [key, value] of Object.entries(shared.attributes)) if (!key.startsWith('loose')) geometry.setAttribute(key, value);
    ['looseA', 'looseB', 'looseC', 'looseD', 'looseE'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
    geometry.instanceCount = 0;
    this.mesh.geometry = geometry;
    this.buffer = buffer;
    return buffer;
  }
}

const layoutOf = (geometry: THREE.BufferGeometry): string =>
  Object.entries(geometry.attributes).map(([name, a]) => `${name} ${a.array.constructor.name} ${a.itemSize} ${a.normalized}`).sort().join();
