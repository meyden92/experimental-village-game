import * as THREE from 'three/webgpu';
import { color, float, mix, normalize, normalView, mx_noise_float, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MOVING, OWN_ARMS } from '../../core/app.ts';
import { hairGeometry, hairMaterial } from './hairs.ts';
import { Rig } from './rig.ts';
import { armSkin } from './arms.ts';
import { Shapes } from './shapes.ts';
import { Coat } from './coat.ts';
import { tones } from './coat-mix.ts';
import { FurLength } from './fur-length.ts';
import { RED_CAT, type CatLook, type EyeColor } from '../look.ts';
import { calm, FUR, furMaterial, skinMaterial, strandTexture, type FurMaterial } from './fur.ts';

const PATH = `${import.meta.env.BASE_URL}cat/`;
/** Die längsten Haare im Modell; das Farbattribut speichert die Länge als Anteil davon. */
const MAX_FUR = 0.02;
/** Der Ausschnitt des Augapfels, den die Augentextur zeigt */
const EYE_SPAN = 0.6;
/** Bernstein ist gemalt. */
const EYE_COLORS: Record<Exclude<EyeColor, 'amber'>, number> = { copper: 0xe8a045, green: 0x9fc061, blue: 0x6fb0e6 };
/** Helligkeit des Lichtpunkts im Auge */
const GLINT = 0.9;

export interface CatAsset {
  /** Blickt nach +z, Pfoten auf y = 0 */
  root: THREE.Object3D;
  skin: THREE.SkinnedMesh;
  fur: THREE.SkinnedMesh;
  hairs: THREE.SkinnedMesh;
  furMaterial: FurMaterial;
  bones: Map<string, THREE.Bone>;
  rig: Rig;
  /** Die Vorderbeine im Blick aus ihren Augen, mit eigenem Skelett */
  arms: { root: THREE.Object3D; fur: THREE.SkinnedMesh; rig: Rig };
  /** Nur noch der Schatten der Katze ist zu sehen. */
  hide(on: boolean): void;
  shapes: Shapes;
  /** Zieht der Katze ein anderes Fell an. Fertig, sobald es zu sehen ist. */
  dress(look: CatLook): Promise<void>;
  /** Der Katzen-Editor ist zu. */
  settle(): void;
  dispose(): void;
}

async function image(loader: THREE.TextureLoader, name: string, anisotropy: number): Promise<THREE.Texture> {
  const map = await loader.loadAsync(`${PATH}${name}`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = anisotropy;
  return map;
}

/** Liest Strichrichtung und Haarlänge aus dem Farbattribut des Modells. */
function readFur(geometry: THREE.BufferGeometry): void {
  const packed = geometry.getAttribute('color');
  const count = packed.count;
  const tangent = new Float32Array(count * 4);
  const length = new Float32Array(count * 2);
  const direction = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    direction.set(packed.getX(i), packed.getY(i), packed.getZ(i)).multiplyScalar(2).subScalar(1).normalize();
    tangent.set([direction.x, direction.y, direction.z, 1], i * 4);
    length[i * 2] = length[i * 2 + 1] = packed.getW(i) * MAX_FUR;
  }
  geometry.setAttribute('tangent', new THREE.BufferAttribute(tangent, 4));
  geometry.setAttribute('furLength', new THREE.BufferAttribute(length, 2));
  geometry.deleteAttribute('color');
}

/** Die Vorderbeine noch einmal für sich, mit denselben Materialien: So stimmen Farbe, Muster, Felllänge und Nässe von selbst, und beim Umschalten entsteht kein Shader neu. */
function buildArms(root: THREE.Object3D, body: THREE.SkinnedMesh, furLayer: THREE.Material) {
  const bones = new Map<string, THREE.Bone>();
  const extra: THREE.Object3D[] = [];
  let own: THREE.SkinnedMesh | undefined;
  root.traverse((o) => {
    if (o instanceof THREE.Bone) bones.set(o.name, o);
    else if (o instanceof THREE.SkinnedMesh) own = o;
    else if (o instanceof THREE.Mesh) extra.push(o);
  });
  for (const part of extra) part.removeFromParent();
  const { skeleton, bindMatrix } = own!;
  const parent = own!.parent!;
  own!.removeFromParent();
  const rig = new Rig(root, bones);
  const rest = (name: string) => rig.get(name).rest;
  const skin = armSkin(body.geometry, skeleton.bones, { arm: rest('armL'), forearm: rest('forearmL'), hand: rest('handL') });
  const add = (name: string, shape: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]) => {
    const mesh = new THREE.SkinnedMesh(shape, material);
    mesh.name = name;
    mesh.bind(skeleton, bindMatrix);
    mesh.position.copy(body.position);
    mesh.quaternion.copy(body.quaternion);
    mesh.scale.copy(body.scale);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.layers.set(OWN_ARMS);
    parent.add(mesh);
    return mesh;
  };
  add('arme', skin, body.material);
  const fur = add('arme-fell', skin, furLayer);
  return { root, fur, rig, skin };
}

export async function loadCat(sun: THREE.Vector3, anisotropy = 4): Promise<CatAsset> {
  const images = new THREE.TextureLoader();
  const [gltf, painted, eye, corrections] = await Promise.all([
    new GLTFLoader().loadAsync(`${PATH}cat.glb`),
    image(images, 'coat.webp', anisotropy),
    image(images, 'eye.webp', anisotropy),
    new THREE.FileLoader().setResponseType('arraybuffer').loadAsync(`${PATH}shapes.bin`) as Promise<ArrayBuffer>,
  ]);
  const coat = new Coat(painted, PATH);
  const root = gltf.scene;
  const bones = new Map<string, THREE.Bone>();
  let skin: THREE.SkinnedMesh | undefined;
  const parts: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Bone) bones.set(o.name, o);
    else if (o instanceof THREE.SkinnedMesh) skin = o;
    else if (o instanceof THREE.Mesh) parts.push(o);
  });
  if (!skin) throw new Error('cat.glb enthält keinen Körper');
  readFur(skin.geometry);

  const plain = (color: number, roughness: number) => new THREE.MeshStandardNodeMaterial({ color, roughness });
  const iris = new THREE.MeshStandardNodeMaterial({ roughness: 0.3 });
  const eyeUv = uv().sub(0.5).div(EYE_SPAN).add(0.5);
  // Das Oberlid wirft einen weichen Schatten auf das Auge.
  const brow = smoothstep(0.05, 0.2, float(0.5).sub(uv().y));
  const irisColor = (texture(eye, eyeUv) as unknown as THREE.Node<'vec4'>).rgb;
  // Andere Augenfarben behalten Zeichnung und Helligkeit der gemalten Iris.
  const eyeTint = uniform(new THREE.Color(EYE_COLORS.copper));
  const eyeTinted = uniform(0);
  iris.colorNode = mix(irisColor, eyeTint.mul(irisColor.r.mul(0.65).add(irisColor.g.mul(0.55))), eyeTinted).mul(float(1).sub(brow.mul(0.7)));
  // Der helle Himmel über der Katze spiegelt sich als weicher Punkt, ohne ihn wirkt das Auge flach.
  const glint = smoothstep(0.975, 0.997, normalView.dot(normalize(vec3(-0.3, 0.42, 0.86))));
  iris.emissiveNode = vec3(0.85, 0.92, 1).mul(glint.mul(GLINT));
  // Aus der Ferne sind die Haare im Ohr schmaler als ein Bildpunkt und zerfallen. Sie ziehen sich deshalb zur Wurzel zurück.
  const tuft = plain(0xe9cfae, 0.8);
  tuft.maskNode = uv().y.greaterThan(calm());
  // Kurzes Fell wie rund ums Auge, in feinen Strichen vom Rand weg. Am Rand die dunkle Lidkante.
  const lid = plain(0xffffff, 0.85);
  const inward = float(1).sub(uv().y);
  const bow = uv().x.add(mx_noise_float(vec2(uv().x.mul(9), inward.mul(5))).mul(0.02));
  const hair = mx_noise_float(vec2(bow.mul(70), inward.mul(7))).mul(0.6).add(mx_noise_float(vec2(bow.mul(170), inward.mul(13))).mul(0.6));
  const lidTone = uniform(new THREE.Color(0xdca67e));
  const lidDeep = uniform(new THREE.Color(0xb8764e));
  const fell = mix(lidTone, lidDeep, smoothstep(0.12, 0.5, inward)).mul(hair.mul(0.42).add(0.97));
  lid.colorNode = mix(color(0x3a1d0e), fell, smoothstep(0.03, 0.1, inward.add(hair.mul(0.03))));
  const kinds: [RegExp, THREE.Material][] = [
    [/^auge/, iris],
    [/^lid/, lid],
    [/^barthaare/, plain(0xf2eee6, 0.35)],
    [/^ohrhaare/, tuft],
    [/^zunge/, plain(0xb5585a, 0.4)],
    [/^zaehne/, plain(0xeee6d2, 0.25)],
  ];
  for (const part of parts) {
    (part.material as THREE.Material).dispose();
    part.material = kinds.find(([name]) => name.test(part.name))![1];
    part.receiveShadow = true;
    part.castShadow = false;
  }

  (skin.material as THREE.Material).dispose();
  skin.material = skinMaterial(coat);
  skin.castShadow = skin.receiveShadow = true;
  // Ein zweites Skelett in Ruhehaltung, bevor Fell und Haare dazukommen
  const armRoot = clone(root);
  skin.layers.enable(MOVING);
  const strands = strandTexture();
  const furLayer = furMaterial(coat, strands);
  const fur = new THREE.SkinnedMesh(skin.geometry, furLayer.material);
  fur.name = 'fell';
  fur.bind(skin.skeleton, skin.bindMatrix);
  fur.position.copy(skin.position);
  fur.quaternion.copy(skin.quaternion);
  fur.scale.copy(skin.scale);
  fur.count = FUR.shells.near;
  fur.receiveShadow = true;
  skin.parent!.add(fur);
  const hairLayer = hairMaterial(coat, furLayer.sway, sun);
  const hairs = new THREE.SkinnedMesh(hairGeometry(skin.geometry), hairLayer);
  const furLengths = new FurLength();
  for (const [geometry, name, items] of [[skin.geometry, 'furLength', [0, 1]], [hairs.geometry, 'hair', [0, 3]]] as const) {
    furLengths.add(geometry.getAttribute('position') as THREE.BufferAttribute, geometry.getAttribute(name) as THREE.BufferAttribute, [...items]);
  }
  hairs.name = 'deckhaare';
  hairs.bind(skin.skeleton, skin.bindMatrix);
  hairs.position.copy(skin.position);
  hairs.quaternion.copy(skin.quaternion);
  hairs.scale.copy(skin.scale);
  hairs.receiveShadow = true;
  skin.parent!.add(hairs);
  // Die Hülle der Ruhehaltung passt nicht zu gestreckten Sprüngen.
  skin.frustumCulled = fur.frustumCulled = hairs.frustumCulled = false;

  const arms = buildArms(armRoot, skin, fur.material as THREE.Material);
  furLengths.add(arms.skin.getAttribute('position') as THREE.BufferAttribute, arms.skin.getAttribute('furLength') as THREE.BufferAttribute, [0, 1]);

  const rig = new Rig(root, bones);
  const shapes = new Shapes(corrections, skin.geometry, rig);
  shapes.attach(skin.material as THREE.NodeMaterial);
  shapes.attach(furLayer.material);
  shapes.attach(hairLayer, true);

  return {
    root,
    rig,
    shapes,
    skin,
    fur,
    hairs,
    furMaterial: furLayer,
    bones,
    arms,
    hide(on) {
      if (on) skin!.layers.disable(0);
      else skin!.layers.enable(0);
      fur.visible = !on;
      hairs.visible &&= !on;
      for (const part of parts) part.visible = !on;
    },
    async dress(look) {
      await coat.wear(look);
      const red = look.color === RED_CAT.color && look.pattern === RED_CAT.pattern;
      const { lid: light, lidDeep: deep, tuft: inner, dark } = tones(look);
      if (red) {
        lidTone.value.set(0xdca67e);
        lidDeep.value.set(0xb8764e);
        tuft.color.set(0xe9cfae);
      } else {
        lidTone.value.setRGB(...light, THREE.SRGBColorSpace);
        lidDeep.value.setRGB(...deep, THREE.SRGBColorSpace);
        tuft.color.setRGB(...inner, THREE.SRGBColorSpace);
      }
      coat.dark.value = red ? 0 : dark;
      eyeTinted.value = look.eyes === 'amber' ? 0 : 1;
      if (look.eyes !== 'amber') eyeTint.value.set(EYE_COLORS[look.eyes]);
      furLengths.set(look.fur / 100);
    },
    settle: () => coat.rest(),
    dispose() {
      skin!.geometry.dispose();
      shapes.dispose();
      hairs.geometry.dispose();
      arms.skin.dispose();
      hairs.material.dispose();
      for (const part of parts) part.geometry.dispose();
      for (const [, material] of kinds) material.dispose();
      (skin!.material as THREE.Material).dispose();
      furLayer.material.dispose();
      for (const map of [coat, eye, strands]) map.dispose();
    },
  };
}
