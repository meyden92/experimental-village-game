import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lightOnly } from '../sky/light-only.ts';
import { leapPoint, type Spring } from './motion.ts';

/** Ring mit Pfote, wo die Katze landet, und Punkte auf ihrer Bahn. Meter und Sekunden. */
const MARK = { radius: 0.13, lift: 0.015, ease: 14, appear: 10, vanish: 30, dots: 14, dot: 0.008, height: 0.1, grow: 0.5 };
const LIGHT = [1, 0.93, 0.78] as const;
const DARK = [0.03, 0.025, 0.02] as const;

const UP = new THREE.Vector3(0, 1, 0);

/** Liegt in der Ebene x, y; Zehen zeigen nach +y. Dunkel hinterlegt, damit das Zeichen auch auf hellem Putz zu sehen ist. */
function pawMark(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, [r, g, b]: readonly [number, number, number], alpha: number) => {
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b, alpha]).flat(), 4));
    parts.push(geometry);
  };
  const { radius } = MARK;
  const pads: [number, number, number, number][] = [[0, -0.18, 0.27, 0.22], [-0.33, 0.1, 0.1, 0.14], [-0.12, 0.29, 0.1, 0.15], [0.12, 0.29, 0.1, 0.15], [0.33, 0.1, 0.1, 0.14]];
  const pad = ([x, y, w, h]: (typeof pads)[number], more: number, z: number) => new THREE.CircleGeometry(1, 20).scale((w + more) * radius, (h + more) * radius, 1).translate(x * radius, y * radius, z);
  add(new THREE.RingGeometry(radius * 0.84, radius * 1.06, 48), DARK, 0.45);
  for (const p of pads) add(pad(p, 0.045, 0), DARK, 0.45);
  add(new THREE.RingGeometry(radius * 0.9, radius, 48).translate(0, 0, 0.001), LIGHT, 0.95);
  for (const p of pads) add(pad(p, 0, 0.001), LIGHT, 0.95);
  return mergeGeometries(parts);
}

function plain(name: string): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, opacity: 0 });
  material.name = name;
  material.mrtNode = lightOnly();
  return material;
}

/** Zeigt beim Ausholen, wohin der große Satz geht. */
export class AimMark {
  readonly object = new THREE.Group();
  private readonly paw: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
  private readonly dots: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
  private shown = 0;
  private readonly at = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.object.name = 'sprungziel';
    const material = plain('sprungziel');
    material.vertexColors = true;
    // Dachrinnen und Blätter davor sollen das Ziel nicht verdecken.
    material.depthTest = false;
    this.paw = new THREE.Mesh(pawMark(), material);
    const dot = plain('sprungbahn');
    dot.color.setRGB(...LIGHT);
    this.dots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), dot, MARK.dots);
    for (const mesh of [this.paw, this.dots]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      this.object.add(mesh);
    }
    this.object.visible = false;
  }

  update(dt: number, spring: Spring | null, camera: THREE.Camera, size: number): void {
    const { paw, dots, at, up } = this;
    this.shown = THREE.MathUtils.damp(this.shown, spring ? 1 : 0, spring ? MARK.appear : MARK.vanish, dt);
    this.object.visible = this.shown > 0.02;
    if (!this.object.visible) this.shown = 0;
    paw.material.opacity = this.shown;
    dots.material.opacity = this.shown * 0.8;
    if (!spring) return;
    // Springt das Ziel weit weg, gleitet das Zeichen nicht erst hinüber.
    const share = this.shown < 0.3 || at.distanceTo(spring.landing) > 1 ? 1 : 1 - Math.exp(-MARK.ease * dt);
    at.lerp(spring.landing, share);
    up.lerp(spring.normal, share).normalize();
    const ahead = v.subVectors(spring.landing, spring.leap.from).setY(0);
    if (ahead.lengthSq() < 1e-4) ahead.set(0, 0, 1);
    const distance = camera.position.distanceTo(at);
    // Aus der Ferne etwas größer, damit das Zeichen auf einem Dach lesbar bleibt.
    const scale = size * THREE.MathUtils.clamp(distance / 2.5, 1, 1 + MARK.grow);
    // Von unten sähe man das liegende Zeichen nicht: Es richtet sich an der Kante auf, der Kamera zu.
    const above = (camera.position.y - at.y) / Math.max(distance, 0.01);
    const stand = 1 - THREE.MathUtils.smoothstep(above, -0.05, 0.25);
    paw.position.copy(at);
    if (spring.ledge) paw.position.lerp(spring.ledge.edge, stand);
    const normal = n.subVectors(camera.position, paw.position).setY(0).normalize().lerp(up, 1 - stand).normalize();
    const toes = ahead.normalize().lerp(UP, stand).addScaledVector(normal, -ahead.dot(normal)).normalize();
    paw.quaternion.setFromRotationMatrix(m.makeBasis(side.crossVectors(toes, normal), toes, normal));
    paw.position.addScaledVector(normal, MARK.lift).addScaledVector(UP, MARK.radius * 1.2 * scale * stand);
    paw.scale.setScalar(scale);
    for (let i = 0; i < MARK.dots; i++) {
      const t = (i + 1.5) / (MARK.dots + 0.5);
      leapPoint(spring.leap, spring.leap.duration * t, v).addScaledVector(UP, MARK.height * size);
      dots.setMatrixAt(i, m.makeScale(MARK.dot, MARK.dot, MARK.dot).setPosition(v));
    }
    dots.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const mesh of [this.paw, this.dots]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.dots.dispose();
  }
}

const v = new THREE.Vector3();
const n = new THREE.Vector3();
const side = new THREE.Vector3();
const m = new THREE.Matrix4();
