import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { quality } from '../core/quality.ts';
import type { Mode, Sheep } from './herd.ts';

/** Näher als hier (m) steht das feine Modell. */
const FINE = 14 * quality.detail;
const CLIPS: Record<Mode, string> = { graze: 'grasen', raise: 'heben', stand: 'ruhe', lower: 'senken', walk: 'gehen' };
/** Überblenden in den neuen Clip (s) */
const FADE: Record<Mode, number> = { graze: 0.25, raise: 0.4, stand: 0.4, lower: 0.35, walk: 0.35 };
/** Anteil von Hals und Kopf am Blick zur Katze */
const NECK = [['neck1', 0.15], ['neck2', 0.25], ['neck3', 0.25], ['head', 0.35]] as const;
/** Weiter dreht es den Kopf nicht (rad). */
const REACH = 1.15;
const FULL = new THREE.Sphere(new THREE.Vector3(0, 0.45, 0.1), 0.95);

const { clamp, damp } = THREE.MathUtils;
const parent = new THREE.Quaternion();
const back = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/** Ein Schaf im Bild */
export class SheepBody {
  readonly object: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<Mode, THREE.AnimationAction>;
  private readonly fine: THREE.SkinnedMesh[] = [];
  private readonly far: THREE.SkinnedMesh[] = [];
  private readonly neck: (readonly [THREE.Object3D, number])[];
  private mode: Mode;
  private look = 0;

  constructor(template: THREE.Object3D, clips: readonly THREE.AnimationClip[], material: THREE.Material, sheep: Sheep, random: () => number) {
    this.object = clone(template);
    this.object.scale.setScalar(0.94 + random() * 0.1);
    this.object.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      o.material = material;
      o.castShadow = o.receiveShadow = true;
      // Die Hülle der Ruhelage reicht nicht: Beim Grasen und Gehen ragt es darüber hinaus.
      o.boundingSphere = FULL.clone();
      (o.name.endsWith('fern') ? this.far : this.fine).push(o);
    });
    this.neck = NECK.map(([name, share]) => [this.object.getObjectByName(name)!, share]);
    this.mixer = new THREE.AnimationMixer(this.object);
    this.mixer.timeScale = 0.93 + random() * 0.14;
    const action = (mode: Mode) => {
      const made = this.mixer.clipAction(THREE.AnimationClip.findByName(clips as THREE.AnimationClip[], CLIPS[mode])!);
      if (mode === 'raise' || mode === 'lower') {
        made.setLoop(THREE.LoopOnce, 1);
        made.clampWhenFinished = true;
      }
      return made;
    };
    this.actions = { graze: action('graze'), raise: action('raise'), stand: action('stand'), lower: action('lower'), walk: action('walk') };
    this.mode = sheep.mode;
    const first = this.actions[this.mode];
    first.play();
    first.time = random() * first.getClip().duration;
  }

  /** `cat` ist die Richtung zur Katze gegenüber dem Rumpf, null ohne Blick zu ihr. */
  update(dt: number, sheep: Sheep, y: number, pitch: number, distance: number, cat: number | null): void {
    const { object } = this;
    object.position.set(sheep.x, y, sheep.z);
    object.rotation.set(pitch, sheep.yaw, 0, 'YXZ');
    if (sheep.mode !== this.mode) {
      const next = this.actions[sheep.mode];
      const before = this.actions[this.mode];
      // Der Übergang muss mit dem Verhalten enden, gleich wie schnell dieses Schaf sonst ist.
      next.reset().setEffectiveTimeScale(next.loop === THREE.LoopOnce ? 1 / this.mixer.timeScale : 1);
      next.crossFadeFrom(before, FADE[sheep.mode], false).play();
      this.mode = sheep.mode;
    }
    for (const mesh of this.fine) mesh.visible = distance < FINE;
    for (const mesh of this.far) mesh.visible = distance >= FINE;
    this.actions.walk.timeScale = 1 / this.mixer.timeScale;
    this.mixer.update(dt);
    this.look = damp(this.look, cat === null ? 0 : clamp(cat, -REACH, REACH), 3.2, dt);
    if (Math.abs(this.look) < 0.002) return;
    for (const [bone, share] of this.neck) {
      // um die Senkrechte des Tiers, nicht des Knochens
      parent.identity();
      for (let up = bone.parent!; up !== object; up = up.parent!) parent.premultiply(up.quaternion);
      back.copy(parent).invert();
      bone.quaternion.premultiply(parent).premultiply(turn.setFromAxisAngle(UP, this.look * share)).premultiply(back);
    }
  }
}

export interface SheepAsset {
  body(sheep: Sheep, random: () => number): SheepBody;
  dispose(): void;
}

export async function loadSheep(anisotropy = 4): Promise<SheepAsset> {
  const { scene, animations } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}animals/schaf.glb`);
  const geometries = new Set<THREE.BufferGeometry>();
  let source: THREE.MeshStandardMaterial | undefined;
  scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    geometries.add(o.geometry);
    source ??= o.material as THREE.MeshStandardMaterial;
  });
  const { map, normalMap, roughnessMap } = source!;
  for (const texture of [map, normalMap, roughnessMap]) if (texture) texture.anisotropy = anisotropy;
  // Wolle glänzt nicht, deshalb kein Metall aus der Vorlage.
  const material = new THREE.MeshStandardNodeMaterial({ map, normalMap, roughnessMap, roughness: 1, metalness: 0 });
  source!.dispose();
  return {
    body: (sheep, random) => new SheepBody(scene, animations, material, sheep, random),
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const texture of [map, normalMap, roughnessMap]) texture?.dispose();
      material.dispose();
    },
  };
}
