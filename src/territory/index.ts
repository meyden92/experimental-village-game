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
/** Steckt die Nase schon in der Rinde, zählt, was von Brust und Körpermitte aus vor ihr liegt: Abstände vor der Körpermitte (m) */
const CHEST = [0.12, 0];
/** So weit vorn muss es dann liegen (Kosinus zur Blickrichtung). An dünnen Stämmen gleitet sie leicht vorbei, darum gilt Rinde auch neben ihr. */
const FACING = { all: 0.5, climbable: -0.3 };
/** So hoch muss Holz oder Rinde hinaufgehen, damit sie sich daran aufrichtet (m). */
const TALL = SCRATCH.top + 0.05;
/** Mittlere Höhe der Krallen (m) */
const CLAWS = (SCRATCH.top + SCRATCH.bottom) / 2;
/** Nur eine fast senkrechte Fläche taugt (Sinus der Neigung). */
const UPRIGHT = 0.35;
/** So schnell darf sie höchstens sein, um die Stelle zu bemerken (m/s). */
const CALM = 1.4;
/** Näher beieinander ist es derselbe Stamm (m). */
const SAME = 1;
/** Sekunden zwischen zwei Suchen */
const EVERY = 0.15;

const head = new THREE.Vector3();
const probe = new THREE.Vector3();

type Place = Pick<App, 'ground' | 'colliders'>;

/** Pfosten, Wand oder Stamm vor der Nase der Katze, sonst null. `size` ist die Größe der Katze. */
export function spotAt({ colliders }: Place, { x, y, z, yaw, size = 1 }: { x: number; y: number; z: number; yaw: number; size?: number }): Spot | null {
  const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
  /** `seen`: waagrechter Ort, von dem aus die Fläche zu sehen sein muss */
  const wall = (from: THREE.Vector3, filter: 'all' | 'climbable', seen = { x, z }) => {
    const hit = colliders.closest(from, REACH * size, filter, true);
    if (!hit || hit.roams || Math.abs(hit.normal.y) > UPRIGHT) return null;
    const normal = hit.normal.setY(0).normalize();
    // Im Inneren eines Stamms oder dünnen Bretts zeigt die Normale von der Katze weg.
    if (normal.x * (seen.x - hit.point.x) + normal.z * (seen.z - hit.point.z) < 0) return null;
    return { point: hit.point.setY(y), normal };
  };
  const ahead = (filter: 'all' | 'climbable') => {
    const from = (way: number) => wall(head.set(x + fx * way * size, y + HEAD.up * size, z + fz * way * size), filter);
    const nose = from(HEAD.ahead);
    if (nose) return nose;
    for (const way of CHEST) {
      const found = from(way);
      if (!found) continue;
      const [dx, dz] = [found.point.x - x, found.point.z - z];
      if (dx * fx + dz * fz >= FACING[filter] * Math.hypot(dx, dz)) return found;
    }
    return null;
  };
  const bark = ahead('climbable');
  const [up, tall, claws] = [HEAD.up * size, TALL * size, CLAWS * size];
  // Von dicht vor der Rinde aus, denn weiter oben kann ein Stamm sich wegdrehen.
  const above = bark && head.copy(bark.point).setY(y + tall).addScaledVector(bark.normal, 0.1);
  const high = bark && above && wall(above, 'climbable', above);
  if (high) {
    // Bäume stehen schräg: Es zählt die Stelle, an der die Krallen ziehen.
    const lean = -high.point.clone().sub(bark.point).dot(bark.normal) / (tall - up);
    const point = bark.point.lerp(high.point, (claws - up) / (tall - up));
    return { kind: 'scratch', point, normal: bark.normal, tilt: Math.atan(lean) };
  }
  const post = bark ?? ahead('all');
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
  /** Stamm, an dem es schon nach ihr riecht: Kratzen geht auch dort. */
  private known: Spot | null = null;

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
    const { player: { motion } } = this;
    const spot = this.spot ?? this.known;
    if (!spot) return false;
    const { position } = motion;
    const gesture = new Gesture(spot, motion.yaw, (side, height, target) => this.grip(spot, position.y, side, height, target), motion.size);
    gesture.tell = (event) => (event === 'mark' ? this.mark(spot) : this.tell('pull', spot));
    this.gesture = gesture;
    this.spot = this.known = this.gaze = null;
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
    const free = motion.mode === 'ground' && !motion.swimming && !motion.low && motion.speed < CALM && !this.busy();
    const found = free ? spotAt(this.app, { x, y, z, yaw: motion.yaw, size: motion.size }) : null;
    const fresh = found !== null && !this.marks.near(x, z);
    this.spot = fresh ? found : null;
    this.known = !fresh && found?.kind === 'scratch' ? found : null;
  }

  private mark({ kind, point, normal, tilt }: Spot): void {
    // Am selben Stamm zählt es nur einmal.
    if (this.marks.near(point.x, point.z, SAME)) return;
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
