import * as THREE from 'three/webgpu';
import { If, attribute, cos, sin, uniform, varying, vec3 } from 'three/tsl';
import { MOVING, type Driving } from '../core/app.ts';
import { quality } from '../core/quality.ts';
import { catalog } from '../props/format.ts';
import type { Kit } from '../props/kit.ts';
import type { Driven, PropMaterials } from '../props/materials.ts';
import { CAR_CASTER } from '../sky/sun-shadow.ts';
import type { Build } from './drive.ts';

/**
 * Bis hierhin (m) gilt das feine Modell, danach die zweite Stufe mit rund 8000 Dreiecken. Die gröberen aus dem Bausatz sind zerknittert.
 * Geparkte Autos in der Ferne vertragen das, fahrende sieht man an. Bei höchstens 12 Autos kostet es kaum etwas.
 */
const NEAR = 20 * quality.detail;
const LEVELS = 2;
/** Der Schatten braucht nur den Umriss. */
const SHADOW_LEVEL = 1;
/** Spiel der Räder je Stufe in m, siehe splitWheels */
const SLACK = [0.012, 0.02];
/** Blech des Radhauses im Zylinder des Rads: ab diesem Anteil des Halbmessers, und wie weit es zur Nabe zeigt (Kosinus) */
const LINING = { from: 0.7, facing: -0.25 };
/** Neigen beim Bremsen und in Kurven, rad je m/s², und wie schnell die Federung folgt */
const LEAN = { pitch: 0.0045, roll: 0.0055, spring: 7, most: 0.022 };

/** Wo die Lampen sitzen: Höhe vorn und hinten, Abstand von der Mitte, Rücksprung vor Stoßstange und Heck, alles in m */
export interface LampSpots { front: readonly [y: number, x: number, in_: number]; rear: readonly [y: number, x: number, in_: number] }

/** Rad: Lage der Achse längs (m), Halbmesser, innere und äußere Kante quer. Die Räder stehen auf dem Boden. */
export type Wheel = readonly [z: number, radius: number, inner: number, outer: number];

export interface CarKind {
  name: string;
  build: Build;
  /** vorn und hinten */
  wheels: readonly [Wheel, Wheel];
  share: number;
  colors: readonly string[];
  lamps: LampSpots;
  /** Stimme des Motors: 1 ist ein Kleinwagen, kleiner ist tiefer. */
  voice: number;
}

const LACQUER = ['#8d9196', '#8d9196', '#35383c', '#35383c', '#1d1f22', '#1d1f22', '#c9cbca', '#c9cbca', '#2e4a72', '#7a1c1c', '#4d5a50'];

/** Räder aus den Ecken der Modelle gemessen: Kreis durch die untere Kontur der Reifen */
const WHEELS: Record<string, readonly [Wheel, Wheel]> = {
  'auto-kompakt': [[1.345, 0.362, 0.634, 0.861], [-1.394, 0.374, 0.634, 0.862]],
  'auto-suv': [[1.326, 0.393, 0.622, 0.942], [-1.359, 0.402, 0.686, 0.943]],
  'auto-klein': [[1.129, 0.317, 0.592, 0.83], [-1.276, 0.318, 0.637, 0.83]],
  'auto-kombi': [[1.391, 0.356, 0.644, 0.912], [-1.275, 0.379, 0.645, 0.912]],
  'auto-alt': [[1.227, 0.305, 0.618, 0.865], [-1.108, 0.306, 0.598, 0.865]],
  'auto-transporter': [[1.523, 0.358, 0.626, 0.891], [-1.51, 0.363, 0.626, 0.891]],
  'auto-limousine': [[1.409, 0.391, 0.627, 0.911], [-1.317, 0.397, 0.628, 0.911]],
  traktor: [[1.227, 0.544, 0.687, 1.083], [-0.973, 0.899, 0.643, 1.138]],
};

const kind = (name: string, share: number, voice: number, lamps: LampSpots, top?: number, colors: readonly string[] = LACQUER): CarKind => {
  const { size: [width, height, length], boxes } = catalog[name]!;
  const wheels = WHEELS[name]!;
  return { name, share, voice, colors, lamps, wheels, build: { length, width: Math.min(width, boxes[0]![3] + 0.12), height, front: wheels[0][0], rear: wheels[1][0], ...(top && { top }) } };
};

export const KINDS: readonly CarKind[] = [
  kind('auto-kompakt', 5, 1, { front: [0.7, 0.7, 0.28], rear: [0.86, 0.66, 0.1] }),
  kind('auto-kombi', 5, 0.92, { front: [0.68, 0.74, 0.3], rear: [0.84, 0.7, 0.12] }),
  kind('auto-suv', 5, 0.88, { front: [0.84, 0.76, 0.26], rear: [0.96, 0.7, 0.1] }),
  kind('auto-limousine', 3, 0.94, { front: [0.67, 0.74, 0.3], rear: [0.8, 0.7, 0.12] }),
  kind('auto-klein', 4, 1.1, { front: [0.76, 0.62, 0.26], rear: [0.9, 0.62, 0.08] }),
  kind('auto-alt', 1, 1.06, { front: [0.65, 0.6, 0.14], rear: [0.68, 0.58, 0.06] }),
  kind('auto-transporter', 2, 0.8, { front: [0.86, 0.74, 0.24], rear: [0.95, 0.8, 0.05] }),
  kind('traktor', 0.7, 0.5, { front: [1.14, 0.28, 0.42], rear: [1.2, 0.85, 0.1] }, 8.5, ['#3f6b35', '#8a2f22']),
];

/**
 * Trennt die Räder vom Rest: Jede Ecke bekommt die Nabe ihres Rads (x, y, z) und seine Art (0 keins, 1 hinten, 2 vorn).
 * Zu einem Rad gehören Dreiecke, die ganz in seinem Zylinder liegen, mit `slack` Metern Spiel.
 */
export function splitWheels(source: THREE.BufferGeometry, wheels: readonly Wheel[], slack = 0.012): THREE.BufferGeometry {
  const position = source.getAttribute('position');
  const count = position.count;
  const owner = new Int8Array(count).fill(-1);
  for (let v = 0; v < count; v++) {
    const [x, y, z] = [position.getX(v), position.getY(v), position.getZ(v)];
    const side = Math.abs(x);
    // Nach außen offen: Radkappen stehen etwas vor.
    const at = wheels.findIndex(([wz, radius, inner, outer]) => side > inner - 0.02 && side < outer + 0.05 && Math.hypot(y - radius, z - wz) < radius + slack);
    // Links und rechts sind zwei Räder.
    owner[v] = at < 0 ? -1 : at * 2 + (x > 0 ? 1 : 0);
  }
  // Das Blech im Radhaus sieht zur Nabe hin, der Reifen von ihr weg.
  const [p, q, r, out] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const lining = (a: number, b: number, c: number): boolean => {
    const [z, radius] = wheels[owner[a]! >> 1]!;
    [p, q, r].forEach((point, i) => point.fromBufferAttribute(position, [a, b, c][i]!));
    out.copy(p).add(q).add(r).divideScalar(3).sub({ x: 0, y: radius, z });
    out.x = 0;
    if (out.length() < radius * LINING.from) return false;
    return q.sub(p).cross(r.sub(p)).normalize().dot(out.normalize()) < LINING.facing;
  };
  const index = source.index!;
  const triangles = new Uint32Array(index.count);
  const copies = new Map<number, number>();
  const from: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const turns = owner[a]! >= 0 && owner[a] === owner[b] && owner[a] === owner[c] && !lining(a, b, c);
    [a, b, c].forEach((v, k) => {
      if (!turns) return void (triangles[i + k] = v);
      let copy = copies.get(v);
      if (copy === undefined) {
        copies.set(v, (copy = count + from.length));
        from.push(v);
      }
      triangles[i + k] = copy;
    });
  }
  const result = new THREE.BufferGeometry();
  result.setIndex(new THREE.BufferAttribute(triangles, 1));
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { itemSize } = attribute;
    // Als Kommazahlen: Drei Bytes je Ecke, wie sie gepackt sind, kennt WebGPU nicht.
    const array = new Float32Array((count + from.length) * itemSize);
    for (let v = 0; v < count + from.length; v++) for (let k = 0; k < itemSize; k++) array[v * itemSize + k] = attribute.getComponent(v < count ? v : from[v - count]!, k);
    result.setAttribute(name, new THREE.BufferAttribute(array, itemSize));
  }
  const wheel = new Float32Array((count + from.length) * 4);
  from.forEach((v, i) => {
    const [z, radius, inner, outer] = wheels[owner[v]! >> 1]!;
    wheel.set([((owner[v]! & 1 ? 1 : -1) * (inner + outer)) / 2, radius, z, z > 0 ? 2 : 1], (count + i) * 4);
  });
  result.setAttribute('wheel', new THREE.BufferAttribute(wheel, 4));
  result.computeBoundingSphere();
  return result;
}

type Look = { way: number; steer: number; shift: number; tint: THREE.Color };
const lookOf = (object: THREE.Object3D | null | undefined) => object?.userData['car'] as Look | undefined;

/** Je Netz eigene Werte, ein Shader für alle */
function drivenNodes(): Driven {
  const motion = uniform(new THREE.Vector3()).onObjectUpdate(({ object }, self) => {
    const look = lookOf(object);
    if (look) self.value.set(look.way, look.steer, look.shift);
  });
  const tint = uniform(new THREE.Color()).onObjectUpdate(({ object }, self) => {
    const look = lookOf(object);
    if (look) self.value.copy(look.tint);
  });
  return {
    tint: varying(vec3(tint as unknown as THREE.Node<'vec3'>)) as unknown as THREE.Node<'vec3'>,
    shift: vec3(motion.z, motion.z.mul(0.37), motion.z.mul(1.7)),
    turn(position, normal) {
      const wheel = attribute<'vec4'>('wheel', 'vec4');
      const moved = vec3(position).toVar();
      const facing = vec3(normal).toVar();
      If(wheel.w.greaterThan(0.5), () => {
        const angle = motion.x.div(wheel.y);
        const roll = (v: THREE.Node<'vec3'>) => vec3(v.x, v.y.mul(cos(angle)).sub(v.z.mul(sin(angle))), v.y.mul(sin(angle)).add(v.z.mul(cos(angle))));
        const steer = wheel.w.greaterThan(1.5).select(motion.y, 0).toVar();
        const swing = (v: THREE.Node<'vec3'>) => vec3(v.x.mul(cos(steer)).add(v.z.mul(sin(steer))), v.y, v.z.mul(cos(steer)).sub(v.x.mul(sin(steer))));
        moved.assign(swing(roll(position.sub(wheel.xyz) as THREE.Node<'vec3'>).toVar()).add(wheel.xyz));
        facing.assign(swing(roll(normal).toVar()));
      });
      return { position: moved, normal: facing };
    },
  };
}

/** Ein Auto im Bild, für ein Modell immer wieder verwendet */
export class CarBody implements Driving {
  readonly kind: CarKind;
  readonly center = new THREE.Vector3();
  readonly half: readonly [number, number];
  yaw = 0;
  readonly object: THREE.Mesh;
  readonly caster: THREE.Mesh;
  pitch = 0;
  private lean = { pitch: 0, roll: 0 };
  private readonly levels: readonly THREE.BufferGeometry[];
  private readonly look: Look = { way: 0, steer: 0, shift: 0, tint: new THREE.Color() };

  constructor(kind: CarKind, levels: readonly THREE.BufferGeometry[], material: THREE.Material) {
    this.kind = kind;
    this.levels = levels;
    this.half = [kind.build.width / 2, kind.build.length / 2];
    this.object = new THREE.Mesh(levels[0], material);
    this.object.name = `Fahrendes ${kind.name}`;
    this.object.castShadow = this.object.receiveShadow = true;
    this.object.layers.enable(MOVING);
    this.object.rotation.order = 'YXZ';
    this.caster = new THREE.Mesh(levels[SHADOW_LEVEL], material);
    this.caster.name = `Schatten ${kind.name}`;
    this.caster.castShadow = true;
    this.caster.layers.set(CAR_CASTER);
    this.caster.matrixAutoUpdate = this.caster.matrixWorldAutoUpdate = false;
    this.object.userData['car'] = this.caster.userData['car'] = this.look;
    this.show(false);
  }

  show(on: boolean): void {
    this.object.visible = this.caster.visible = on;
  }

  /** Neuer Wagen: Farbe und Schmutz */
  dress(random: () => number): void {
    const { colors } = this.kind;
    this.look.tint.set(colors[Math.floor(random() * colors.length)]!);
    this.look.shift = random() * 40;
    this.look.way = 0;
    this.lean = { pitch: 0, roll: 0 };
  }

  /** `front`, `rear`: Höhe der Fahrbahn unter den Achsen; `bank`: Querneigung der Straße; `sideways`: Querbeschleunigung */
  pose(dt: number, at: { x: number; z: number; yaw: number; way: number; steer: number; accel: number }, front: number, rear: number, bank: number, sideways: number): void {
    const { build } = this.kind;
    const { object, lean, look } = this;
    const follow = 1 - Math.exp(-LEAN.spring * dt);
    const limit = (v: number) => THREE.MathUtils.clamp(v, -LEAN.most, LEAN.most);
    // Beim Bremsen taucht die Nase ein, in der Linkskurve neigt sich der Aufbau nach rechts.
    lean.pitch += (limit(-at.accel * LEAN.pitch) - lean.pitch) * follow;
    lean.roll += (limit(sideways * LEAN.roll) - lean.roll) * follow;
    this.pitch = Math.atan2(front - rear, build.front - build.rear);
    this.yaw = at.yaw;
    const share = -build.rear / (build.front - build.rear);
    object.position.set(at.x, rear + (front - rear) * share, at.z);
    object.rotation.set(-this.pitch + lean.pitch, at.yaw, bank + lean.roll);
    look.way = at.way;
    look.steer = at.steer;
    object.updateMatrixWorld();
    this.center.set(at.x, object.position.y + build.height / 2, at.z);
  }

  level(distance: number): void {
    this.object.geometry = this.levels[distance < NEAR ? 0 : 1]!;
  }

  /** three.js behält sonst alles, was je gezeichnet wurde. */
  dispose(): void {
    for (const mesh of [this.object, this.caster]) (mesh as unknown as { dispose?(): void }).dispose?.();
  }
}

/** Baut die Autos aus den Modellen der Ausstattung. */
export class CarFactory {
  readonly group = new THREE.Group();
  private readonly geometries = new Map<string, THREE.BufferGeometry[]>();
  private readonly spare: CarBody[] = [];
  private readonly all: CarBody[] = [];
  private readonly material: THREE.NodeMaterial;

  constructor(kit: Kit, materials: PropMaterials) {
    this.group.name = 'Autos';
    this.material = materials.driven('scan', drivenNodes());
    this.material.name = 'Fahrende Autos';
    for (const { name, wheels } of KINDS) {
      const levels = kit.get(name);
      if (!levels) throw new Error(`Modell ${name} fehlt`);
      this.geometries.set(name, levels.slice(0, LEVELS).map((parts, level) => splitWheels(parts.find(({ part }) => part === 'scan')!.geometry, wheels, SLACK[level])));
    }
    // Ein verborgenes reicht, damit der Shader beim Laden entsteht.
    this.spare.push(this.make(KINDS[0]!));
  }

  take(kind: CarKind, random: () => number): CarBody {
    const i = this.spare.findIndex((body) => body.kind === kind);
    const body = i < 0 ? this.make(kind) : this.spare.splice(i, 1)[0]!;
    body.dress(random);
    return body;
  }

  give(body: CarBody): void {
    body.show(false);
    this.spare.push(body);
  }

  dispose(): void {
    for (const body of this.all) body.dispose();
    for (const levels of this.geometries.values()) for (const geometry of levels) geometry.dispose();
  }

  private make(kind: CarKind): CarBody {
    const body = new CarBody(kind, this.geometries.get(kind.name)!, this.material);
    this.group.add(body.object, body.caster);
    this.all.push(body);
    return body;
  }
}
