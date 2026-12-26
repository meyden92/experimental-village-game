import type * as THREE from 'three/webgpu';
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
  /** Schwimmt: Der Wasserspiegel liegt `WATERLINE` über den Pfoten. */
  swim?: boolean;
  /** Geht in die Hocke, gleich folgt der Sprung */
  gather?: boolean;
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
