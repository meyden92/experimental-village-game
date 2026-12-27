import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MOVING } from '../core/app.ts';
import type { VoleState } from './vole.ts';

/** Höchstens so viele Schrittzyklen je Sekunde, sonst flimmern die Beine nur noch. */
const MAX_STEPS = 8;
const STRIDE = 0.075;
/** Hier fassen die Zähne der Katze: im Nacken, in Metern im Modell */
const NAPE = new THREE.Vector3(0, 0.036, 0.016);

const { clamp, damp } = THREE.MathUtils;

interface Bone {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  /** Drehung des Elternteils in Ruhe, um in Achsen des Modells zu drehen */
  parent: THREE.Quaternion;
  back: THREE.Quaternion;
}

/** Eine Feldmaus im Bild */
export class VoleBody {
  readonly object = new THREE.Group();
  private readonly bones = new Map<string, Bone>();
  private phase = Math.random();
  private time = Math.random() * 10;
  private hunch = 0;
  private alert = 0;
  private limp = 0;

  constructor(template: THREE.Object3D, material: THREE.Material) {
    const root = template.clone(true);
    const own = new Map<string, THREE.Bone>();
    let source: THREE.SkinnedMesh | null = null;
    template.traverse((o) => void (o instanceof THREE.SkinnedMesh && (source = o)));
    const { skeleton } = source!;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!(o instanceof THREE.Bone)) return;
      own.set(o.name, o);
      const parent = o.parent!.getWorldQuaternion(new THREE.Quaternion());
      this.bones.set(o.name, { bone: o, rest: o.quaternion.clone(), parent, back: parent.clone().invert() });
    });
    root.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      o.bind(new THREE.Skeleton(skeleton.bones.map((b) => own.get(b.name)!), skeleton.boneInverses), o.bindMatrix);
      o.material = material;
      o.castShadow = o.receiveShadow = true;
      // Schatten in der eigenen kleinen Karte der Katze, die jedes Bild neu entsteht
      o.layers.enable(MOVING);
      o.frustumCulled = false;
    });
    this.object.add(root);
    this.object.visible = false;
  }

  /** Bewegt Beine, Rumpf und Kopf. `held` lässt sie schlaff hängen. */
  update(dt: number, state: VoleState, speed: number, held = false): void {
    this.time += dt;
    const { time } = this;
    this.phase += Math.min(MAX_STEPS, speed / STRIDE) * dt;
    const limp = held || state === 'laid' || state === 'caught';
    const stride = limp ? 0 : clamp(speed / 0.6, 0, 1);
    this.hunch = damp(this.hunch, state === 'graze' ? 1 : 0, 8, dt);
    this.alert = damp(this.alert, state === 'freeze' || state === 'emerge' ? 1 : 0, 14, dt);
    this.limp = limp ? 1 : 0;
    const wave = (shift: number) => Math.sin((this.phase + shift) * Math.PI * 2);
    const { hunch, alert } = this;
    const nibble = hunch * Math.sin(time * 38) * 0.035 * (Math.sin(time * 2.3) > -0.3 ? 1 : 0);
    const breath = Math.sin(time * 14) * 0.012 * (1 - this.limp);

    this.turn('hips', wave(0) * 0.12 * stride + hunch * 0.1 - alert * 0.06, 0, 0);
    this.turn('chest', -wave(0.15) * 0.16 * stride + hunch * 0.12 - alert * 0.12 + breath, 0, 0);
    this.turn('head', hunch * 0.3 + nibble - alert * 0.22 + wave(0.3) * 0.06 * stride, (hunch * 0.25 + alert * 0.1) * Math.sin(time * 0.9), 0);
    for (const [name, shift, swing] of [['hindL', 0, 0.75], ['hindR', 0.12, 0.75], ['foreL', 0.5, 0.95], ['foreR', 0.62, 0.95]] as const) {
      this.turn(name, wave(shift) * swing * stride, 0, 0);
    }
    this.turn('tail1', stride * -0.25, Math.sin(time * 1.7) * 0.18, 0);
    this.turn('tail2', stride * -0.1, Math.sin(time * 1.7 - 0.8) * 0.25, 0);
    this.turn('tail3', 0, Math.sin(time * 1.7 - 1.6) * 0.3, 0);
    if (held) {
      const sway = Math.sin(time * 5) * 0.05 * clamp(speed, 0, 1);
      this.turn('hips', -0.75 + sway, 0, 0);
      this.turn('chest', 0, 0, 0);
      this.turn('head', 0.6 + sway, 0, 0.1);
      for (const [name, x] of [['hindL', 0.5], ['hindR', 0.35], ['foreL', 0.3], ['foreR', 0.15]] as const) this.turn(name, x + sway, 0, 0);
      this.turn('tail1', -0.5, 0.1, 0);
      this.turn('tail2', -0.3, 0, 0);
    } else if (limp) {
      this.turn('head', 0.15, 0.25, 0);
      this.turn('hindL', 0.6, 0, 0);
      this.turn('hindR', 0.9, 0, 0);
      this.turn('foreL', -0.5, 0, 0);
      this.turn('foreR', -0.2, 0, 0);
    }
  }

  /** Auf dem Boden. `out` unter 1 steckt sie noch im Loch. */
  stand(x: number, y: number, z: number, yaw: number, pitch: number, out = 1): void {
    const { object } = this;
    object.position.set(x, y - (1 - out) * 0.055, z);
    object.rotation.set(pitch - (1 - out) * 0.9, yaw, 0, 'YXZ');
  }

  /** Liegt auf der Seite. */
  lie(x: number, y: number, z: number, yaw: number): void {
    this.object.position.set(x, y + 0.016, z);
    this.object.rotation.set(0, yaw, 1.45, 'YXZ');
  }

  /** Quer im Maul. `mouth` ist Ort und Lage der Zähne. */
  hang(mouth: THREE.Matrix4): void {
    const { object } = this;
    turn.makeRotationY(Math.PI / 2).premultiply(mouth).multiply(shift.makeTranslation(-NAPE.x, -NAPE.y, -NAPE.z));
    turn.decompose(object.position, object.quaternion, object.scale);
    object.scale.setScalar(1);
  }

  private turn(name: string, x: number, y: number, z: number): void {
    const { bone, rest, parent, back } = this.bones.get(name)!;
    // Drehung in Achsen des Modells: nicken, wenden, neigen
    bone.quaternion.copy(back).multiply(q.setFromEuler(e.set(x, y, z, 'YXZ'))).multiply(parent).multiply(rest);
  }
}

const turn = new THREE.Matrix4();
const shift = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();

export interface VoleAsset {
  body(): VoleBody;
  hole(): THREE.Mesh;
  dispose(): void;
}

export async function loadVoles(): Promise<VoleAsset> {
  const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}hunt/maus.glb`);
  const hole = scene.getObjectByName('loch') as THREE.Mesh;
  hole.removeFromParent();
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8 });
  const geometries = new Set<THREE.BufferGeometry>([hole.geometry]);
  for (const root of [scene, hole]) {
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      geometries.add(o.geometry);
      (o.material as THREE.Material).dispose();
    });
  }
  return {
    body: () => new VoleBody(scene, material),
    hole() {
      const mesh = new THREE.Mesh(hole.geometry, material);
      mesh.receiveShadow = true;
      mesh.visible = false;
      return mesh;
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      material.dispose();
    },
  };
}
