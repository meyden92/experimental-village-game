import * as THREE from 'three/webgpu';
import type { CatPlayer, Marker } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import type { Block } from '../ui/blocks.ts';
import { Gesture, SCRATCH, type Spot } from './gesture.ts';
import { Marks, markStore, type Mark } from './marks.ts';
import { HEIGHT, Scratches } from './scratches.ts';

export type TerritoryEvent = 'rub' | 'pull' | 'mark';

/** Kopf der Katze: Höhe und Abstand vor der Körpermitte (m) */
const HEAD = { up: 0.24, ahead: 0.24 };
/** So nah am Kopf muss die Stelle sein (m). */
const REACH = 0.3;
/** So hoch muss Holz oder Rinde hinaufgehen, damit sie sich daran aufrichtet (m). */
const TALL = SCRATCH.top + 0.05;
/** Mittlere Höhe der Krallen (m) */
const CLAWS = (SCRATCH.top + SCRATCH.bottom) / 2;
/** Nur eine fast senkrechte Fläche taugt (Sinus der Neigung). */
const UPRIGHT = 0.35;
/** So schnell darf sie höchstens sein, um die Stelle zu bemerken (m/s). */
const CALM = 1.4;
/** Sekunden zwischen zwei Suchen */
const EVERY = 0.15;

const head = new THREE.Vector3();
const probe = new THREE.Vector3();

type Place = Pick<App, 'ground' | 'colliders'>;

/** Pfosten, Wand oder Stamm vor der Nase der Katze, sonst null */
export function spotAt({ colliders }: Place, { x, y, z, yaw }: { x: number; y: number; z: number; yaw: number }): Spot | null {
  const wall = (from: THREE.Vector3, filter: 'all' | 'climbable') => {
    const hit = colliders.closest(from, REACH, filter, true);
    if (!hit || Math.abs(hit.normal.y) > UPRIGHT) return null;
    const normal = hit.normal.setY(0).normalize();
    // Im Inneren eines dünnen Bretts zeigt die Normale von der Katze weg.
    if (normal.x * (x - hit.point.x) + normal.z * (z - hit.point.z) < 0) return null;
    return { point: hit.point.setY(y), normal };
  };
  const nose = () => head.set(x + Math.sin(yaw) * HEAD.ahead, y + HEAD.up, z + Math.cos(yaw) * HEAD.ahead);
  const bark = wall(nose(), 'climbable');
  const high = bark && wall(head.copy(bark.point).setY(y + TALL).addScaledVector(bark.normal, 0.1), 'climbable');
  if (high) {
    // Bäume stehen schräg: Es zählt die Stelle, an der die Krallen ziehen.
    const lean = -high.point.clone().sub(bark.point).dot(bark.normal) / (TALL - HEAD.up);
    const point = bark.point.lerp(high.point, (CLAWS - HEAD.up) / (TALL - HEAD.up));
    return { kind: 'scratch', point, normal: bark.normal, tilt: Math.atan(lean) };
  }
  const post = bark ?? wall(nose(), 'all');
  return post && { kind: 'rub', ...post, tilt: 0 };
}

/** Das Revier im Spiel: verbindet Stellen, Bewegung, Kratzspuren und den gespeicherten Stand. */
export class TerritorySystem implements System, Marker {
  readonly marks: Marks;
  /** Ton und Oberfläche hören hier zu. `block` nur, wenn das Revier zum ersten Mal in ihn reicht. */
  readonly listeners = new Set<(event: TerritoryEvent, at: THREE.Vector3, block: Block | null) => void>();
  /** Unmarkierte Stelle vor der Nase */
  spot: Spot | null = null;
  gaze: THREE.Vector3 | null = null;
  /** Hält anderes die Katze gerade ab, etwa eine Maus? */
  busy: () => boolean = () => false;
  private readonly app: App;
  private readonly player: CatPlayer;
  private readonly scratches = new Scratches();
  private readonly look = new THREE.Vector3();
  private gesture: Gesture | null = null;
  private search = 0;

  constructor(app: App, player: CatPlayer, marks = new Marks(markStore.load())) {
    this.app = app;
    this.player = player;
    this.marks = marks;
    app.scene.add(this.scratches.mesh);
    this.scratches.show(marks.list);
    player.marker = this;
  }

  get guide() {
    return this.gesture?.guide ?? null;
  }

  get rub() {
    return this.gesture?.rub ?? null;
  }

  get claws() {
    return this.gesture?.claws ?? null;
  }

  act(): boolean {
    if (this.gesture) return true;
    this.find();
    const { spot, player: { motion } } = this;
    if (!spot) return false;
    const { position } = motion;
    const gesture = new Gesture(spot, motion.yaw, (side, height, target) => this.grip(spot, position.y, side, height, target), motion.size);
    gesture.tell = (event) => (event === 'mark' ? this.mark(spot) : this.tell('pull', spot));
    this.gesture = gesture;
    this.spot = this.gaze = null;
    if (spot.kind === 'rub') this.tell('rub', spot);
    return true;
  }

  stop(): void {
    this.gesture = null;
  }

  update(dt: number): void {
    if (dt <= 0 || this.player.away) return;
    const { motion } = this.player;
    if (this.gesture) {
      this.gesture.update(dt, motion.position);
      const { point } = this.gesture.spot;
      // Etwa nach einem Sprung über die Karte an einen anderen Ort
      const away = Math.hypot(point.x - motion.position.x, point.z - motion.position.z) > 1.5;
      if (this.gesture.done || away || motion.mode !== 'ground') this.stop();
      return;
    }
    if ((this.search -= dt) > 0) return;
    this.search = EVERY;
    this.find();
    this.gaze = this.spot && this.look.copy(this.spot.point).setY(this.spot.point.y + HEAD.up);
  }

  dispose(): void {
    if (this.player.marker === this) this.player.marker = null;
    this.app.scene.remove(this.scratches.mesh);
    this.scratches.dispose();
  }

  private find(): void {
    const { motion } = this.player;
    const { x, y, z } = motion.position;
    const free = motion.mode === 'ground' && !motion.swimming && !motion.low && motion.speed < CALM && !this.busy() && !this.marks.near(x, z);
    this.spot = free ? spotAt(this.app, { x, y, z, yaw: motion.yaw }) : null;
  }

  private mark({ kind, point, normal, tilt }: Spot): void {
    const mark: Mark = { kind, x: point.x, y: point.y + (kind === 'scratch' ? HEIGHT * (this.player.motion.size - 1) : 0), z: point.z, facing: Math.atan2(normal.x, normal.z), tilt };
    const block = this.marks.add(mark);
    markStore.save(this.marks.list);
    this.scratches.show(this.marks.list);
    for (const listen of this.listeners) listen('mark', point, block);
  }

  private tell(event: TerritoryEvent, { point }: Spot): void {
    for (const listen of this.listeners) listen(event, point, null);
  }

  /** Legt eine Pfote auf die Rinde: von vorn auf den Stamm zu, damit sie auch auf einer Rundung liegt. */
  private grip({ point, normal }: Spot, floor: number, side: number, height: number, target: THREE.Vector3): void {
    // Links der Katze, die zur Fläche schaut
    target.set(point.x - normal.z * side, floor + height, point.z + normal.x * side);
    const hit = this.app.colliders.closest(probe.copy(target).addScaledVector(normal, 0.05), 0.3, 'climbable', true);
    if (hit) target.copy(hit.point);
  }
}
