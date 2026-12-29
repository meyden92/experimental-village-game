/** Verhalten der Vögel in der Luft: Schwalben jagen kreuz und quer, Tauben ziehen gemeinsam Kreise. Kennt weder Bild noch Ton. */

export interface Spot {
  x: number;
  y: number;
  z: number;
}

/** Was die Vögel von der Welt wissen müssen */
export interface Air {
  random(): number;
  /** Höhe, über der an dieser Stelle nichts mehr im Weg ist: Boden, Dach oder Baumkrone */
  floor(x: number, z: number): number;
  /** Freies Feld, über dem sie tief jagen können */
  open(x: number, z: number): boolean;
}

export interface SkySpecies {
  /** Fluggeschwindigkeit in m/s */
  speed: number;
  /** Engste Kurve in rad/s */
  turn: number;
  /** Flügelschläge je Sekunde */
  beat: number;
  /** Dauer von Schlagen und Gleiten zusammen (s) und Anteil des Schlagens */
  rhythm: readonly [time: number, beating: number];
  /** Ausschlag der Flügel nach oben und unten (rad) */
  sweep: number;
  /** Höhe über dem, was im Weg ist (m) */
  above: readonly [number, number];
}

export const SWALLOW: SkySpecies = { speed: 10.5, turn: 2.6, beat: 6.5, rhythm: [1.5, 0.58], sweep: 0.75, above: [1.5, 11] };
export const PIGEON: SkySpecies = { speed: 13, turn: 1.3, beat: 6, rhythm: [4.2, 0.72], sweep: 0.85, above: [4, 7] };

export const SKY = {
  /** So weit um die Kamera suchen sich die Schwalben Ziele (m) */
  hunt: [8, 55],
  /** Anteil der Ziele dicht über dem freien Feld und deren Höhe (m) */
  low: 0.45,
  lowHeight: [1.4, 4],
  /** Radius des Taubenkreises und Abstand seiner Mitte von der Kamera (m) */
  circle: 36,
  centre: [18, 50],
  /** So lange kreisen sie an einer Stelle (s) und so schnell wandert die Mitte (m/s) */
  stay: [25, 60],
  drift: 5,
  /** Ab hier sind sie verschwunden, von hier kommen sie zurück (m) */
  gone: 190,
  arrive: 165,
} as const;

/** So oft (s) und so weit voraus (m) schaut ein Vogel nach Hindernissen. */
const LOOK = { every: 0.12, ahead: [0, 5, 10, 15, 20] };

const between = ([a, b]: readonly [number, number], random: () => number) => a + (b - a) * random();
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export class SkyBird implements Spot {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  /** Steigwinkel und Schräglage in der Kurve (rad) */
  climb = 0;
  bank = 0;
  /** Winkel der Flügel und Nachhängen der Spitzen (rad) */
  flap = 0;
  bend = 0;
  readonly goal: Spot = { x: 0, y: 0, z: 0 };
  /** Sekunden bis zum nächsten Ziel */
  goalFor = 0;
  private readonly species: SkySpecies;
  private readonly air: Air;
  private rate = 0;
  private vy = 0;
  private lookIn: number;
  private floor = -Infinity;
  private beat: number;
  private time: number;
  private strength = 1;

  constructor(species: SkySpecies, air: Air) {
    this.species = species;
    this.air = air;
    this.lookIn = air.random() * LOOK.every;
    this.beat = air.random();
    this.time = air.random() * species.rhythm[0];
  }

  put(x: number, y: number, z: number, yaw: number): void {
    Object.assign(this, { x, y, z, yaw, climb: 0, bank: 0, rate: 0, vy: 0, goalFor: 0, lookIn: 0 });
  }

  /** `hurry`: Vielfaches der Fluggeschwindigkeit */
  update(dt: number, hurry = 1): void {
    const { species, air, goal } = this;
    const speed = species.speed * hurry;
    if ((this.lookIn -= dt) <= 0) {
      this.lookIn = LOOK.every;
      this.floor = Math.max(...LOOK.ahead.map((m) => {
        // Den Bogen entlang, den er gerade fliegt
        const yaw = this.yaw + (this.rate * m) / speed / 2;
        return air.floor(this.x + Math.sin(yaw) * m, this.z + Math.cos(yaw) * m);
      }));
    }
    const off = wrap(Math.atan2(goal.x - this.x, goal.z - this.z) - this.yaw);
    const low = this.floor + species.above[0] - this.y;
    // Wer über ein Hindernis steigen muss, dreht erst danach weiter.
    const turn = species.turn * (low > 0 ? 0.3 : 1);
    this.rate += (clamp(off * 2.2, -turn, turn) - this.rate) * ease(5, dt);
    this.yaw = wrap(this.yaw + this.rate * dt);

    const wanted = low > 0 ? Math.min(speed * 0.9, 2 + low * 3) : clamp((Math.max(goal.y, this.floor + species.above[0]) - this.y) * 0.9, -speed * 0.35, speed * 0.4);
    this.vy += (wanted - this.vy) * ease(low > 0 ? 9 : 3, dt);

    const flat = Math.sqrt(Math.max(speed * speed - this.vy * this.vy, speed));
    this.x += Math.sin(this.yaw) * flat * dt;
    this.y += this.vy * dt;
    this.z += Math.cos(this.yaw) * flat * dt;
    this.climb = Math.atan2(this.vy, flat);
    // Wie ein Flugzeug: Die Schräglage hält die Kurve. Nach links (+x) senkt sich der linke Flügel.
    this.bank += (-Math.atan((this.rate * flat) / 9.81) * 0.85 - this.bank) * ease(8, dt);

    // Beim Steigen schlagen sie durch, sonst wechseln Schlagen und Gleiten.
    this.time += dt;
    const [length, beating] = species.rhythm;
    const busy = this.vy > 1 || (this.time % length) / length < beating;
    this.strength += ((busy ? 1 : 0) - this.strength) * ease(9, dt);
    this.beat = (this.beat + dt * species.beat) % 1;
    const phase = this.beat * Math.PI * 2;
    this.flap = 0.12 + Math.sin(phase) * species.sweep * this.strength;
    this.bend = -0.12 - Math.cos(phase) * species.sweep * 0.7 * this.strength;
  }
}

/** Ein Trupp in der Luft rund um die Kamera */
export abstract class SkyFlock {
  readonly birds: readonly SkyBird[];
  readonly species: SkySpecies;
  state: 'gone' | 'here' | 'leaving' = 'gone';
  /** Nachts und im Regen ist die Luft leer. */
  asleep = false;
  protected readonly air: Air;
  private fresh = true;
  private wait = 0;

  constructor(count: number, species: SkySpecies, air: Air) {
    this.species = species;
    this.air = air;
    this.birds = Array.from({ length: count }, () => new SkyBird(species, air));
  }

  update(dt: number, eye: Spot): void {
    if (this.state === 'gone') {
      if (this.asleep) {
        this.fresh = false;
        return;
      }
      if ((this.wait -= dt) > 0) return;
      this.arrive(eye);
    }
    if (this.asleep && this.state === 'here') this.state = 'leaving';
    else if (!this.asleep && this.state === 'leaving') this.state = 'here';
    if (this.state === 'here') this.lead(dt, eye);
    let nearest = Infinity;
    for (const bird of this.birds) {
      if (this.state === 'leaving') {
        const away = Math.atan2(bird.x - eye.x, bird.z - eye.z);
        Object.assign(bird.goal, { x: bird.x + Math.sin(away) * 60, y: bird.y + 4, z: bird.z + Math.cos(away) * 60 });
        bird.goalFor = 0;
      }
      bird.update(dt, this.state === 'here' ? this.hurry(bird) : 1);
      nearest = Math.min(nearest, Math.hypot(bird.x - eye.x, bird.z - eye.z));
    }
    // Schlafen gegangen, oder der Spieler ist an einen anderen Ort gereist.
    if (nearest > SKY.gone) {
      this.state = 'gone';
      this.wait = 2;
    }
  }

  /** Setzt die Ziele. */
  protected abstract lead(dt: number, eye: Spot): void;
  protected abstract gather(eye: Spot): void;

  protected hurry(_bird: SkyBird): number {
    return 1;
  }

  /** Beim ersten Mal sind sie schon da, später kommen sie von weit her geflogen. */
  private arrive(eye: Spot): void {
    const { random, floor } = this.air;
    const angle = random() * Math.PI * 2;
    this.gather(eye);
    for (const bird of this.birds) {
      const [from, far, spread] = this.fresh ? [random() * Math.PI * 2, between([15, 45], random), 0] : [angle, SKY.arrive, 12];
      const x = eye.x + Math.sin(from) * far + (random() - 0.5) * spread;
      const z = eye.z + Math.cos(from) * far + (random() - 0.5) * spread;
      bird.put(x, Math.max(floor(x, z), eye.y) + between([6, 14], random), z, from + Math.PI);
    }
    this.fresh = false;
    this.state = 'here';
  }
}

/** Jede Schwalbe jagt für sich. */
export class Swallows extends SkyFlock {
  constructor(count: number, air: Air) {
    super(count, SWALLOW, air);
  }

  protected gather(): void {}

  protected lead(dt: number, eye: Spot): void {
    const { random, floor, open } = this.air;
    for (const bird of this.birds) {
      const { goal } = bird;
      if ((bird.goalFor -= dt) > 0 && Math.hypot(goal.x - bird.x, goal.z - bird.z) > 5) continue;
      const angle = random() * Math.PI * 2;
      const far = between(SKY.hunt, random);
      goal.x = eye.x + Math.sin(angle) * far;
      goal.z = eye.z + Math.cos(angle) * far;
      goal.y = floor(goal.x, goal.z) + (random() < SKY.low && open(goal.x, goal.z) ? between(SKY.lowHeight, random) : between(this.species.above, random));
      bird.goalFor = 3 + random() * 4;
    }
  }
}

/** Haustauben fliegen dicht beisammen im Kreis über den Dächern. */
export class Pigeons extends SkyFlock {
  private readonly centre = { x: 0, z: 0 };
  private readonly next = { x: 0, z: 0 };
  private angle = 0;
  private stay = 0;
  private roof = -Infinity;
  private roofIn = 0;
  /** Platz im Trupp: Vorsprung auf dem Kreis (rad), nach außen und nach oben (m) */
  private readonly places: readonly (readonly [number, number, number])[];

  constructor(count: number, air: Air) {
    super(count, PIGEON, air);
    this.places = this.birds.map((_, i) => [-i * 0.035 - air.random() * 0.03, (i % 3 - 1) * 1.6 + air.random() * 0.8, air.random() * 2.4]);
  }

  protected gather(eye: Spot): void {
    this.move(eye);
    Object.assign(this.centre, this.next);
    this.roofIn = 0;
  }

  protected lead(dt: number, eye: Spot): void {
    const { centre, next, birds } = this;
    if ((this.stay -= dt) < 0 || Math.hypot(next.x - eye.x, next.z - eye.z) > SKY.centre[1] * 2) this.move(eye);
    const [dx, dz] = [next.x - centre.x, next.z - centre.z];
    const step = Math.min(1, (SKY.drift * dt) / Math.max(Math.hypot(dx, dz), 0.01));
    centre.x += dx * step;
    centre.z += dz * step;
    this.angle += (this.species.speed / SKY.circle) * dt;
    if ((this.roofIn -= dt) < 0) {
      // Eine Höhe für die ganze Runde, sonst wippt der Trupp über jedem Haus.
      this.roofIn = 1.5;
      this.roof = Math.max(...Array.from({ length: 12 }, (_, i) => this.air.floor(centre.x + Math.sin((i / 6) * Math.PI) * SKY.circle, centre.z + Math.cos((i / 6) * Math.PI) * SKY.circle)));
    }
    birds.forEach(({ goal }, i) => {
      const [ahead, out, up] = this.places[i]!;
      const angle = this.angle + ahead;
      goal.x = centre.x + Math.sin(angle) * (SKY.circle + out);
      goal.z = centre.z + Math.cos(angle) * (SKY.circle + out);
      goal.y = this.roof + this.species.above[1] + up;
    });
  }

  /** Wer zurückhängt, holt auf. */
  protected override hurry({ goal, x, z }: SkyBird): number {
    return clamp(1 + (Math.hypot(goal.x - x, goal.z - z) - 9) * 0.05, 0.75, 1.5);
  }

  private move(eye: Spot): void {
    const { random } = this.air;
    const angle = random() * Math.PI * 2;
    const far = between(SKY.centre, random);
    Object.assign(this.next, { x: eye.x + Math.sin(angle) * far, z: eye.z + Math.cos(angle) * far });
    this.stay = between(SKY.stay, random);
  }
}
