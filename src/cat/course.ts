import * as THREE from 'three/webgpu';
import type { Footing } from '../world/terrain.ts';
import type { ColliderOptions } from './collision.ts';
import type { CatMotion, Intent } from './motion.ts';

/** Testparcours: jede Station prüft eine Fähigkeit der Katze. Läuft von z = 0 nach Süden (+z). */
export interface Piece extends ColliderOptions {
  id: string;
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  color: number;
}

export interface Waypoint {
  /** Name der Station, wenn hier eine beginnt */
  station?: string;
  x: number;
  z: number;
  /** Höhe der Pfoten am Ziel */
  y: number;
  run?: boolean;
  /** Springt zu Beginn des Abschnitts */
  jump?: boolean;
}

const COLOR = { stone: 0xb9b2a3, plaster: 0xe6dcc6, wood: 0x8c6239, roof: 0xa2492f, car: 0x3d6288, bark: 0x5d4a38 };
const FOOTING = new Map<number, Footing>([
  [COLOR.wood, 'wood'],
  [COLOR.bark, 'wood'],
  [COLOR.roof, 'tile'],
  [COLOR.car, 'metal'],
]);
const LEG_TIMEOUT = 12;

export function coursePieces(): Piece[] {
  const pieces: Piece[] = [];
  const add = (
    id: string,
    geometry: THREE.BufferGeometry,
    [x, y, z]: [number, number, number],
    color: number,
    options: ColliderOptions = {},
  ) => {
    pieces.push({ id, geometry, matrix: new THREE.Matrix4().makeTranslation(x, y, z), color, footing: FOOTING.get(color), ...options });
  };
  /** Quader: Mitte in x und z, Unterkante in y */
  const block = (
    id: string,
    [w, h, d]: [number, number, number],
    [x, y, z]: [number, number, number],
    color: number,
    options?: ColliderOptions,
  ) => add(id, new THREE.BoxGeometry(w, h, d), [x, y + h / 2, z], color, options);
  /** Prisma mit Querschnitt [z, y] über die Breite in x */
  const prism = (id: string, outline: [number, number][], width: number, z: number, color: number) => {
    const shape = new THREE.Shape(outline.map(([pz, py]) => new THREE.Vector2(-pz, py)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    geometry.translate(0, 0, -width / 2).rotateY(Math.PI / 2);
    add(id, geometry, [0, 0, z], color);
  };

  block('bordstein', [3, 0.12, 2.5], [0, 0, 4.25], COLOR.stone);

  for (let i = 0; i < 5; i++) {
    const h = 0.17 * (i + 1);
    block(`treppe-auf-${i}`, [1.5, h, 0.28], [0, 0, 7.14 + i * 0.28], COLOR.stone);
    block(`treppe-ab-${i}`, [1.5, h, 0.28], [0, 0, 10.52 - i * 0.28], COLOR.stone);
  }
  block('treppe-podest', [1.5, 0.85, 0.72], [0, 0, 8.76], COLOR.stone);

  prism('dach', [[0, 0], [1.5, 1.5], [3, 0]], 3, 13, COLOR.roof);

  block('gasse-links', [0.3, 0.8, 1.5], [0.24, 0, 18.75], COLOR.plaster);
  block('gasse-rechts', [0.3, 0.8, 1.5], [-0.24, 0, 18.75], COLOR.plaster);

  block('tor', [3, 1.2, 0.05], [0, 0.2, 22], COLOR.wood);

  for (let i = 0; i < 6; i++) {
    add(`pfosten-${i}`, new THREE.CylinderGeometry(0.05, 0.05, 1, 12), [i % 2 ? 0.12 : -0.12, 0.5, 24 + i * 0.5], COLOR.wood, {
      blocksCamera: false,
    });
  }

  block('mauer', [3, 1, 0.24], [0, 0, 29], COLOR.plaster);

  block('zaun-1', [0.04, 1.1, 4], [0, 0, 34], COLOR.wood);
  block('zaun-2', [0.04, 1.1, 2], [0, 0, 38.2], COLOR.wood);

  block('auto-haube', [1.7, 0.85, 1], [0, 0, 42.5], COLOR.car);
  block('auto-dach', [1.7, 1.4, 2], [0, 0, 44], COLOR.car);
  block('garage', [3, 2.6, 3], [0, 0, 47.2], COLOR.plaster);

  add('stamm', new THREE.CylinderGeometry(0.16, 0.2, 3, 16), [0, 1.5, 52], COLOR.bark, { climbable: true });
  block('ast', [0.14, 0.14, 2.3], [0, 2.86, 53.25], COLOR.bark, { blocksCamera: false });

  block('holzzaun', [3, 2.2, 0.04], [0, 0, 57.5], COLOR.wood, { climbable: true });

  block('sackgasse-links', [0.2, 0.8, 1.5], [0.24, 0, 61.75], COLOR.plaster);
  block('sackgasse-rechts', [0.2, 0.8, 1.5], [-0.24, 0, 61.75], COLOR.plaster);
  block('sackgasse-ende', [0.68, 0.8, 0.2], [0, 0, 62.6], COLOR.plaster);

  prism('rinne-1', [[0, 0], [0, 1], [0.1, 1], [0.7, 0]], 3, 65, COLOR.stone);
  prism('rinne-2', [[0, 0], [0.6, 1], [0.7, 1], [0.7, 0]], 3, 65.7, COLOR.stone);

  return pieces;
}

export const COURSE: Waypoint[] = [
  { station: 'Bordstein', x: 0, z: 4.2, y: 0.12 },
  { x: 0, z: 6.4, y: 0 },
  { station: 'Treppe', x: 0, z: 8.8, y: 0.85 },
  { x: 0, z: 11.6, y: 0 },
  { station: 'Dach mit 45 Grad', x: 0, z: 14.2, y: 1.2 },
  { x: 0, z: 17.2, y: 0 },
  { station: 'Gasse mit 18 cm', x: 0, z: 20.5, y: 0 },
  { station: 'Unter dem Tor durch', x: 0, z: 23, y: 0 },
  { station: 'Slalom', x: 0.12, z: 24, y: 0 },
  { x: -0.12, z: 24.5, y: 0 },
  { x: 0.12, z: 25, y: 0 },
  { x: -0.12, z: 25.5, y: 0 },
  { x: 0.12, z: 26, y: 0 },
  { x: -0.12, z: 26.5, y: 0 },
  { x: 0, z: 28.3, y: 0, run: true },
  { station: 'Mauer', x: 0, z: 29, y: 1, jump: true },
  { x: 0, z: 31.3, y: 0 },
  { station: 'Zaun mit 4 cm', x: 0, z: 32.3, y: 1.1, jump: true },
  { x: 0, z: 35.85, y: 1.1 },
  { station: 'Lücke zwischen den Zäunen', x: 0, z: 37.5, y: 1.1, jump: true },
  { x: 0, z: 40.5, y: 0 },
  { x: 0, z: 41.4, y: 0 },
  { station: 'Auto', x: 0, z: 42.5, y: 0.85, jump: true },
  { x: 0, z: 43.6, y: 1.4, jump: true },
  { x: 0, z: 44.7, y: 1.4 },
  { station: 'Garage', x: 0, z: 46.5, y: 2.6, jump: true },
  { x: 0, z: 50, y: 0, run: true },
  { x: 0, z: 51.3, y: 0 },
  { station: 'Baum', x: 0, z: 52, y: 3, jump: true },
  { x: 0, z: 54.2, y: 3 },
  { x: 0, z: 56, y: 0 },
  { x: 0, z: 57.1, y: 0 },
  { station: 'Bretterzaun mit 2,2 m', x: 0, z: 57.5, y: 2.2, jump: true },
  { x: 0, z: 59.5, y: 0 },
  { station: 'Sackgasse', x: 0, z: 62.1, y: 0 },
  { x: 0, z: 60.2, y: 0 },
  { x: 1, z: 61, y: 0 },
  { x: 1, z: 64.3, y: 0, run: true },
  { station: 'Rinne', x: 1, z: 65.05, y: 1, jump: true },
  { x: 1, z: 68, y: 0, jump: true },
];

/** Läuft den Parcours von selbst ab, mit denselben Eingaben wie ein Spieler. */
export class CoursePilot {
  /** Index des Abschnitts, der gerade läuft */
  leg = 0;
  private time = 0;
  private readonly cat: CatMotion;

  constructor(cat: CatMotion) {
    this.cat = cat;
  }

  get done(): boolean {
    return this.leg >= COURSE.length;
  }

  /** Lage der Katze in Worten, für Fehler und Werkzeuge */
  state(): string {
    const at = this.cat.position.toArray().map((v) => v.toFixed(2)).join(' ');
    return `${at}, ${this.cat.mode}`;
  }

  /** Eingabe für den nächsten Schritt. Wirft, wenn ein Abschnitt zu lange dauert. */
  next(dt: number): Intent {
    const { position, mode } = this.cat;
    let goal = COURSE[this.leg];
    if (goal && mode === 'ground' && Math.abs(position.y - goal.y) < 0.12 && Math.hypot(goal.x - position.x, goal.z - position.z) < 0.12) {
      this.leg++;
      this.time = 0;
      goal = COURSE[this.leg];
    }
    if (!goal) return { x: 0, z: 0, run: false, sneak: false, jump: false };
    const jump = goal.jump === true && this.time === 0;
    this.time += dt;
    if (this.time > LEG_TIMEOUT) {
      throw new Error(`Abschnitt ${this.leg} (${goal.station ?? 'weiter'}) hängt bei ${this.state()}`);
    }
    const dx = goal.x - position.x;
    const dz = goal.z - position.z;
    const distance = Math.hypot(dx, dz);
    // Beim Klettern liegt das Ziel fast senkrecht darüber: weiter gegen die Wand drücken.
    const push = mode === 'climb' ? 1 : Math.min(1, distance / 0.3);
    const scale = distance > 0.001 ? push / distance : 0;
    return { x: dx * scale, z: dz * scale, run: goal.run ?? false, sneak: false, jump };
  }
}
