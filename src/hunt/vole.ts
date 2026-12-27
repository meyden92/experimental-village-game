/** Verhalten einer Feldmaus, ohne Bild. Meter, Sekunden. */
export const VOLE = {
  /** So lange braucht sie mindestens, bis sie im Loch ist (s) */
  dive: 0.22,
  /** So weit entfernt sie sich vom Loch. */
  range: 1.9,
  dart: 0.9,
  flee: 2.7,
  /** Sekunden an einer Stelle beim Fressen */
  graze: [1.4, 4.5],
  /** Sekunden im Bau, nach einem Schreck länger */
  below: [1, 5],
  shaken: [14, 26],
  /** Ab hier erstarrt sie, bei 1 flieht sie. */
  freeze: 0.42,
  calm: 0.2,
  /** So unruhig macht sie der Warnruf eines Vogels */
  warned: 0.7,
  /** So lange (s) braucht eine ahnungslose Maus, bis sie auf den Satz der Katze reagiert. Erstarrt ist sie auf der Hut. */
  startle: 0.34,
  wary: 0.12,
} as const;

/** Was eine Maus von der Katze hört, als Hörweite in Metern: ruhig, schleichend, gehend, rennend */
const NOISE: readonly (readonly [speed: number, reach: number])[] = [[0, 0], [0.12, 0.25], [0.6, 0.75], [1.2, 3], [2.2, 5.5], [6.5, 11]];
/** So weit sieht sie eine Katze in Bewegung, aufrecht und geduckt */
const SIGHT = { tall: 4, low: 1.15, still: 0.35 };
/** Mäuse sehen fast rundum, nur hinter ihnen ist ein toter Winkel (Kosinus). */
const BLIND = -0.72;

export type VoleState = 'below' | 'emerge' | 'graze' | 'dart' | 'freeze' | 'flee' | 'caught' | 'laid';

export interface Spot {
  x: number;
  z: number;
}

/** Was die Maus von der Katze mitbekommt */
export interface Threat extends Spot {
  speed: number;
  low: boolean;
  /** Setzt gerade zum Sprung an oder fliegt */
  leaping: boolean;
  /** Lauter Augenblick, etwa ein Miauen oder eine harte Landung: Hörweite in Metern */
  bang: number;
}

export interface Meadow {
  random: () => number;
  /** Kommt eine Maus geradewegs von a nach b? */
  open(a: Spot, b: Spot): boolean;
}

export type VoleEvent = 'rustle' | 'squeak' | 'gone';

function noiseReach(speed: number): number {
  for (let i = 1; i < NOISE.length; i++) {
    const [v0, r0] = NOISE[i - 1]!;
    const [v1, r1] = NOISE[i]!;
    if (speed < v1) return r0 + ((r1 - r0) * (speed - v0)) / (v1 - v0);
  }
  return NOISE.at(-1)![1];
}

/** Wie schnell die Maus unruhig wird, je Sekunde. 0 heißt: Sie merkt nichts. */
export function alarmRate(vole: Spot & { yaw: number }, cat: Threat): number {
  const dx = cat.x - vole.x;
  const dz = cat.z - vole.z;
  const far = Math.hypot(dx, dz);
  const heard = Math.max(0, 1 - far / Math.max(0.01, noiseReach(cat.speed)));
  const moving = SIGHT.still + (1 - SIGHT.still) * Math.min(1, cat.speed / 0.5);
  const reach = (cat.low ? SIGHT.low : SIGHT.tall) * moving;
  const ahead = far > 0.01 ? (dx * Math.sin(vole.yaw) + dz * Math.cos(vole.yaw)) / far : 1;
  const seen = ahead < BLIND ? 0 : Math.max(0, 1 - far / reach);
  return heard * 2.6 + seen * 1.5;
}

const between = ([a, b]: readonly [number, number] | readonly number[], random: () => number) => a! + (b! - a!) * random();

/** Eine Maus mit ihrem Loch: frisst, huscht umher, lauscht und flieht. */
export class Vole {
  readonly home: Spot;
  x: number;
  z: number;
  yaw = 0;
  speed = 0;
  state: VoleState = 'below';
  /** 0 ruhig bis 1 Flucht */
  alarm = 0;
  /** 0 im Bau, 1 ganz draußen */
  out = 0;
  /** Seit dem letzten Wechsel, in Sekunden */
  time = 0;
  /** Die Katze hat sie einmal verscheucht. Dann zieht sie danach um. */
  shaken = false;
  private readonly meadow: Meadow;
  private wait: number;
  private goal: Spot;
  private reaction = 0;
  private delay: number = VOLE.startle;

  constructor(home: Spot, meadow: Meadow, wait = between(VOLE.below, meadow.random)) {
    this.home = home;
    this.meadow = meadow;
    this.x = home.x;
    this.z = home.z;
    this.goal = home;
    this.wait = wait;
    this.yaw = meadow.random() * Math.PI * 2;
  }

  get abroad(): boolean {
    return this.state !== 'below' && this.state !== 'caught' && this.state !== 'laid';
  }

  update(dt: number, cat: Threat, tell: (event: VoleEvent) => void = () => {}): void {
    this.time += dt;
    const { random } = this.meadow;
    if (this.state === 'caught' || this.state === 'laid') return;
    if (this.state === 'below') {
      this.speed = 0;
      this.out = Math.max(0, this.out - dt * 7);
      const near = Math.hypot(cat.x - this.home.x, cat.z - this.home.z);
      // Solange die Katze über dem Loch steht oder in der Nähe lärmt, kommt niemand heraus.
      if (near < 0.9 || alarmRate({ ...this.home, yaw: this.yaw }, cat) > 0.25) this.time = Math.min(this.time, this.wait - 1.2);
      else if (this.time > this.wait) this.become('emerge');
      return;
    }

    // Unruhe steigt mit dem, was sie hört und sieht, und legt sich in der Stille langsam.
    const bang = cat.bang > 0 ? Math.max(0, 1 - Math.hypot(cat.x - this.x, cat.z - this.z) / cat.bang) * 1.6 : 0;
    // Im Flug ist die Katze lautlos. Dann zählt nur noch, wie schnell die Maus reagiert.
    const rate = cat.leaping ? 0 : alarmRate(this, cat);
    this.alarm = Math.min(1, this.alarm + bang + (rate > 0.02 ? rate : -0.16) * dt);
    this.alarm = Math.max(0, this.alarm);

    if (this.state !== 'flee') {
      this.reaction = cat.leaping && Math.hypot(cat.x - this.x, cat.z - this.z) < 3 ? this.reaction + dt : 0;
      if (this.reaction === dt) this.delay = this.alarm > VOLE.freeze ? VOLE.wary : VOLE.startle;
      if (this.alarm >= 1 || this.reaction > this.delay) {
        this.shaken = true;
        this.goal = this.home;
        this.become('flee');
        tell('squeak');
      } else if (this.alarm > VOLE.freeze && this.state !== 'freeze') this.become('freeze');
    }

    switch (this.state) {
      case 'emerge':
        this.out = Math.min(1, this.out + dt * 1.6);
        if (this.out >= 1 && this.time > 1.1) this.wander(tell);
        break;
      case 'graze':
        this.speed = 0;
        if (this.time > this.wait) this.wander(tell);
        break;
      case 'freeze':
        this.speed = 0;
        if (this.alarm < VOLE.calm) this.settle();
        break;
      case 'dart':
        if (this.run(dt, VOLE.dart)) this.settle();
        break;
      case 'flee':
        this.out = 1;
        // Auch direkt am Loch muss sie sich erst umdrehen und hineinkriechen.
        if (this.run(dt, VOLE.flee, 0.55) && this.time > VOLE.dive) {
          this.wait = between(VOLE.shaken, random);
          this.alarm = 0;
          this.become('below');
          tell('gone');
        }
    }
  }

  /** Ein Warnruf: Sie erstarrt und lauscht, flieht aber noch nicht. */
  startle(): void {
    if (this.abroad && this.state !== 'flee') this.alarm = Math.max(this.alarm, VOLE.warned);
  }

  private become(state: VoleState): void {
    this.state = state;
    this.time = 0;
    if (state === 'freeze') this.speed = 0;
  }

  private settle(): void {
    this.wait = between(VOLE.graze, this.meadow.random);
    this.become('graze');
  }

  /** Das nächste kurze Stück, nie weit vom Loch und nie durch eine Wand */
  private wander(tell: (event: VoleEvent) => void): void {
    const { random } = this.meadow;
    for (let i = 0; i < 6; i++) {
      const angle = random() * Math.PI * 2;
      const far = 0.4 + random() * (VOLE.range - 0.4);
      const goal = { x: this.home.x + Math.sin(angle) * far, z: this.home.z + Math.cos(angle) * far };
      const way = Math.hypot(goal.x - this.x, goal.z - this.z);
      if (way < 0.25 || way > 1.3 || !this.meadow.open(this, goal) || !this.meadow.open(goal, this.home)) continue;
      this.goal = goal;
      this.become('dart');
      tell('rustle');
      return;
    }
    this.settle();
  }

  /** Läuft auf das Ziel zu, auf der Flucht in Haken. true, wenn sie da ist. */
  private run(dt: number, pace: number, weave = 0.2): boolean {
    const dx = this.goal.x - this.x;
    const dz = this.goal.z - this.z;
    const left = Math.hypot(dx, dz);
    if (left < 0.05) return true;
    const swerve = Math.sin(this.time * 17) * weave * Math.min(1, left / 0.5);
    const want = Math.atan2(dx, dz) + swerve;
    const turn = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
    this.yaw += turn * (1 - Math.exp(-22 * dt));
    // Nur in Laufrichtung geht es voran, sonst kreiste sie um ihr Ziel.
    const way = Math.min(left, pace * Math.min(1, this.time * 9 + 0.15) * dt);
    const heading = Math.atan2(dx, dz) + swerve * 0.7;
    this.x += Math.sin(heading) * way;
    this.z += Math.cos(heading) * way;
    this.speed = way / dt;
    return false;
  }
}
