import type { Lamp } from '../night/lamp-grid.ts';

/** Nachtfalter: kreisen in wirren Schleifen um eine Lampe. An Haustüren setzen sie sich zwischendurch an die Wand. */

export interface Wall {
  /** Ist hier eine feste Wand, auf der ein Falter sitzen kann? */
  solid(x: number, y: number, z: number): boolean;
}

/** So weit (m) stehen Haustürlampen vor ihrer Wand, siehe tools/houses/doors.ts. */
const AHEAD = 0.17;
const TIMES = { fly: [9, 22], sit: [8, 26], glide: 0.5 } as const;

export class Moth {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  flap = 0;
  /** 0 im Flug bis 1 ganz an der Wand */
  rest = 0;
  readonly kind: number;
  private lamp: Lamp | null = null;
  private time: number;
  private left: number;
  private resting = false;
  private spot: readonly [number, number, number] | null = null;
  private readonly random: () => number;
  private readonly wild: readonly number[];

  constructor(kind: number, random: () => number) {
    this.kind = kind;
    this.random = random;
    this.wild = Array.from({ length: 6 }, () => random() * 60);
    this.time = random() * 100;
    this.left = TIMES.fly[0] * random();
  }

  /** Richtung von der Wand weg, solange er an einer sitzen kann */
  get wall(): readonly [number, number] | null {
    return this.lamp?.door ?? null;
  }

  update(dt: number, lamp: Lamp, wall: Wall): void {
    if (lamp !== this.lamp) {
      this.lamp = lamp;
      this.resting = false;
      this.rest = 0;
      this.spot = null;
    }
    this.time += dt;
    if ((this.left -= dt) < 0) {
      this.resting = !this.resting && this.settle(lamp, wall);
      const [least, most] = this.resting ? TIMES.sit : TIMES.fly;
      this.left = least + (most - least) * this.random();
    }
    this.rest = Math.min(1, Math.max(0, this.rest + (this.resting ? dt : -dt) / TIMES.glide));
    const [ox, oy, oz] = this.loop(lamp);
    const ease = this.rest * this.rest * (3 - 2 * this.rest);
    const [sx, sy, sz] = this.spot ?? [ox, oy, oz];
    const [x, y, z] = [ox + (sx - ox) * ease, oy + (sy - oy) * ease, oz + (sz - oz) * ease];
    if (dt > 0) [this.vx, this.vy, this.vz] = [(x - this.x) / dt, (y - this.y) / dt, (z - this.z) / dt];
    [this.x, this.y, this.z] = [x, y, z];
    // Schneller, als 30 Bilder je Sekunde zeigen; mit dieser Zahl sieht man trotzdem jeden Stand.
    this.flap = this.rest >= 1 ? -0.16 : 0.25 + Math.sin(this.time * 11.3 * Math.PI * 2) * 0.95;
  }

  private loop({ position: [lx, ly, lz], door }: Lamp): [number, number, number] {
    const { time, wild } = this;
    const wave = (rate: number, i: number) => Math.sin(time * rate + wild[i]!);
    const turn = time * 3.1 + wave(1.7, 0) * 1.5 + wave(0.9, 1) * 1.4;
    const reach = (door ? 0.26 : 0.55) * (1 + 0.55 * wave(1.3, 2) + 0.25 * wave(3.9, 3));
    const up = (door ? 0.16 : 0.34) * (wave(2.3, 4) + 0.55 * wave(5.1, 5)) - (door ? 0 : 0.2);
    const [along, out] = [Math.cos(turn) * reach, Math.sin(turn) * reach];
    if (!door) return [lx + along, ly + up, lz + out];
    // Nur vor der Wand
    const free = 0.05 + Math.abs(out);
    return [lx + door[1] * along + door[0] * free, ly + up, lz - door[0] * along + door[1] * free];
  }

  private settle({ position: [lx, ly, lz], door }: Lamp, wall: Wall): boolean {
    if (!door) return false;
    for (let i = 0; i < 5; i++) {
      const [side, y] = [(0.14 + this.random() * 0.3) * (this.random() < 0.5 ? -1 : 1), ly - 0.3 + this.random() * 0.6];
      const [x, z] = [lx + door[1] * side - door[0] * AHEAD, lz - door[0] * side - door[1] * AHEAD];
      if (!wall.solid(x, y, z)) continue;
      this.spot = [x + door[0] * 0.008, y, z + door[1] * 0.008];
      return true;
    }
    return false;
  }
}
