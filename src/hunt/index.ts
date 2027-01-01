import * as THREE from 'three/webgpu';
import type { CatPlayer, Hunter } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import { HOME } from '../home/index.ts';
import { spotsOf } from '../world/spots.ts';
import type { Offer } from '../mischief/index.ts';
import { Hunt, HUNT, type CatState, type Field, type HuntEvent } from './hunt.ts';
import { scoreStore } from './score.ts';
import type { Spot } from './vole.ts';
import { loadVoles, type VoleAsset, type VoleBody } from './vole-model.ts';

/** Hier legt die Katze ihre Mäuse ab. */
export const NEST = { x: HOME.bowl[0], z: HOME.bowl[1] };
/** Weiter weg vom Napf (m) liegen nur Mäuse aus einem früheren Zuhause. */
const OWN = 3;
/** Hörweite eines Miauens für Mäuse */
const MEOW_REACH = 7;
/** Steiler gräbt keine Maus. */
const STEEP = 0.35;
/** Weiter weg ist eine Maus kleiner als ein paar Bildpunkte. */
const VISIBLE = 24;
/** Um ein Loch bleibt so viel frei, damit eine Hecke die Maus nicht verdeckt. */
const CLEAR = 0.6;
/** Höhe der Maus über dem Boden, für Blick und Kollision */
const BACK = 0.03;

const at = new THREE.Vector3();
const start = new THREE.Vector3();
const turned = new THREE.Quaternion();
const mouth = new THREE.Matrix4();
const smooth = THREE.MathUtils.smoothstep;
/** Zwischen diesen Anteilen der Bewegung geht die Maus vom Boden ins Maul über. */
const GRAB = [0.36, 0.56] as const;

/** Stellen, an denen Mäuse leben und laufen können */
export function fieldOf(app: Pick<App, 'ground' | 'colliders'> & Partial<Pick<App, 'world'>>, random = Math.random): Field {
  const { ground, colliders } = app;
  const { kind, dry, flat, clear } = spotsOf(app);
  const free = (x: number, z: number, radius: number) => !colliders.overlaps(at.set(x, ground.heightAt(x, z) + radius + 0.01, z), radius);
  const green = (x: number, z: number) => ['lawn', 'field'].includes(kind(x, z)!);
  return {
    random,
    soft: (x, z) => green(x, z) && dry(x, z) && flat(x, z, STEEP) && clear(x, z, CLEAR),
    open(a, b) {
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.ceil(length / 0.12);
      for (let i = 1; i <= steps; i++) {
        const x = a.x + ((b.x - a.x) * i) / steps;
        const z = a.z + ((b.z - a.z) * i) / steps;
        if (!dry(x, z) || !free(x, z, 0.05)) return false;
      }
      return true;
    },
  };
}

/** Mäusejagd im Spiel: verbindet Hunt mit Katze, Modellen, Ton und Oberfläche. */
export class HuntSystem implements System, Hunter {
  readonly hunt: Hunt;
  /** Punkt, dem sich die Katze zuwendet */
  gaze: THREE.Vector3 | null = null;
  stalk = 0;
  /** Frisst die Katze die Maus, die sie trägt? Sonst legt sie sie ab. */
  hungry: () => boolean = () => false;
  /** Wohin sie schaut, wenn keine Maus in der Nähe ist */
  pastime: () => THREE.Vector3 | null = () => null;
  /** Ton und Oberfläche hören hier zu. */
  readonly listeners = new Set<(event: HuntEvent, at: THREE.Vector3) => void>();
  private readonly app: App;
  private readonly player: CatPlayer;
  private readonly asset: VoleAsset;
  private readonly group = new THREE.Group();
  private readonly bodies: VoleBody[];
  private readonly holes: THREE.Mesh[];
  private readonly held: VoleBody;
  private readonly laid: VoleBody[];
  private readonly look = new THREE.Vector3();
  private readonly offerAt = new THREE.Vector3();
  private bang = 0;

  private constructor(app: App, player: CatPlayer, asset: VoleAsset, hunt: Hunt) {
    this.app = app;
    this.player = player;
    this.asset = asset;
    this.hunt = hunt;
    this.group.name = 'Mäuse';
    this.bodies = Array.from({ length: HUNT.voles }, () => asset.body());
    this.holes = Array.from({ length: HUNT.voles }, () => asset.hole());
    this.held = asset.body();
    this.laid = Array.from({ length: HUNT.gifts + 3 }, () => asset.body());
    this.group.add(...this.holes, ...[...this.bodies, this.held, ...this.laid].map((b) => b.object));
    app.scene.add(this.group);
    hunt.tell = (event, spot) => this.tell(event, spot);
    player.hunter = this;
  }

  static async create(app: App, player: CatPlayer, score = scoreStore.load(), field = fieldOf(app)): Promise<HuntSystem> {
    const gifts = score.gifts.filter(({ x, z }) => Math.hypot(x - NEST.x, z - NEST.z) < OWN);
    return new HuntSystem(app, player, await loadVoles(), new Hunt(field, NEST, { ...score, gifts }));
  }

  get carrying(): boolean {
    return this.hunt.carrying;
  }

  get eating(): boolean {
    return this.hunt.meal !== null;
  }

  /** Was die Taste mit der Maus im Maul tut. Am Napf sagt es der Hinweis unten. */
  get offer(): Offer | null {
    const cat = this.cat();
    if (cat.speed > 2.5 || !this.hunt.canEat(cat) || !this.hungry()) return null;
    const { size } = this.player.motion;
    return { verb: 'Fressen', at: this.offerAt.set(cat.x + Math.sin(cat.yaw) * 0.25, cat.y + 0.42 * size, cat.z + Math.cos(cat.yaw) * 0.25) };
  }

  /** 0 bis 1: So weit ist der Kopf zum Boden gesenkt. */
  get dip(): number {
    const { meal } = this.hunt;
    if (meal !== null) return Math.min(1, meal / 0.3, (HUNT.meal - meal) / 0.35) * (0.9 + 0.1 * Math.sin(meal * 14));
    const t = this.hunt.dipped / HUNT.dip;
    return t < 1 ? Math.sin(Math.PI * t) : 0;
  }

  prey(heading: number): Spot | null {
    const target = this.hunt.prey(this.cat(), heading);
    if (target) this.hunt.pounce();
    return target;
  }

  /** Taste zum Fressen, Ablegen und Aufnehmen. false: Die Katze miaut stattdessen. */
  act(): boolean {
    return this.hunt.act(this.cat(), this.hungry());
  }

  meowed(): void {
    this.bang = MEOW_REACH;
  }

  update(dt: number): void {
    const { hunt, player } = this;
    if (dt <= 0 || this.player.away) return;
    const cat = this.cat();
    hunt.update(dt, cat);
    this.bang = 0;
    this.stalk = hunt.tension(cat);
    const noticed = hunt.carrying ? null : hunt.noticed(cat);
    this.gaze = noticed ? this.look.set(noticed.x, this.app.ground.heightAt(noticed.x, noticed.z) + BACK, noticed.z) : hunt.carrying ? null : this.pastime();
    this.show(dt, player.motion.speed);
  }

  cat(): CatState {
    const { motion } = this.player;
    const { x, y, z } = motion.position;
    const { mode, speed, yaw, low, swimming, size } = motion;
    return { x, y, z, yaw, mode, speed, low, swimming, size, leaping: mode === 'leap' || mode === 'air', bang: this.bang };
  }

  dispose(): void {
    if (this.player.hunter === this) this.player.hunter = null;
    this.app.scene.remove(this.group);
    this.asset.dispose();
  }

  private tell(event: HuntEvent, { x, z }: Spot): void {
    if (event === 'brought' || event === 'caught') scoreStore.save(this.hunt.score);
    at.set(x, this.app.ground.heightAt(x, z) + BACK, z);
    for (const listen of this.listeners) listen(event, at);
  }

  private show(dt: number, speed: number): void {
    const { hunt, app } = this;
    const { x: cx, z: cz } = app.camera.position;
    const near = (x: number, z: number) => Math.hypot(x - cx, z - cz) < VISIBLE;
    const { ground } = app;
    for (const [i, body] of this.bodies.entries()) {
      const vole = hunt.voles[i];
      const hole = this.holes[i]!;
      hole.visible = vole !== undefined && near(vole.home.x, vole.home.z);
      body.object.visible = vole !== undefined && vole.out > 0.01 && near(vole.x, vole.z);
      if (!vole) continue;
      if (hole.visible) {
        const { x, z } = vole.home;
        hole.position.set(x, ground.heightAt(x, z), z);
        hole.rotation.y = x * 7 + z * 3;
      }
      if (!body.object.visible) continue;
      const y = ground.heightAt(vole.x, vole.z);
      const ahead = ground.heightAt(vole.x + Math.sin(vole.yaw) * 0.06, vole.z + Math.cos(vole.yaw) * 0.06);
      body.stand(vole.x, y, vole.z, vole.yaw, -Math.atan2(ahead - y, 0.06), vole.out);
      body.update(dt, vole.state, vole.speed);
    }
    for (const [i, body] of this.laid.entries()) {
      const laid = hunt.laid[i];
      body.object.visible = laid !== undefined && near(laid.x, laid.z);
      if (!laid || !body.object.visible) continue;
      body.lie(laid.x, this.floor(laid.x, laid.z), laid.z, laid.yaw);
      body.update(dt, 'laid', 0);
    }
    const { held } = this;
    // Beim Ablegen hält sie die Maus, bis der Kopf unten ist. Beim Packen fasst sie erst dort zu.
    const down = hunt.dipped / HUNT.dip;
    const last = hunt.laid.at(-1);
    const letting = !hunt.carrying && down < 0.5 && last !== undefined;
    held.object.visible = (hunt.carrying || letting) && this.player.mouth(mouth);
    if (letting) this.laid[hunt.laid.length - 1]!.object.visible = !held.object.visible;
    if (!held.object.visible) return;
    held.update(dt, 'caught', speed, true);
    held.hang(mouth);
    // Mit jedem Biss bleibt weniger übrig.
    if (hunt.meal !== null) held.object.scale.setScalar(1 - 0.16 * Math.floor(hunt.meal / HUNT.bite));
    const spot = hunt.carrying ? hunt.from : last;
    const loose = hunt.carrying ? 1 - smooth(down, GRAB[0], GRAB[1]) : smooth(down, 1 - GRAB[1], 0.5);
    if (loose === 0 || !spot) return;
    const { position, quaternion } = held.object;
    start.copy(position);
    turned.copy(quaternion);
    held.lie(spot.x, this.floor(spot.x, spot.z), spot.z, spot.yaw);
    position.lerp(start, 1 - loose);
    quaternion.slerp(turned, 1 - loose);
  }

  /** Matten und Stufen zählen mit, Dächer darüber nicht. */
  private floor(x: number, z: number): number {
    const { ground, colliders } = this.app;
    const y = ground.heightAt(x, z);
    return Math.max(y, colliders.surfacesBelow(x, z, y + 0.4, y)[0]?.y ?? y);
  }
}
