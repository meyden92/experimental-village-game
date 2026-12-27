/** Verhalten der Schafe, ohne Grafik. Alle Winkel im Bogenmaß, 0 blickt nach +z. */

export type Mode = 'graze' | 'raise' | 'stand' | 'lower' | 'walk';

export interface Place {
  x: number;
  z: number;
}

/** Was die Herde von der Welt weiß */
export interface Pasture {
  random(): number;
  /** Kann hier ein Schaf stehen? Zäune, Tröge und das Ende der Weide zählen, andere Schafe nicht. */
  free(x: number, z: number): boolean;
}

export interface Visitor extends Place {
  speed: number;
}

/** So lange (s) fressen, schauen und gehen sie. */
const SPAN = { graze: [9, 26], stand: [4, 12], walk: [1.6, 5] } as const;
/** Länge der Übergänge (s), wie die Clips `heben` und `senken` im Modell */
export const RAISE = 1.35;
export const LOWER = 1.7;
/** Schrittgeschwindigkeit des Clips `gehen` (m/s) */
export const PACE = 0.678;
/** Näher als hier (m) hebt ein Schaf den Kopf und schaut die Katze an. */
const NOTICE = 4.5;
/** Vor einer Katze, die näher ist oder rennt, geht es weg. */
const YIELD = { near: 1.1, running: 2.6, speed: 2.5 };
/** So weit (m) halten sie Abstand voneinander. */
const ROOM = 1.15;
const TURN = 0.75;
/** So viel Weg vor der Nase muss frei sein (m). */
const AHEAD = 0.95;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class Sheep {
  x: number;
  z: number;
  yaw: number;
  mode: Mode = 'graze';
  /** Sekunden im jetzigen Verhalten */
  time = 0;
  /** 0 steht, 1 geht im vollen Schritt */
  stride = 0;
  /** Schaut es gerade zur Katze? */
  watching = false;
  private left: number;
  private heading: number;

  constructor({ x, z, yaw }: Place & { yaw: number }, random: () => number) {
    this.x = x;
    this.z = z;
    this.yaw = this.heading = yaw;
    this.left = 2 + random() * SPAN.graze[1];
  }

  enter(mode: Mode, seconds: number): void {
    this.mode = mode;
    this.time = 0;
    this.left = seconds;
  }

  update(dt: number, herd: Herd, cat: Visitor | null): void {
    const { random } = herd.pasture;
    const span = ([from, to]: readonly [number, number]) => from + random() * (to - from);
    this.time += dt;
    this.left -= dt;
    const far = cat ? Math.hypot(cat.x - this.x, cat.z - this.z) : Infinity;
    this.watching = far < NOTICE && this.mode !== 'graze' && this.mode !== 'lower';
    const pressed = cat !== null && (far < YIELD.near || (far < YIELD.running && cat.speed > YIELD.speed));
    switch (this.mode) {
      case 'graze':
        if (this.left <= 0 || (far < NOTICE * 0.8 && this.time > 1)) this.enter('raise', RAISE);
        break;
      case 'raise':
        if (this.left <= 0) this.enter('stand', far < NOTICE ? 6 : span(SPAN.stand));
        break;
      case 'lower':
        if (this.left <= 0) this.enter('graze', span(SPAN.graze));
        break;
      case 'stand':
        if (pressed && this.time > 0.5 && this.leave(herd, Math.atan2(this.x - cat!.x, this.z - cat!.z))) this.enter('walk', 3);
        else if (this.left <= 0) {
          if (far < NOTICE) this.left = 1.5;
          else if (random() < 0.45 && this.leave(herd, this.yaw + (random() - 0.5) * 2.4)) this.enter('walk', span(SPAN.walk));
          else this.enter('lower', LOWER);
        }
        break;
      case 'walk':
        if (this.left <= 0 || !this.open(herd, this.yaw)) this.enter('stand', random() < 0.7 ? 0.9 : span(SPAN.stand));
        break;
    }
    this.stride += (Number(this.mode === 'walk') - this.stride) * (1 - Math.exp(-5 * dt));
    if (this.stride < 0.002) this.stride = 0;
    // Drehen geht nur mit Schritten, sonst schleifen die Hufe.
    const turn = wrap(this.heading - this.yaw);
    this.yaw = wrap(this.yaw + Math.sign(turn) * Math.min(Math.abs(turn), TURN * this.stride * dt));
    const way = PACE * this.stride * dt;
    const [x, z] = [this.x + Math.sin(this.yaw) * way, this.z + Math.cos(this.yaw) * way];
    if (herd.pasture.free(x, z)) [this.x, this.z] = [x, z];
  }

  /** Sucht eine freie Richtung nahe der gewünschten. */
  private leave(herd: Herd, wanted: number): boolean {
    for (const offset of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1]) {
      if (!this.open(herd, wanted + offset, 2.2)) continue;
      this.heading = wrap(wanted + offset);
      return true;
    }
    return false;
  }

  private open(herd: Herd, yaw: number, reach = AHEAD): boolean {
    for (let way = AHEAD; way <= reach + 0.01; way += 0.4) {
      const [x, z] = [this.x + Math.sin(yaw) * way, this.z + Math.cos(yaw) * way];
      if (!herd.pasture.free(x, z)) return false;
      for (const other of herd.sheep) {
        if (other === this) continue;
        const now = Math.hypot(other.x - this.x, other.z - this.z);
        if (Math.hypot(other.x - x, other.z - z) < Math.min(ROOM, now)) return false;
      }
    }
    return true;
  }
}

export class Herd {
  readonly sheep: readonly Sheep[];
  readonly pasture: Pasture;

  constructor(places: readonly (Place & { yaw: number })[], pasture: Pasture) {
    this.pasture = pasture;
    this.sheep = places.map((place) => new Sheep(place, pasture.random));
  }

  update(dt: number, cat: Visitor | null): void {
    for (const sheep of this.sheep) sheep.update(dt, this, cat);
  }
}
