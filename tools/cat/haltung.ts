/** Zeichnet die Haltungen der Katze als Strichfiguren und misst, ob Pfoten rutschen: node tools/cat/haltung.ts <aus.svg> */
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { Animator, type Rest } from '../../src/cat/model/animator.ts';
import { scaledPose } from '../../src/cat/model/scale.ts';
import { Rig } from '../../src/cat/model/rig.ts';
import type { CatPose } from '../../src/cat/cat-model.ts';

/** Liest nur das Skelett, dafür braucht es keinen Browser. */
export function skeleton(path = 'public/cat/cat.glb'): { root: THREE.Object3D; bones: Map<string, THREE.Bone> } {
  const file = readFileSync(path);
  const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString()) as {
    nodes: { name: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
    skins: { joints: number[] }[];
    scenes: { nodes: number[] }[];
  };
  const joints = new Set(json.skins[0]!.joints);
  const bones = new Map<string, THREE.Bone>();
  const build = (i: number): THREE.Object3D => {
    const node = json.nodes[i]!;
    const object = joints.has(i) ? new THREE.Bone() : new THREE.Object3D();
    object.name = node.name;
    if (node.translation) object.position.fromArray(node.translation);
    if (node.rotation) object.quaternion.fromArray(node.rotation);
    if (node.scale) object.scale.fromArray(node.scale);
    if (object instanceof THREE.Bone) bones.set(node.name, object);
    for (const child of node.children ?? []) object.add(build(child));
    return object;
  };
  const root = new THREE.Group();
  for (const i of json.scenes[0]!.nodes) root.add(build(i));
  return { root, bones };
}

export const STILL_POSE: CatPose = { mode: 'ground', speed: 0, verticalSpeed: 0, yawRate: 0, low: false, pitch: 0, roll: 0, meow: false, viewDistance: 2 };

export interface Trial {
  pose?: Partial<CatPose>;
  seconds: number;
  /** Bilder je Sekunde, ohne Angabe 60 */
  fps?: number;
  /** Was sich an der Haltung mit der Zeit ändert */
  during?: (t: number) => Partial<CatPose>;
  rest?: Rest;
  /** Größe gegenüber der gebauten Katze, umgerechnet wie in src/cat/model/index.ts */
  size?: number;
  groundAt?: (x: number, z: number, y: number) => number;
  each?: (t: number, object: THREE.Object3D, animator: Animator, bones: Map<string, THREE.Bone>) => void;
}

/** Lässt die Katze eine Zeit lang laufen oder ruhen. Stufen gleicht sie aus wie `CatPlayer`. */
export function run({ pose, seconds, fps = 60, during, rest, size = 1, groundAt = () => 0, each }: Trial) {
  const { root, bones } = skeleton();
  const object = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.matrixAutoUpdate = false;
  object.add(tilt.add(root));
  const animator = new Animator(new Rig(root, bones), { groundAt: (x, z, y) => groundAt(x * size, z * size, y * size) / size, random: () => 0.5 });
  animator.hold = rest ?? null;
  object.scale.setScalar(size);
  const model = new THREE.Object3D();
  const full = { ...STILL_POSE, ...pose };
  const dt = 1 / fps;
  for (let t = 0; t < seconds; t += dt) {
    Object.assign(full, during?.(t));
    object.rotation.y += full.yawRate * dt;
    if (full.mode === 'climb') object.position.y += full.speed * dt;
    else object.position.add(new THREE.Vector3(Math.sin(object.rotation.y), 0, Math.cos(object.rotation.y)).multiplyScalar(full.speed * dt));
    object.position.y = full.mode === 'ground' ? THREE.MathUtils.damp(object.position.y, groundAt(object.position.x, object.position.z, object.position.y), full.pitch ? 1e3 : 14, dt) : object.position.y + full.verticalSpeed * dt;
    model.position.copy(object.position).divideScalar(size);
    model.rotation.copy(object.rotation);
    animator.update(dt, scaledPose(full, size), model);
    tilt.matrix.copy(animator.tilt);
    object.updateMatrixWorld(true);
    each?.(t, object, animator, bones);
  }
  return { object, animator, bones };
}

if (import.meta.main) {
  const out = process.argv[2] ?? 'haltung.svg';
  const parts: string[] = [];
  const CELL = 260;
  const draw = (column: number, row: number, label: string, object: THREE.Object3D, bones: Map<string, THREE.Bone>) => {
    const inverse = object.matrixWorld.clone().invert();
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
    const place = (p: THREE.Vector3) => [column * CELL + CELL / 2 + (p.z + 0.06) * 320, row * CELL + CELL - 60 - p.y * 320];
    parts.push(`<text x="${column * CELL + 8}" y="${row * CELL + 16}" font-size="13">${label}</text><path d="M${column * CELL} ${row * CELL + CELL - 60}h${CELL}" stroke="#999"/>`);
    for (const bone of bones.values()) {
      if (!(bone.parent instanceof THREE.Bone) || /^(lid|eye|root)/.test(bone.name) || bone.parent.name === 'root') continue;
      const [a, b] = [place(at(bone.parent)), place(at(bone))];
      const color = /L$/.test(bone.name) ? '#c33' : /R$/.test(bone.name) ? '#36c' : '#222';
      parts.push(`<path d="M${a.join(' ')}L${b.join(' ')}" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`);
    }
  };
  let row = 0;
  const gaits: [string, Partial<CatPose>][] = [
    ['Schleichen 0.6', { speed: 0.6, low: true }], ['Schritt 0.8', { speed: 0.8 }], ['Trab 2.2', { speed: 2.2 }], ['Galopp 6.5', { speed: 6.5 }], ['Klettern', { mode: 'climb', speed: 1 }],
  ];
  for (const [name, pose] of gaits) {
    const speed = pose.speed!;
    const slip = [0, 0, 0, 0];
    let shots = 0;
    const last: (THREE.Vector3 | null)[] = [null, null, null, null];
    const names = ['toesL', 'fingersL', 'toesR', 'fingersR'];
    const { strideLength } = await import('../../src/cat/gait.ts');
    const cycle = (name === 'Klettern' ? 0.3 : strideLength(speed)) / speed;
    run({ pose, seconds: 2 + cycle, each(t, object, animator, bones) {
      const feet = (animator as unknown as { stepper: { feet: { planted: boolean }[] } }).stepper.feet;
      if (t < 1) return;
      names.forEach((n, i) => {
        const p = bones.get(n)!.getWorldPosition(new THREE.Vector3());
        if (last[i] && feet[i]!.planted) slip[i] = Math.max(slip[i]!, p.distanceTo(last[i]!));
        last[i] = feet[i]!.planted ? p : null;
      });
      if (t >= 2 + (shots * cycle) / 6 && shots < 6) draw(shots++, row, `${name} ${Math.round((shots * 100) / 6)}%`, object, bones);
    } });
    console.log(name, 'größter Rutscher je Bild in mm:', slip.map((s) => (s * 1000).toFixed(2)).join(' '));
    row++;
  }
  (['stand', 'sit', 'lie', 'groom'] as Rest[]).forEach((rest, i) => {
    const { object, bones } = run({ seconds: 5, rest });
    draw(i, row, rest, object, bones);
  });
  let air = run({ pose: { mode: 'leap', speed: 2, verticalSpeed: 2.5 }, seconds: 0.25 });
  draw(4, row, 'Absprung', air.object, air.bones);
  air = run({ pose: { mode: 'air', speed: 2, verticalSpeed: -3 }, seconds: 0.4 });
  draw(5, row, 'Fallen', air.object, air.bones);
  writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" width="${6 * CELL}" height="${(row + 1) * CELL}"><rect width="100%" height="100%" fill="#fff"/>${parts.join('')}</svg>`);
}
