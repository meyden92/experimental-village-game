import * as THREE from 'three/webgpu';
import { cameraPosition, positionLocal } from 'three/tsl';
import { random } from '../audio/synth.ts';
import { MARKS, type Mark } from './marks.ts';

/** Breite und Höhe der Kratzspur (m) */
const SIZE = [0.1, 0.17] as const;
const PIXELS = [96, 136] as const;
/** Höhe der Mitte über dem Boden: dort, wo die Züge enden (m) */
export const HEIGHT = 0.46;
/** So weit vor der Rinde, damit nichts flimmert (m) */
const LIFT = 0.004;
/** So weit rückt sie zum Auge hin, weil die gezeichnete Rinde je Baum etwas dicker ist als der feste Stamm (m). Im Bild bleibt sie dadurch am selben Fleck. */
const TOWARD = 0.06;

/** Halbmesser der Wölbung: so schmiegt sich die Spur auch an dünne Stämme (m). */
const BEND = 0.085;

function curved(): THREE.PlaneGeometry {
  const plane = new THREE.PlaneGeometry(...SIZE, 6, 1);
  const at = plane.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const angle = at.getX(i) / BEND;
    at.setXYZ(i, Math.sin(angle) * BEND, at.getY(i), (Math.cos(angle) - 1) * BEND);
  }
  plane.computeVertexNormals();
  return plane;
}

/** Helle Riefen im Holz: vier Krallen je Pfote, mehrmals übereinander gezogen */
function grooves(): THREE.DataTexture {
  const [w, h] = PIXELS;
  const depth = new Float32Array(w * h);
  const rnd = random(77);
  for (let pull = 0; pull < 5; pull++) {
    const middle = w * (pull % 2 ? 0.7 : 0.3) + (rnd() - 0.5) * w * 0.12;
    const [from, to] = [h * (0.62 + rnd() * 0.34), h * (0.04 + rnd() * 0.2)];
    const slant = (rnd() - 0.5) * 0.12;
    for (let claw = 0; claw < 4; claw++) {
      const start = middle + (claw - 1.5) * w * 0.075 + (rnd() - 0.5) * 2;
      const force = 0.35 + rnd() * 0.65;
      const [a, b] = [from - Math.abs(claw - 1.5) * 5 - rnd() * 16, to + rnd() * 34];
      for (let y = Math.max(0, Math.floor(b)); y < Math.min(h, a); y++) {
        const t = (a - y) / (a - b);
        const strength = Math.min(1, t * 9) * (1 - t ** 3) * (0.75 + rnd() * 0.25) * force;
        const x = start + (a - y) * slant;
        for (let i = Math.floor(x) - 2; i <= x + 2; i++) {
          if (i < 0 || i >= w) continue;
          const at = y * w + i;
          depth[at] = Math.max(depth[at]!, strength * Math.max(0, 1 - Math.abs(i - x) / 1.7));
        }
      }
    }
  }
  const data = new Uint8Array(w * h * 4);
  depth.forEach((d, i) => data.set([165 + d * 50, 126 + d * 50, 82 + d * 42, Math.min(1, d * 1.35) * 245], i * 4));
  const texture = new THREE.DataTexture(data, w, h);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const place = new THREE.Matrix4();
const turn = new THREE.Quaternion();
const at = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const lean = new THREE.Euler(0, 0, 0, 'YXZ');

/** Zeigt die Kratzspuren an Rinde und Holz, alle in einem Zeichenaufruf. */
export class Scratches {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshStandardNodeMaterial>;

  constructor() {
    const material = new THREE.MeshStandardNodeMaterial({ map: grooves(), transparent: true, depthWrite: false, roughness: 0.85 });
    material.positionNode = positionLocal.add(cameraPosition.sub(positionLocal).normalize().mul(TOWARD));
    this.mesh = new THREE.InstancedMesh(curved(), material, MARKS.most);
    this.mesh.name = 'Kratzspuren';
    this.mesh.count = 0;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  show(marks: readonly Mark[]): void {
    const { mesh } = this;
    const cut = marks.filter((m) => m.kind === 'scratch');
    for (const [i, { x, y, z, facing, tilt = 0 }] of cut.entries()) {
      at.set(x + Math.sin(facing) * LIFT, y + HEIGHT, z + Math.cos(facing) * LIFT);
      mesh.setMatrixAt(i, place.compose(at, turn.setFromEuler(lean.set(-tilt, facing, 0)), ONE));
    }
    mesh.count = cut.length;
    mesh.visible = cut.length > 0;
    mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.map!.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
