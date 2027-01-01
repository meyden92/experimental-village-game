import type * as THREE from 'three/webgpu';
import type { Mouthing } from '../audio/calls.ts';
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
  /** Wie sich das Maul dabei bewegt */
  mouthing?: Mouthing;
  /** Punkt in der Welt, dem sich Kopf und Ohren zuwenden, etwa eine Maus */
  gaze?: THREE.Vector3 | null;
  /** 0 bis 1: angespannt vor dem Satz auf eine Maus */
  stalk?: number;
  /** Trägt etwas im Maul */
  carry?: boolean;
  /** 0 bis 1: Kopf zum Boden, um etwas zu packen oder abzulegen */
  dip?: number;
  /** Reibt sich im Vorbeigehen an etwas */
  rub?: Rub | null;
  /** Steht aufgerichtet und kratzt: Ziele der Vorderpfoten in der Welt */
  claws?: Claws | null;
  /** Eine Vorderpfote greift nach etwas, die andere trägt */
  paw?: Paw | null;
  /** Legt sich auf Wunsch hin: erst treten, dann liegen, dann schlafen */
  rest?: Repose | null;
  /** Bleibt stehen, statt sich nach einer Weile zu setzen */
  still?: boolean;
  /** Abstand der Kamera in Metern */
  viewDistance: number;
}

export type Repose = 'knead' | 'lie' | 'sleep';

export interface Rub {
  /** 1: Der Pfosten ist links, -1: rechts */
  side: number;
  /** 0 bis 1: Wange und Flanke angedrückt */
  cheek: number;
  flank: number;
}

export interface Paw {
  /** Ziel in der Welt */
  at: THREE.Vector3;
  /** 1: links, -1: rechts */
  side: 1 | -1;
}

export interface Claws {
  left: THREE.Vector3;
  right: THREE.Vector3;
}

/** Das Modell blickt nach +z und steht mit den Pfoten auf y = 0. */
export interface CatModel {
  readonly object: THREE.Object3D;
  update(dt: number, pose: CatPose): void;
  /** Lage der Zähne in der Welt, x zur linken Wange, z nach vorn. Erst nach `update` gültig. */
  mouth?(target: THREE.Matrix4): THREE.Matrix4;
  dispose(): void;
}
