import type { App, System } from '../core/app.ts';
import type { CatPlayer, Spawn } from './player.ts';
import { findLanding } from './landing.ts';

/** Merkt sich, wo die Katze zuletzt stand, damit der nächste Besuch dort weitergeht. */

export interface Whereabouts {
  x: number;
  z: number;
  /** Blickrichtung (rad) */
  yaw: number;
}

const KEY = 'karlshuld.standort';
/** So oft wird nachgesehen (s), und ab so viel Weg (m) oder Drehung (rad) gespeichert. */
const EVERY = 2;
const MOVED = { way: 0.3, turn: 0.3 };

/** Ein verdorbener Stand darf das Spiel nicht aufhalten. */
export function parseWhereabouts(text: string | null): Whereabouts | null {
  try {
    const { x, z, yaw } = (JSON.parse(text ?? 'null') ?? {}) as Partial<Whereabouts>;
    return [x, z, yaw].every(Number.isFinite) ? { x: x!, z: z!, yaw: yaw! } : null;
  } catch {
    return null;
  }
}

/** Der Browser kann das Speichern verbieten, dann beginnt jedes Spiel am Startplatz. */
export const whereaboutsStore = {
  load(): Whereabouts | null {
    try {
      return parseWhereabouts(localStorage.getItem(KEY));
    } catch {
      return null;
    }
  },
  save(at: Whereabouts): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(at));
    } catch {
      // siehe oben
    }
  },
};

/** Freier Boden an der gemerkten Stelle oder gleich daneben: Auf dem Dach geht es neben dem Haus weiter. Die Umgebung muss geladen sein. */
export function resume({ world, ground, colliders }: App, { x, z, yaw }: Whereabouts): Spawn | null {
  if (!world?.tileAt(x, z)) return null;
  const landing = findLanding({ ground, colliders, tileAt: (u, v) => world.tileAt(u, v) }, x, z);
  return landing && { ...landing, lookAt: { x: landing.x + Math.sin(yaw), z: landing.z + Math.cos(yaw) } };
}

export class WhereaboutsKeeper implements System {
  private readonly player: CatPlayer;
  private last: Whereabouts;
  private wait = EVERY;

  constructor(player: CatPlayer) {
    this.player = player;
    this.last = this.now();
  }

  update(dt: number): void {
    if ((this.wait -= dt) > 0) return;
    this.wait = EVERY;
    const { motion, cameraman } = this.player;
    // Nur wo sie sicher steht: nicht im Sprung, beim Schwimmen, in einer Szene oder im Rundflug.
    if (cameraman || motion.mode !== 'ground' || motion.swimming) return;
    const now = this.now();
    const { last } = this;
    const turned = Math.abs(Math.atan2(Math.sin(now.yaw - last.yaw), Math.cos(now.yaw - last.yaw)));
    if (Math.hypot(now.x - last.x, now.z - last.z) < MOVED.way && turned < MOVED.turn) return;
    whereaboutsStore.save((this.last = now));
  }

  private now(): Whereabouts {
    const { position, yaw } = this.player.motion;
    const round = (value: number) => Math.round(value * 100) / 100;
    return { x: round(position.x), z: round(position.z), yaw: round(yaw) };
  }
}
