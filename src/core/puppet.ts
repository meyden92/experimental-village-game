import * as THREE from 'three/webgpu';

interface Joint {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  /** Drehung des Elternteils in Ruhe, um in Achsen des Modells zu drehen */
  parent: THREE.Quaternion;
  back: THREE.Quaternion;
}

const q = new THREE.Quaternion();
const e = new THREE.Euler();

/** Eigene Kopie eines Modells mit Skelett, deren Knochen sich in Achsen des Modells drehen lassen */
export class Puppet {
  readonly root: THREE.Object3D;
  readonly skins: THREE.SkinnedMesh[] = [];
  private readonly joints = new Map<string, Joint>();

  constructor(template: THREE.Object3D, material: THREE.Material) {
    this.root = template.clone(true);
    const own = new Map<string, THREE.Bone>();
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Bone)) return;
      own.set(o.name, o);
      const parent = o.parent!.getWorldQuaternion(new THREE.Quaternion());
      this.joints.set(o.name, { bone: o, rest: o.quaternion.clone(), parent, back: parent.clone().invert() });
    });
    const sources: THREE.SkinnedMesh[] = [];
    template.traverse((o) => void (o instanceof THREE.SkinnedMesh && sources.push(o)));
    this.root.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      const { skeleton } = sources[this.skins.length]!;
      o.bind(new THREE.Skeleton(skeleton.bones.map((b) => own.get(b.name)!), skeleton.boneInverses), o.bindMatrix);
      o.material = material;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      this.skins.push(o);
    });
  }

  /** Dreht gegenüber der Ruhelage: nicken, wenden, neigen. */
  turn(name: string, x: number, y: number, z: number): void {
    const { bone, rest, parent, back } = this.joints.get(name)!;
    bone.quaternion.copy(back).multiply(q.setFromEuler(e.set(x, y, z, 'YXZ'))).multiply(parent).multiply(rest);
  }

  size(name: string, scale: number): void {
    this.joints.get(name)!.bone.scale.setScalar(scale);
  }
}
