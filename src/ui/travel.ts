import { findLanding, type Landing } from '../cat/landing.ts';
import type { CatPlayer, Spawn } from '../cat/player.ts';
import type { App } from '../core/app.ts';
import { TILE_SIZE } from '../world/grid.ts';

/** So viel Umkreis (Meter) steht am Ziel, bevor das Bild wiederkommt. Weiter hinten kommt nichts mehr auffällig nach. */
const RADIUS = 250;
/** Überblendung in ms, wie in ui.css */
const FADE = 250;
/** Erst wenn es länger dauert, steht auch ein Text im Bild (ms). */
const PATIENCE = 700;
/** So viele Bilder laufen am Ziel noch verdeckt, damit nichts sichtbar nachspringt. */
const SETTLE = 4;
/** Abstand zum Rand der Daten in m */
const INSET = 5;

type Point = Landing;

export interface TravelTarget extends Point {
  /** Blickpunkt nach der Ankunft. Ohne ihn schaut die Katze zum Ziel, wenn sie daneben steht. */
  lookAt?: Point;
  /** Ausweichpunkt, wenn am Ziel weit und breit kein Platz ist */
  otherwise?: () => Point | null;
}

/** Setzt die Katze an einen anderen Ort: ausblenden, Umgebung laden, freien Platz suchen, einblenden. */
export class Travel {
  private readonly app: App;
  private readonly player: CatPlayer;
  private readonly curtain: HTMLElement;
  private running = false;

  constructor(app: App, player: CatPlayer, curtain: HTMLElement) {
    this.app = app;
    this.player = player;
    this.curtain = curtain;
  }

  get busy(): boolean {
    return this.running;
  }

  /** false, wenn die Katze geblieben ist, wo sie war. */
  async go(target: TravelTarget): Promise<boolean> {
    if (this.running) return false;
    const { motion } = this.player;
    const { x, z } = motion.position;
    const from: Spawn = { x, z, lookAt: { x: x + Math.sin(motion.yaw), z: z + Math.cos(motion.yaw) } };
    let arrived = false;
    await this.behind(async () => {
      try {
        const spawn = (await this.arrive(target, target)) ?? (await this.arrive(target.otherwise?.() ?? null, target));
        if (!spawn) await this.load(from);
        this.player.place(spawn ?? from);
        arrived = spawn !== null;
      } catch (error) {
        console.error('Teleportieren abgebrochen:', error);
        this.player.place(from);
      }
    });
    return arrived;
  }

  /** Blendet das Bild aus, solange die Arbeit läuft. */
  async behind(work: () => Promise<void>): Promise<void> {
    if (this.running) return;
    this.running = true;
    const text = this.curtain.querySelector<HTMLElement>('p')!;
    this.curtain.classList.add('drawn');
    const patience = setTimeout(() => (text.hidden = false), PATIENCE);
    try {
      await wait(FADE);
      await work();
      await frames(SETTLE);
    } finally {
      clearTimeout(patience);
      text.hidden = true;
      this.curtain.classList.remove('drawn');
      this.running = false;
    }
  }

  private async arrive(point: Point | null, { lookAt, x, z }: TravelTarget): Promise<Spawn | null> {
    if (!point) return null;
    const { world, ground, colliders } = this.app;
    const near = world ? intoData(world.index.tiles, point) : point;
    await this.load(near);
    if (!world) return { ...near, lookAt: lookAt ?? { x, z: z + 1 } };
    const landing = findLanding({ ground, colliders, tileAt: (tx, tz) => world.tileAt(tx, tz) }, near.x, near.z);
    if (!landing) return null;
    const { yaw } = this.player.motion;
    const beside = Math.hypot(landing.x - x, landing.z - z) > 1;
    return { ...landing, lookAt: lookAt ?? (beside ? { x, z } : { x: x + Math.sin(yaw), z: z + Math.cos(yaw) }) };
  }

  /** Erst Katze und Kamera hinstellen, dann laden: Die Welt lädt immer dort, wo die Kamera steht. */
  private async load({ x, z }: Point): Promise<void> {
    const { yaw } = this.player.motion;
    this.player.place({ x, z, lookAt: { x: x + Math.sin(yaw), z: z + Math.cos(yaw) } });
    await this.app.prepare(x, z, RADIUS);
  }
}

/** Nächster Punkt, für den es Kacheln gibt */
export function intoData(tiles: readonly { ix: number; iz: number }[], { x, z }: Point): Point {
  let best: Point = { x, z };
  let distance = Infinity;
  for (const { ix, iz } of tiles) {
    const clamp = (v: number, i: number) => Math.min(Math.max(v, i * TILE_SIZE + INSET), (i + 1) * TILE_SIZE - INSET);
    // In der Kachel selbst bleibt der Punkt, wie er ist.
    if (Math.floor(x / TILE_SIZE) === ix && Math.floor(z / TILE_SIZE) === iz) return { x, z };
    const at = { x: clamp(x, ix), z: clamp(z, iz) };
    const d = Math.hypot(at.x - x, at.z - z);
    if (d < distance) [best, distance] = [at, d];
  }
  return best;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function frames(count: number): Promise<void> {
  for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
}
