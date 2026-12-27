import * as THREE from 'three/webgpu';
import plants from '../../tools/yard/plants/layout.json';
import { inFoliage } from '../cat/landing.ts';
import type { CatPlayer, Hunter } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import { groundTiles } from '../ground/index.ts';
import { KIND } from '../ground/kinds.ts';
import { GROUND_PIXELS, TILE_SIZE, tileAt, tileId } from '../world/grid.ts';
import { Hunt, HUNT, type CatState, type Field, type HuntEvent } from './hunt.ts';
import { scoreStore } from './score.ts';
import type { Spot } from './vole.ts';
import { loadVoles, type VoleAsset, type VoleBody } from './vole-model.ts';

/** Fußmatte vor der Haustür der Neuburger Straße 19a, siehe data/props/neuburger-strasse.json */
export const DOOR = { x: -591.37, z: -504.32 };
/** Hörweite eines Miauens für Mäuse */
const MEOW_REACH = 7;
/** Steiler gräbt keine Maus. */
const STEEP = 0.35;
/** Weiter weg ist eine Maus kleiner als ein paar Bildpunkte. */
const VISIBLE = 24;
/** Um ein Loch bleibt so viel frei, damit eine Hecke die Maus nicht verdeckt. */
const CLEAR = 0.6;
/** Böden, auf denen man eine Maus auch sieht. In Beeten, Getreide und hohem Gras ginge sie unter. */
const HOMES: readonly number[] = [KIND.lawn, KIND.peat];
/** Sträucher und Fichten im Hof, deren Zweige bis zum Boden reichen. Sie haben keine Kollision. */
const BUSHES = plants.filter(({ species }) => species !== 'lime').map(({ x, z, h, wide = 1 }) => ({ x, z, reach: (h * wide) / 2 + CLEAR }));
/** Bis so hoch über dem Boden darf nichts über dem Loch hängen, etwa eine Hecke. */
const OPEN_SKY = 2.5;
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
export function fieldOf({ ground, colliders, world }: Pick<App, 'ground' | 'colliders'> & Partial<Pick<App, 'world'>>, random = Math.random): Field {
  const flat = (x: number, z: number) => {
    const y = ground.heightAt(x, z);
    return Math.abs(ground.heightAt(x + 0.3, z) - y) < STEEP * 0.3 && Math.abs(ground.heightAt(x, z + 0.3) - y) < STEEP * 0.3;
  };
  const free = (x: number, z: number, radius: number) => !colliders.overlaps(at.set(x, ground.heightAt(x, z) + radius + 0.01, z), radius);
  const dry = (x: number, z: number) => !ground.swimsAt?.(x, z) && ground.footingAt?.(x, z) !== 'water';
  const green = (x: number, z: number) => {
    if (!world) return ground.footingAt?.(x, z) === 'grass';
    const { ix, iz } = tileAt(x, z);
    const kinds = groundTiles(world).peek(tileId({ ix, iz }))?.kinds;
    const pixel = (at: number, corner: number) => Math.min(GROUND_PIXELS - 1, Math.floor(((at - corner * TILE_SIZE) / TILE_SIZE) * GROUND_PIXELS));
    return kinds !== undefined && HOMES.includes(kinds[pixel(z, iz) * GROUND_PIXELS + pixel(x, ix)]!);
  };
  // Eine Hecke ist innen hohl, deshalb zählt auch, was darüber liegt.
  const clear = (x: number, z: number) => {
    const y = ground.heightAt(x, z);
    if (world && inFoliage({ tileAt: (u, v) => world.tileAt(u, v) }, x, z)) return false;
    if (BUSHES.some((b) => Math.hypot(b.x - x, b.z - z) < b.reach)) return false;
    return free(x, z, CLEAR) && colliders.surfacesBelow(x, z, y + OPEN_SKY, y + 0.08).length === 0;
  };
  return {
    random,
    soft: (x, z) => green(x, z) && dry(x, z) && flat(x, z) && clear(x, z),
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
    return new HuntSystem(app, player, await loadVoles(), new Hunt(field, DOOR, score));
  }

  get carrying(): boolean {
    return this.hunt.carrying;
  }

  /** 0 bis 1: So weit ist der Kopf zum Boden gesenkt. */
  get dip(): number {
    const t = this.hunt.dipped / HUNT.dip;
    return t < 1 ? Math.sin(Math.PI * t) : 0;
  }

  prey(heading: number): Spot | null {
    const target = this.hunt.prey(this.cat(), heading);
    if (target) this.hunt.pounce();
    return target;
  }

  /** Taste zum Ablegen und Aufnehmen. false: Die Katze miaut stattdessen. */
  act(): boolean {
    return this.hunt.act(this.cat());
  }

  meowed(): void {
    this.bang = MEOW_REACH;
  }

  update(dt: number): void {
    const { hunt, player } = this;
    if (dt <= 0) return;
    const cat = this.cat();
    hunt.update(dt, cat);
    this.bang = 0;
    this.stalk = hunt.tension(cat);
    const noticed = hunt.carrying ? null : hunt.noticed(cat);
    this.gaze = noticed ? this.look.set(noticed.x, this.app.ground.heightAt(noticed.x, noticed.z) + BACK, noticed.z) : null;
    this.show(dt, player.motion.speed);
  }

  cat(): CatState {
    const { motion } = this.player;
    const { x, y, z } = motion.position;
    const { mode, speed, yaw, low, swimming } = motion;
    return { x, y, z, yaw, mode, speed, low, swimming, leaping: mode === 'leap' || mode === 'air', bang: this.bang };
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
