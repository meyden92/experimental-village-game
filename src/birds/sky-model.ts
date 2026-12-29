import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, faceDirection, float, normalize, normalGeometry, positionGeometry, positionPrevious, select, varying, vec3, vec4 } from 'three/tsl';
import type { SkyBird } from './sky-flight.ts';

/** Alle Vögel einer Art am Himmel in einem Netz mit einem Zeichenaufruf. Vorn ist +z, eine halbe Spannweite ist 1. */

type Tint = readonly [number, number, number];
export interface SkyShape {
  /** Halbe Spannweite in m */
  size: number;
  /** Flügel von innen nach außen: Abstand vom Rumpf, Vorderkante, Hinterkante */
  wing: readonly (readonly [out: number, front: number, back: number])[];
  /** Rumpf von vorn nach hinten: Stelle, Dicke */
  body: readonly (readonly [z: number, thick: number])[];
  /** Rechte Hälfte des Schwanzes als Dreiecke aus x und z */
  tail: readonly (readonly [number, number, number, number, number, number])[];
  /** Farben (linear): oben, unten, Kopf, Flügel von unten, Flügelspitze */
  tint: { back: Tint; belly: Tint; head: Tint; under: Tint; tip: Tint };
}

export const SHAPES: Record<'swallow' | 'pigeon', SkyShape> = {
  swallow: {
    size: 0.17,
    wing: [[0.04, 0.24, -0.16], [0.28, 0.33, -0.08], [0.5, 0.3, -0.05], [0.75, 0.12, -0.08], [1, -0.24, -0.27]],
    body: [[0.52, 0.01], [0.42, 0.075], [0.25, 0.105], [0, 0.11], [-0.25, 0.07], [-0.45, 0.025]],
    tail: [[0, -0.32, 0.15, -0.62, 0, -0.55], [0.03, -0.35, 0.24, -1.02, 0.1, -0.55]],
    tint: { back: [0.012, 0.018, 0.045], belly: [0.62, 0.53, 0.42], head: [0.09, 0.02, 0.012], under: [0.2, 0.17, 0.14], tip: [0.02, 0.02, 0.025] },
  },
  pigeon: {
    size: 0.33,
    wing: [[0.06, 0.24, -0.24], [0.3, 0.37, -0.2], [0.55, 0.36, -0.14], [0.8, 0.16, -0.12], [1, -0.1, -0.16]],
    body: [[0.58, 0.012], [0.49, 0.06], [0.36, 0.075], [0.15, 0.13], [-0.12, 0.125], [-0.42, 0.05]],
    tail: [[0, -0.32, 0.17, -0.78, 0, -0.82], [0, -0.32, 0.06, -0.36, 0.17, -0.78]],
    tint: { back: [0.23, 0.215, 0.2], belly: [0.2, 0.185, 0.175], head: [0.075, 0.08, 0.075], under: [0.55, 0.53, 0.5], tip: [0.06, 0.055, 0.052] },
  },
};

/** x, y, z, Größe | Drehung | Flügel, Spitzen, frei, frei */
const STRIDE = 12;
/** Rumpf: Ecken je Ring */
const ROUND = 6;
/** Gemeldete Bewegung, damit die zeitliche Glättung nur das neueste Bild nimmt, siehe src/airlife/wings.ts */
const JUMP = 0.8;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

function shape({ wing, body, tail, tint }: SkyShape): THREE.InstancedBufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  /** Farbe von oben und Flügel (1) oder nicht (0), Farbe von unten */
  const over: number[] = [];
  const under: number[] = [];
  const index: number[] = [];
  const corner = (p: Tint, n: Tint, top: Tint, bottom: Tint, isWing: number) => {
    position.push(...p);
    normal.push(...n);
    over.push(...top, isWing);
    under.push(...bottom);
    return position.length / 3 - 1;
  };
  const up: Tint = [0, 1, 0];
  /** Dreieck, dessen Vorderseite nach oben zeigt */
  const flat = (a: number, b: number, c: number) => {
    const [ax, az, bx, bz, cx, cz] = [a, b, c].flatMap((i) => [position[i * 3]!, position[i * 3 + 2]!]) as [number, number, number, number, number, number];
    index.push(...((bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0 ? [a, b, c] : [a, c, b]));
  };
  for (const side of [1, -1]) {
    const rows = wing.map(([out, front, back], i) => {
      const outer = i / (wing.length - 1) > 0.6;
      return [front, back].map((z) => corner([side * out, 0, z], up, outer || z === back ? tint.tip : tint.back, outer ? tint.tip : tint.under, 1));
    });
    for (let i = 0; i + 1 < rows.length; i++) {
      const [[a, b], [c, d]] = [rows[i]!, rows[i + 1]!] as [[number, number], [number, number]];
      flat(a, b, c);
      flat(b, d, c);
    }
    for (const [x1, z1, x2, z2, x3, z3] of tail) {
      const [a, b, c] = ([[x1, z1], [x2, z2], [x3, z3]] as const).map(([x, z]) => corner([side * x, 0.01, z], up, tint.tip, tint.under, 0)) as [number, number, number];
      flat(a, b, c);
    }
  }
  const start = position.length / 3;
  body.forEach(([z, thick], ring) => {
    for (let k = 0; k < ROUND; k++) {
      const angle = (k / ROUND) * Math.PI * 2;
      const [x, y] = [Math.cos(angle), Math.sin(angle)];
      const color = ring < 2 ? tint.head : y < -0.1 ? tint.belly : tint.back;
      const point = ring === 0 ? 0.8 : ring === body.length - 1 ? -0.4 : 0;
      corner([x * thick, y * thick - 0.01, z], [x, y, point], color, color, 0);
    }
  });
  for (let r = 0; r + 1 < body.length; r++) {
    for (let k = 0; k < ROUND; k++) {
      const [a, b] = [start + r * ROUND + k, start + r * ROUND + ((k + 1) % ROUND)];
      // Die Ringe laufen von vorn nach hinten.
      index.push(a, a + ROUND, b, b, a + ROUND, b + ROUND);
    }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('birdOver', new THREE.Float32BufferAttribute(over, 4));
  geometry.setAttribute('birdUnder', new THREE.Float32BufferAttribute(under, 3));
  geometry.setIndex(index);
  return geometry;
}

const spin = (q: N, v: N): N => v.add(q.xyz.cross(q.xyz.cross(v).add(v.mul(q.w))).mul(2));

export function skyMaterial(): THREE.MeshPhysicalNodeMaterial {
  const material = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.9, specularIntensity: 0.12, side: THREE.DoubleSide });
  material.name = 'Vögel am Himmel';
  material.userData.weather = false;
  const over = attribute('birdOver', 'vec4') as N;
  const facing = varying(vec3(0, 1, 0)) as N;
  material.positionNode = Fn(() => {
    const p = (positionGeometry as N).toVar();
    const [at, turn, look] = ['birdAt', 'birdTurn', 'birdLook'].map((name) => attribute(name, 'vec4') as N);
    const wing = over.w.greaterThan(0.5);
    const side = p.x.sign().toVar();
    const out = p.x.abs().toVar();
    // Die Flügel biegen sich zur Spitze hin.
    const angle = look.x.add(look.y.mul(out.sub(0.3).max(0))).toVar();
    facing.assign(spin(turn, select(wing, vec3(side.mul(angle.sin()).negate(), angle.cos(), 0), normalize(normalGeometry as N))));
    const bent = select(wing, vec3(side.mul(out).mul(angle.cos()), out.mul(angle.sin()).add(0.03), p.z), p);
    const place = spin(turn, bent.mul(at.w)).add(at.xyz).toVar();
    const seen = (cameraViewMatrix as N).mul(vec4(at.xyz, 1)).xyz.toVar();
    const right = vec3(1, 0, 0).transformDirection((cameraViewMatrix as N).transpose());
    const jump = seen.z.abs().mul(JUMP).div((cameraProjectionMatrix as N).element(1).y).mul(select(seen.x.greaterThan(0), float(-1), float(1)));
    (positionPrevious as N).assign(place.add(right.mul(jump)));
    return place;
  })();
  material.normalNode = Fn(() => (cameraViewMatrix as N).mul(vec4(normalize(facing).mul(faceDirection as N), 0)).xyz.normalize())();
  material.colorNode = Fn(() => vec4(select((faceDirection as N).lessThan(0), varying(attribute('birdUnder', 'vec3') as N), varying(over.xyz)) as N, 1))();
  return material;
}

const turn = new THREE.Quaternion();
const angles = new THREE.Euler(0, 0, 0, 'YXZ');

export class SkyMesh {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly size: number;

  constructor(kind: SkyShape, count: number, material: THREE.Material) {
    this.size = kind.size;
    this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(count * STRIDE), STRIDE).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer;
    const geometry = shape(kind);
    ['birdAt', 'birdTurn', 'birdLook'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geometry.instanceCount = count;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  show(birds: readonly SkyBird[], visible: boolean): void {
    this.mesh.visible = visible;
    if (!visible) return;
    const { array } = this.buffer;
    birds.forEach((bird, i) => {
      turn.setFromEuler(angles.set(-bird.climb, bird.yaw, bird.bank));
      const at = i * STRIDE;
      array[at] = bird.x;
      array[at + 1] = bird.y;
      array[at + 2] = bird.z;
      array[at + 3] = this.size;
      turn.toArray(array as unknown as number[], at + 4);
      array[at + 8] = bird.flap;
      array[at + 9] = bird.bend;
    });
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}
