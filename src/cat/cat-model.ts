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
  /** 0 bis 1: holt zum großen Satz aus */
  coil?: number;
  /** Greift im Flug nach einer Kante und zieht sich daran hoch */
  hang?: Haul | null;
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

export interface Haul {
  /** Griff der Vorderpfoten auf der Kante, in der Welt */
  left: THREE.Vector3;
  right: THREE.Vector3;
  /** 0 bis 1: So nah sind die Pfoten der Kante, am Ende des Flugs 1. */
  grasp: number;
  /** 0 hängt, 1 steht oben */
  pull: number;
}

export interface Claws {
  left: THREE.Vector3;
  right: THREE.Vector3;
}

/** Blick aus den Augen der Katze */
export interface Inside {
  yaw: number;
  /** nach unten positiv, rad */
  tilt: number;
  /** Senkrechter Bildwinkel, rad */
  fov: number;
  /** Höhe der Pfoten in der Welt */
  floor: number;
  core: THREE.Vector3;
  /** Zeigt von der Fläche weg, an der sie klettert */
  wall: THREE.Vector3;
  /** So weit ist vor dem Auge Platz, in Metern */
  free: number;
}

/** Das Modell blickt nach +z und steht mit den Pfoten auf y = 0. */
export interface CatModel {
  readonly object: THREE.Object3D;
  update(dt: number, pose: CatPose): void;
  /** Lage der Zähne in der Welt, x zur linken Wange, z nach vorn. Erst nach `update` gültig. */
  mouth?(target: THREE.Matrix4): THREE.Matrix4;
  /** Nach `update` und der Kamera: zeigt statt der Katze nur ihre Vorderbeine, wie sie sie selbst sieht. Den Schatten wirft weiter die ganze Katze. */
  lookOut?(dt: number, eye: THREE.Vector3, inside: Inside | null): void;
  dispose(): void;
}
