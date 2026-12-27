/** Verhalten der Vögel am Boden: picken, warnen, auffliegen, auf dem Dach warten, wiederkommen. Kennt weder Bild noch Ton. */

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** Was die Vögel von der Katze mitbekommen */
export interface Watched extends Point {
  speed: number;
  low: boolean;
  leaping: boolean;
  /** Reichweite eines Lauts in diesem Bild, sonst 0 */
  bang: number;
}

export interface Perch extends Point {
  /** Im Laub ist der Vogel nicht zu sehen. */
  hidden: boolean;
}

/** Was die Vögel von der Welt wissen müssen */
export interface Site {
  random(): number;
  /** Höhe einer freien Stelle zum Picken, sonst null */
  feeding(x: number, z: number, lawn: boolean): number | null;
  /** Dach, Zaun oder Baum bei dieser Stelle, sonst null */
  perch(x: number, z: number, inTree: boolean): Perch | null;
  /** Verdeckt zwischen a und b am Boden keine Hecke und keine Wand die Sicht? */
  sees(a: Point, b: Point): boolean;
  /** Ist der Flugweg frei? */
  clear(path: Path): boolean;
}

/** Flugbahn: von `from` über `over` nach `to`, eine quadratische Kurve */
export interface Path {
  from: Point;
  over: Point;
  to: Point;
}

export interface Species {
  count: number;
  /** Nur auf Rasen, sonst auch auf Kies und Pflaster */
  lawn: boolean;
  /** Vielfaches der Fluchtentfernung */
  shy: number;
  /** Anteil der Flüge, die in einem Baum enden */
  trees: number;
  /** Weite, Höhe und Dauer eines Hüpfers */
  hop: { far: number; high: number; time: number; row: readonly [number, number] };
  pecks: readonly [number, number];
  /** Pause zwischen zwei Handlungen (s) */
  rest: readonly [number, number];
  /** Fluggeschwindigkeit in m/s */
  fly: number;
  /** So dicht sitzen sie beisammen (m) */
  spread: number;
}

export const SPARROW: Species = {
  count: 5, lawn: false, shy: 1, trees: 0.25, fly: 8.5, spread: 1.5,
  hop: { far: 0.085, high: 0.03, time: 0.13, row: [1, 4] }, pecks: [2, 6], rest: [0.15, 0.9],
};
/** Die Amsel rennt ein Stück, bleibt stehen, lauscht und zieht dann einen Wurm. */
export const BLACKBIRD: Species = {
  count: 1, lawn: true, shy: 1.15, trees: 0.7, fly: 9.5, spread: 0.4,
  hop: { far: 0.13, high: 0.014, time: 0.095, row: [4, 9] }, pecks: [1, 3], rest: [0.9, 2.6],
};

export const FLOCK = {
  /** So lange picken sie an einer Stelle und sitzen sie auf dem Dach (s) */
  feed: [35, 80],
  sit: [7, 18],
  /** Entfernung der Futterstelle von der Katze (m) */
  ring: [7, 17],
  /** Weiter weg suchen sie sich etwas in ihrer Nähe. */
  leave: 45,
  /** Aus dieser Entfernung kommen sie geflogen, wenn die Katze in eine neue Gegend läuft (m) */
  arrive: [18, 34],
  /** So dicht lässt ein sitzender Vogel die Katze heran (m) */
  touch: 2.6,
  /** Flucht: Entfernung des Sitzplatzes (m) */
  flight: [12, 32],
  /** Ab hier schauen alle auf, bei 1 fliegen sie. */
  alert: 0.32,
  /** Verzögerung der übrigen Vögel, wenn der erste auffliegt (s) */
  follow: [0.03, 0.38],
} as const;

/** Tempo der Katze und Entfernung, ab der ein Vogel sie bemerkt (m) */
const REACH: readonly (readonly [speed: number, reach: number])[] = [[0, 1.4], [0.6, 2.4], [1.2, 5], [2.2, 7], [6.5, 11]];
/** Geduckt bleibt sie länger unbemerkt. */
const LOW = 0.72;

export type BirdState = 'gone' | 'feed' | 'fly' | 'sit';
export type BirdEvent = 'alert' | 'flush' | 'takeoff' | 'land' | 'chirp';

const between = ([a, b]: readonly [number, number], random: () => number) => a + (b - a) * random();
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function noticeReach({ speed, low, leaping }: Pick<Watched, 'speed' | 'low' | 'leaping'>): number {
  if (leaping) return 8;
  const i = REACH.findIndex(([s]) => s >= speed);
  if (i === 0) return REACH[0]![1] * (low ? LOW : 1);
  const [s1, r1] = i < 0 ? REACH.at(-1)! : REACH[i]!;
  const [s0, r0] = i < 0 ? REACH.at(-1)! : REACH[i - 1]!;
  const reach = s1 === s0 ? r1 : r0 + ((r1 - r0) * (speed - s0)) / (s1 - s0);
  return reach * (low ? LOW : 1);
}

export function pointOn({ from, over, to }: Path, t: number, target: Point): Point {
  const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
  target.x = from.x * a + over.x * b + to.x * c;
  target.y = from.y * a + over.y * b + to.y * c;
  target.z = from.z * a + over.z * b + to.z * c;
  return target;
}

export class Bird implements Point {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  state: BirdState = 'gone';
  /** Was er am Boden gerade tut */
  act: 'look' | 'peck' | 'hop' = 'look';
  /** 0 bis 1 im laufenden Pick oder Hüpfer */
  phase = 0;
  /** Höhe über dem Boden beim Hüpfen */
  lift = 0;
  /** Steigwinkel im Flug (rad) */
  climb = 0;
  /** Anteil des Flugs, 0 bis 1 */
  way = 0;
  /** Sitzt im Laub */
  hidden = false;
  alert = false;
  /** Sekunden bis zum Abflug, Infinity: bleibt */
  leaveIn = Infinity;
  target: Perch | null = null;
  private path: Path | null = null;
  /** Der laufende Flug endet beim Fressen. */
  private toGround = false;
  private time = 0;
  private length = 1;
  private wait = 0;
  private left = 0;
  private readonly species: Species;
  private readonly site: Site;

  constructor(species: Species, site: Site) {
    this.species = species;
    this.site = site;
  }

  put(at: Point, state: 'feed' | 'sit', hidden = false): void {
    [this.x, this.y, this.z] = [at.x, at.y, at.z];
    this.yaw = this.site.random() * Math.PI * 2;
    this.state = state;
    this.hidden = hidden;
    this.lift = this.climb = 0;
    this.leaveIn = Infinity;
    this.look();
  }

  /** Fliegt los, wenn der Weg dorthin frei ist. */
  flyTo(to: Perch, toGround = false): boolean {
    const from = { x: this.x, y: this.y, z: this.z };
    const flat = Math.hypot(to.x - from.x, to.z - from.z);
    const rise = Math.max(from.y, to.y) + 0.6 + flat * 0.07;
    // Vom Boden steil hinauf, vom Dach im Bogen hinunter
    const share = to.y > from.y ? 0.35 : 0.6;
    const path = { from, over: { x: from.x + (to.x - from.x) * share, y: rise, z: from.z + (to.z - from.z) * share }, to: { x: to.x, y: to.y, z: to.z } };
    if (!this.site.clear(path)) return false;
    this.path = path;
    this.target = to;
    this.toGround = toGround;
    this.length = Math.hypot(flat, rise - from.y, rise - to.y);
    this.state = 'fly';
    this.time = this.way = this.lift = 0;
    this.hidden = false;
    this.leaveIn = Infinity;
    return true;
  }

  update(dt: number, tell: (event: BirdEvent, bird: Bird) => void): void {
    if (this.state === 'fly') return this.travel(dt, tell);
    if (this.state === 'gone') return;
    this.wait -= dt;
    if (this.state === 'sit') {
      if (this.wait < 0) {
        this.wait = 0.6 + this.site.random() * 2.5;
        if (this.site.random() < 0.3) this.yaw += (this.site.random() - 0.5) * 2;
        if (this.site.random() < 0.3) tell('chirp', this);
      }
      return;
    }
    if (this.alert && this.act !== 'hop') return this.look();
    if (this.act === 'look') {
      if (this.wait < 0) this.choose();
      return;
    }
    const { hop, pecks } = this.species;
    const length = this.act === 'hop' ? hop.time : 0.26;
    const before = this.phase;
    this.phase = Math.min(1, before + dt / length);
    if (this.act === 'hop') {
      const step = (this.phase - before) * hop.far;
      const [x, z] = [this.x + Math.sin(this.yaw) * step, this.z + Math.cos(this.yaw) * step];
      const y = this.site.feeding(x, z, this.species.lawn);
      if (y !== null && Math.abs(y - this.y) < 0.12) [this.x, this.y, this.z] = [x, y, z];
      else {
        this.yaw += 1.9;
        this.left = 1;
      }
      this.lift = Math.sin(this.phase * Math.PI) * hop.high;
    }
    if (this.phase < 1) return;
    this.phase = 0;
    this.lift = 0;
    if (--this.left > 0) return;
    if (this.act === 'hop' && this.site.random() < 0.75) {
      this.act = 'peck';
      this.left = Math.round(between(pecks, this.site.random));
    } else this.look();
  }

  private look(): void {
    this.act = 'look';
    this.phase = this.lift = 0;
    this.wait = between(this.species.rest, this.site.random);
  }

  private choose(): void {
    const { random } = this.site;
    const { hop, pecks } = this.species;
    this.phase = 0;
    this.act = random() < 0.6 ? 'hop' : 'peck';
    this.left = Math.round(between(this.act === 'hop' ? hop.row : pecks, random));
    if (this.act === 'hop') this.yaw += (random() - 0.5) * 2.2;
  }

  private travel(dt: number, tell: (event: BirdEvent, bird: Bird) => void): void {
    const path = this.path!;
    this.time += dt;
    const share = clamp(this.time / (this.length / this.species.fly + 0.35));
    // Aus dem Stand beschleunigt, vor dem Landen abgebremst
    this.way = share * 0.55 + share * share * (3 - 2 * share) * 0.45;
    pointOn(path, this.way, this);
    pointOn(path, Math.min(1, this.way + 0.02), ahead);
    const [dx, dy, dz] = [ahead.x - this.x, ahead.y - this.y, ahead.z - this.z];
    if (Math.hypot(dx, dz) > 1e-4) {
      this.yaw = Math.atan2(dx, dz);
      this.climb = Math.atan2(dy, Math.hypot(dx, dz));
    }
    if (share < 1) return;
    const { target } = this;
    this.climb = 0;
    this.state = this.toGround ? 'feed' : 'sit';
    this.hidden = target!.hidden;
    this.wait = 0.5;
    this.act = 'look';
    tell('land', this);
  }
}

const ahead: Point = { x: 0, y: 0, z: 0 };

/** Ein Trupp, der zusammen frisst und zusammen auffliegt */
export class Flock {
  readonly birds: Bird[];
  /** 0 ruhig bis 1 Abflug */
  alarm = 0;
  state: 'gone' | 'feed' | 'sit' = 'gone';
  /** Nachts und bei Unwetter fliegen sie in ihre Schlafplätze und bleiben dort. */
  asleep = false;
  tell: (event: BirdEvent, bird: Bird) => void = () => {};
  readonly species: Species;
  private readonly site: Site;
  private clock = 0;
  private search = 0;
  private chirpIn = 2;
  private fresh = true;
  private tries = 0;

  constructor(species: Species, site: Site) {
    this.species = species;
    this.site = site;
    this.birds = Array.from({ length: species.count }, () => new Bird(species, site));
  }

  update(dt: number, cat: Watched): void {
    this.clock -= dt;
    this.search -= dt;
    if (this.asleep) this.roost();
    else if (this.state === 'gone') this.settle(cat);
    else if (this.state === 'feed') this.feed(dt, cat);
    else if (this.clock < 0 && this.search < 0) {
      this.search = 0.5;
      this.comeDown(cat);
    }
    for (const bird of this.birds) {
      bird.alert = this.alarm > FLOCK.alert;
      if (bird.state === 'sit' && bird.leaveIn === Infinity && Math.hypot(bird.x - cat.x, bird.y - cat.y, bird.z - cat.z) < FLOCK.touch) bird.leaveIn = 0;
      if ((bird.leaveIn -= dt) <= 0) this.depart(bird, cat);
      bird.update(dt, this.tell);
    }
  }

  /** Nächster sichtbarer Vogel am Boden */
  nearest({ x, z }: { x: number; z: number }, within: number): Bird | null {
    let best: Bird | null = null;
    for (const bird of this.birds) {
      const far = Math.hypot(bird.x - x, bird.z - z);
      if (bird.state !== 'feed' || far >= within) continue;
      [best, within] = [bird, far];
    }
    return best;
  }

  private roost(): void {
    this.fresh = false;
    if (this.state === 'feed') this.scatter([0, 1.6]);
    else if (this.clock < 0 && this.birds.every((b) => b.state !== 'fly' && b.leaveIn === Infinity)) {
      for (const bird of this.birds) bird.state = 'gone';
      this.state = 'gone';
    }
  }

  private get centre(): Bird {
    return this.birds[0]!;
  }

  /** Zum ersten Mal da, oder die Katze ist weit weggelaufen: Dann sind sie dort, wo sie hinkommt. */
  private settle(cat: Watched): void {
    if (this.search > 0) return;
    this.search = 0.4;
    // Vor den Augen des Spielers taucht keiner aus dem Nichts auf: Sie kommen von einem Dach oder aus einem Baum.
    if (!this.fresh && this.tries++ < 12) return this.arrive(cat);
    const spots = this.places(cat);
    if (!spots) return;
    this.birds.forEach((bird, i) => bird.put(spots[i]!, 'feed'));
    this.fresh = false;
    this.tries = 0;
    this.state = 'feed';
    this.alarm = 0;
    this.clock = between(FLOCK.feed, this.site.random);
  }

  private arrive(cat: Watched): void {
    const { random } = this.site;
    const angle = random() * Math.PI * 2;
    const far = between(FLOCK.arrive, random);
    const perch = this.site.perch(cat.x + Math.sin(angle) * far, cat.z + Math.cos(angle) * far, random() < 0.7);
    if (!perch) return;
    for (const bird of this.birds) bird.put({ x: perch.x + (random() - 0.5) * 0.3, y: perch.y, z: perch.z + (random() - 0.5) * 0.3 }, 'sit', perch.hidden);
    this.tries = 0;
    this.state = 'sit';
    this.clock = 1 + random() * 3;
  }

  private feed(dt: number, cat: Watched): void {
    const reach = noticeReach(cat) * this.species.shy;
    let rate = 0;
    for (const bird of this.birds) {
      if (bird.state !== 'feed') continue;
      const far = Math.hypot(bird.x - cat.x, bird.y - cat.y, bird.z - cat.z);
      if (far < cat.bang) this.alarm += 0.9;
      rate = Math.max(rate, 1 - far / reach);
    }
    const before = this.alarm;
    this.alarm = clamp(this.alarm + (rate > 0 ? 0.4 + rate * 4 : -0.22) * dt);
    if (before <= FLOCK.alert && this.alarm > FLOCK.alert) this.tell('alert', this.centre);
    if (this.alarm >= 1 || cat.leaping && rate > 0.3) return this.flush();
    if (this.clock < 0) return this.scatter([0, 1.6]);
    if (Math.hypot(this.centre.x - cat.x, this.centre.z - cat.z) > FLOCK.leave) this.state = 'gone';
    if ((this.chirpIn -= dt) < 0) {
      this.chirpIn = 1.5 + this.site.random() * 6;
      this.tell('chirp', this.birds[Math.floor(this.site.random() * this.birds.length)]!);
    }
  }

  private flush(): void {
    this.tell('flush', this.centre);
    this.scatter(FLOCK.follow);
  }

  private scatter(delay: readonly [number, number]): void {
    this.birds.forEach((bird, i) => void (bird.leaveIn = i ? between(delay, this.site.random) : 0.001));
    this.state = 'sit';
    this.alarm = 0;
    this.clock = between(FLOCK.sit, this.site.random) + 4;
  }

  /** Weg von der Katze auf ein Dach oder in einen Baum. Wo nichts frei ist, versucht er es im nächsten Bild anders. */
  private depart(bird: Bird, cat: Watched): void {
    const { random } = this.site;
    const away = Math.atan2(bird.x - cat.x, bird.z - cat.z);
    // Die ersten Vögel haben schon einen Platz: gern dazusetzen
    const mate = this.birds.find((b) => b !== bird && b.state === 'fly' && b.target)?.target;
    for (let i = 0; i < 5; i++) {
      const angle = away + (random() - 0.5) * (2 + i * 0.5);
      const far = between(FLOCK.flight, random);
      const near = mate && i < 2 ? { x: mate.x + (random() - 0.5) * 2.4, z: mate.z + (random() - 0.5) * 2.4 } : { x: bird.x + Math.sin(angle) * far, z: bird.z + Math.cos(angle) * far };
      const perch = this.site.perch(near.x, near.z, random() < this.species.trees);
      if (perch && bird.flyTo(perch)) return this.tell('takeoff', bird);
    }
    bird.leaveIn = 0.05;
    // Ohne Dach und Baum in Reichweite geht es weit über das Feld.
    if (random() < 0.2) {
      const [x, z] = [bird.x + Math.sin(away) * 38, bird.z + Math.cos(away) * 38];
      const y = this.site.feeding(x, z, false);
      if (y !== null && bird.flyTo({ x, y, z, hidden: false })) this.tell('takeoff', bird);
    }
  }

  private comeDown(cat: Watched): void {
    if (this.birds.some((b) => b.state === 'fly' || b.leaveIn < Infinity)) return;
    if (Math.hypot(this.centre.x - cat.x, this.centre.z - cat.z) > FLOCK.leave) {
      this.state = 'gone';
      return;
    }
    const spots = this.places(cat);
    if (!spots) return;
    const [first, ...rest] = this.birds;
    if (!first!.flyTo({ ...spots[0]!, hidden: false }, true)) return;
    this.tell('takeoff', first!);
    rest.forEach((bird, i) => {
      // Wer keinen freien Weg hat, bleibt oben und kommt beim nächsten Mal mit.
      if (bird.flyTo({ ...spots[i + 1]!, hidden: false }, true)) this.tell('takeoff', bird);
    });
    this.state = 'feed';
    this.clock = between(FLOCK.feed, this.site.random);
  }

  /** Eine freie Stelle in der Nähe der Katze mit Platz für alle */
  private places(cat: Watched): Point[] | null {
    const { random } = this.site;
    const { lawn, spread } = this.species;
    for (let i = 0; i < 4; i++) {
      const angle = random() * Math.PI * 2;
      const far = between(FLOCK.ring, random);
      const [cx, cz] = [cat.x + Math.sin(angle) * far, cat.z + Math.cos(angle) * far];
      const spots: Point[] = [];
      for (let j = 0; j < this.birds.length * 3 && spots.length < this.birds.length; j++) {
        const [x, z] = [cx + (random() - 0.5) * 2 * spread * Math.min(j, 1), cz + (random() - 0.5) * 2 * spread * Math.min(j, 1)];
        const y = this.site.feeding(x, z, lawn);
        // Hinter einer Hecke sähe sie der Spieler nicht.
        if (y === null || !this.site.sees(spots[0] ?? cat, { x, y, z })) {
          if (j === 0) break;
          continue;
        }
        if (spots.every((s) => Math.hypot(s.x - x, s.z - z) > 0.22)) spots.push({ x, y, z });
      }
      if (spots.length === this.birds.length) return spots;
    }
    return null;
  }
}
