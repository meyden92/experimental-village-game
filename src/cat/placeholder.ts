import * as THREE from 'three/webgpu';
import { gallop as gallopAt, strideCycles } from './gait.ts';
import type { Mode } from './motion.ts';

/** Was das Katzenmodell pro Bild wissen muss. */
export interface CatPose {
  mode: Mode;
  /** m/s über dem Boden oder an der Wand */
  speed: number;
  verticalSpeed: number;
  /** rad/s */
  yawRate: number;
  low: boolean;
  /** Steigung in Blickrichtung und quer dazu in rad */
  pitch: number;
  roll: number;
  /** Wahr in dem Bild, in dem die Katze zu miauen beginnt */
  meow: boolean;
  /** Abstand der Kamera in Metern */
  viewDistance: number;
}

/** Das Modell blickt nach +z und steht mit den Pfoten auf y = 0. */
export interface CatModel {
  readonly object: THREE.Object3D;
  update(dt: number, pose: CatPose): void;
  dispose(): void;
}

const FUR = 0xc9772b;
const LIGHT_FUR = 0xead3b0;
const DARK = 0x2a211c;
const BODY_HEIGHT = 0.2;
const LOW_DROP = 0.075;
const LEG_LENGTH = 0.2;
const TAIL_PARTS = 5;

const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Platzhalter aus Grundkörpern in echter Größe, bis das Modell aus Paket 7 da ist. */
export function placeholderCat(): CatModel {
  const geometries: THREE.BufferGeometry[] = [];
  const coat = (color: number) => new THREE.MeshStandardNodeMaterial({ color, roughness: 0.9 });
  const fur = coat(FUR);
  const light = coat(LIGHT_FUR);
  const dark = coat(DARK);

  const part = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => {
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const object = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = BODY_HEIGHT;
  object.add(body);

  part(body, new THREE.CapsuleGeometry(0.062, 0.2, 6, 16).rotateX(Math.PI / 2), fur, 0, 0.005, 0);
  part(body, new THREE.SphereGeometry(0.058, 16, 12).scale(0.95, 1.05, 1.1), light, 0, -0.008, 0.11);

  const head = new THREE.Group();
  head.position.set(0, 0.065, 0.19);
  body.add(head);
  part(body, new THREE.CapsuleGeometry(0.042, 0.06, 4, 12).rotateX(0.95), fur, 0, 0.035, 0.15);
  part(head, new THREE.SphereGeometry(0.052, 20, 16).scale(1, 0.92, 1), fur);
  part(head, new THREE.SphereGeometry(0.024, 12, 10).scale(1.1, 0.8, 1), light, 0, -0.016, 0.044);
  part(head, new THREE.SphereGeometry(0.006, 8, 6), dark, 0, -0.006, 0.067);
  for (const side of [-1, 1]) {
    const ear = part(head, new THREE.ConeGeometry(0.02, 0.042, 4), fur, side * 0.03, 0.055, -0.006);
    ear.rotation.z = -side * 0.25;
    part(head, new THREE.SphereGeometry(0.0085, 10, 8), dark, side * 0.021, 0.01, 0.045);
  }

  const legs = ([[-1, 1], [1, 1], [-1, -1], [1, -1]] as const).map(([side, end]) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.038, 0, end * 0.1);
    body.add(pivot);
    const leg = new THREE.CylinderGeometry(0.02, 0.013, LEG_LENGTH - 0.01, 10).translate(0, -(LEG_LENGTH - 0.01) / 2, 0);
    part(pivot, leg, fur);
    part(pivot, new THREE.SphereGeometry(0.018, 10, 8).scale(1, 0.6, 1.4), light, 0, -LEG_LENGTH + 0.011, 0.008);
    return { pivot, side, end };
  });

  const tail: THREE.Group[] = [];
  let tip: THREE.Object3D = body;
  for (let i = 0; i < TAIL_PARTS; i++) {
    const joint = new THREE.Group();
    joint.position.set(0, i === 0 ? 0.03 : 0, i === 0 ? -0.155 : -0.06);
    tip.add(joint);
    part(joint, new THREE.CapsuleGeometry(0.0145 - i * 0.0012, 0.055, 4, 8).rotateX(Math.PI / 2), i === TAIL_PARTS - 1 ? light : fur, 0, 0, -0.03);
    tail.push(joint);
    tip = joint;
  }

  let phase = 0;
  let time = 0;
  return {
    object,
    update(dt, pose) {
      time += dt;
      const running = gallopAt(pose.speed);
      const moving = Math.min(1, pose.speed / 0.5);
      phase += strideCycles(pose.speed, dt) * Math.PI * 2;

      let pitch = -pose.pitch;
      let roll = -pose.roll - THREE.MathUtils.clamp(pose.yawRate * 0.03, -0.18, 0.18) * moving;
      if (pose.mode === 'climb') [pitch, roll] = [-Math.PI / 2, 0];
      else if (pose.mode !== 'ground') {
        pitch = -Math.atan2(pose.verticalSpeed, Math.max(2.5, pose.speed)) * 0.75;
        roll = 0;
      } else pitch += Math.sin(phase) * 0.1 * running;
      const blend = ease(pose.mode === 'climb' ? 14 : 12, dt);
      body.rotation.x += (pitch - body.rotation.x) * blend;
      body.rotation.z += (roll - body.rotation.z) * blend;
      const height = BODY_HEIGHT - (pose.low && pose.mode === 'ground' ? LOW_DROP : 0);
      const bob = pose.mode === 'ground' ? Math.abs(Math.sin(phase)) * 0.008 * moving : 0;
      body.position.y += (height + bob - body.position.y) * blend;

      for (const { pivot, side, end } of legs) {
        // Gehen und Traben über Kreuz, im Galopp Vorder- und Hinterbeine paarweise
        const trot = side * end > 0 ? 0 : Math.PI;
        const gallop = end > 0 ? 0 : Math.PI * 0.8;
        const swing = Math.sin(phase + THREE.MathUtils.lerp(trot, gallop, running)) * (0.5 + 0.35 * running) * moving;
        const airborne = pose.mode === 'air' || pose.mode === 'leap';
        const angle = airborne ? (end > 0 ? -0.9 : 0.9) : swing;
        pivot.rotation.x += (angle - pivot.rotation.x) * (airborne ? blend : 1);
        // Geduckt knicken die Beine ein; ohne Kniegelenk werden sie hier nur kürzer.
        pivot.scale.y = pose.mode === 'climb' ? 0.55 : body.position.y / BODY_HEIGHT;
      }

      tail.forEach((joint, i) => {
        const lift = pose.mode === 'climb' ? -0.1 : i === 0 ? 0.5 - 0.5 * running : 0.16 * (1 - running);
        joint.rotation.x = lift;
        joint.rotation.y = Math.sin(time * 1.8 - i * 0.7) * 0.12 + THREE.MathUtils.clamp(pose.yawRate * 0.05, -0.25, 0.25);
      });
      head.rotation.x = -body.rotation.x * 0.6 + (pose.mode === 'climb' ? -0.5 : 0);
      head.rotation.y = THREE.MathUtils.clamp(pose.yawRate * 0.08, -0.5, 0.5);
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of [fur, light, dark]) m.dispose();
    },
  };
}
