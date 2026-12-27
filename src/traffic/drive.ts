import { RANKS } from './format.ts';
import { limitAt, placeOn, type Lane, type Network, type Spot, type Zone } from './network.ts';

/** Maße und Fahrweise einer Fahrzeugart */
export interface Build {
  /** Länge und Breite in m */
  length: number;
  width: number;
  height: number;
  /** Vorder- und Hinterachse vor der Mitte (m), hinten negativ */
  front: number;
  rear: number;
  /** Höchstes Tempo in m/s */
  top?: number;
}

/** Was die Autos von der Katze wissen: Ort, Höhe über der Fahrbahn und Bewegung in m/s */
export interface Pedestrian { x: number; z: number; height: number; vx: number; vz: number }

/** Beschleunigen und ruhiges Bremsen, Notbremsung (m/s²) */
const PULL = 1.5;
const BRAKE = 1.9;
const HARD = 9;
/** Abstand zum Vordermann im Stand (m) und in Sekunden Fahrzeit */
const GAP = 2.2;
const HEADWAY = 1.3;
/** So weit (m) plant ein Auto seinen Weg voraus. */
const AHEAD = 150;

/** Platz neben dem Auto (m), in dem eine Katze als im Weg gilt, und in dem das Auto nur noch langsam vorbeifährt */
const CAT = { side: 0.55, front: 1.6, near: 3.4, slow: 5, seconds: 1.4, touch: 0.45, pause: 1.1 };
/** Nach so vielen Sekunden Warten auf die Katze wird gehupt, danach seltener. */
const HONK = { first: 6, again: 11 };

/** Wer Vorfahrt hat und in weniger als so vielen Sekunden da ist, wird vorgelassen. */
const ACCEPT = 4.5;
/** Warten alle aufeinander, fährt nach so vielen Sekunden der Erste. */
const PATIENCE = 5;

/** Verteilung der Autos um den Blickpunkt (m) */
export const RANGE = { near: 240, seen: 330, far: 430, gone: 480, between: 45, first: 60 };

let numbers = 0;

export class Car {
  readonly id = numbers++;
  readonly build: Build;
  lane: Lane;
  /** Weg der Mitte auf der Spur */
  s: number;
  speed: number;
  accel = 0;
  /** Zuletzt befahrene Spuren, die jüngste zuerst, und die nächsten */
  readonly trail: Lane[] = [];
  readonly route: Lane[] = [];
  /** Mitte zwischen den Achsen, Blickrichtung und Lenkeinschlag (rad, links positiv) */
  x = 0;
  z = 0;
  yaw = 0;
  steer = 0;
  /** Gefahrener Weg in m, dreht die Räder */
  way = 0;
  /** -1 rechts, 1 links, 0 geradeaus: Blinker */
  signal = 0;
  braking = false;
  /** Sekunden, seit die Katze im Weg ist, und Zahl der Huptöne bisher */
  held = 0;
  honks = 0;
  /** Wartezeit an einer Kreuzung */
  waited = 0;
  /** Bogen, für den das Auto die Kreuzung hat */
  granted: Lane | null = null;
  zone: Zone | null = null;
  private pause = 0;
  private dawdle: number;

  constructor(build: Build, lane: Lane, s: number, dawdle: number) {
    this.build = build;
    this.lane = lane;
    this.s = s;
    this.dawdle = dawdle;
    this.speed = this.wish();
  }

  /** Tempo, das der Fahrer hier gern hätte */
  wish(): number {
    return Math.min(limitAt(this.lane, this.s) * this.dawdle, this.build.top ?? Infinity);
  }

  /** Stelle auf dem eigenen Weg, `offset` Meter vor der Mitte */
  along(offset: number, spot: Spot): Spot {
    const { lane, s } = this.find(offset);
    return placeOn(lane, s, spot);
  }

  /** Spur und Weg darauf, `offset` Meter vor der Mitte */
  find(offset: number): { lane: Lane; s: number } {
    let [lane, s] = [this.lane, this.s + offset];
    for (let i = 0; s < 0 && i < this.trail.length; i++) s += (lane = this.trail[i]!).length;
    for (let i = 0; s > lane.length && i < this.route.length; i++) {
      s -= lane.length;
      lane = this.route[i]!;
    }
    return { lane, s };
  }

  /** Bremst für die Katze; true, solange das Auto ihretwegen steht. */
  minds(danger: boolean, dt: number): boolean {
    this.pause = danger ? CAT.pause : Math.max(this.pause - dt, 0);
    if (this.pause > 0 && this.speed < 0.3) this.held += dt;
    else if (this.pause === 0) this.held = this.honks = 0;
    return this.pause > 0;
  }
}

const front: Spot = { x: 0, z: 0, hx: 0, hz: 0 };
const back: Spot = { ...front };
const probe: Spot = { ...front };

/** Wunschbeschleunigung hinter einem Hindernis im Abstand `gap`, das mit `speed` fährt */
function follow(v: number, wish: number, gap: number, speed: number): number {
  const free = 1 - (v / Math.max(wish, 0.1)) ** 4;
  if (gap === Infinity) return PULL * free;
  const want = GAP + Math.max(0, v * HEADWAY + (v * (v - speed)) / (2 * Math.sqrt(PULL * BRAKE)));
  return PULL * (free - (want / Math.max(gap, 0.05)) ** 2);
}

/** Beschleunigung, um nach `gap` Metern zu stehen; bremst erst, wenn es sich lohnt. */
function halt(v: number, gap: number, wish: number): number {
  if (gap <= 0.15) return -HARD;
  const need = (v * v) / (2 * gap);
  if (need < BRAKE * 0.75) return Math.min(PULL * (1 - (v / Math.max(Math.min(wish, Math.sqrt(1.5 * gap)), 0.1)) ** 4), PULL);
  return -need * 1.04;
}

export interface TrafficOptions {
  random: () => number;
  builds: readonly { build: Build; share: number }[];
}

/** Lässt Autos über die Spuren fahren. Ohne Zeichnen, damit es sich prüfen lässt. */
export class Traffic {
  readonly cars: Car[] = [];
  /** Wird für jedes Auto gerufen, das verschwindet. */
  onGone: (car: Car) => void = () => {};
  onHonk: (car: Car) => void = () => {};
  private readonly network: Network;
  private readonly random: () => number;
  private readonly builds: TrafficOptions['builds'];
  /** Stellen, an denen Autos erscheinen können, Hauptstraßen öfter */
  private readonly starts: { lane: Lane; s: number }[] = [];
  private readonly on = new Map<number, Car[]>();
  private started = false;
  private readonly last = { x: Infinity, z: Infinity };

  constructor(network: Network, { random, builds }: TrafficOptions) {
    this.network = network;
    this.random = random;
    this.builds = builds;
    for (const lane of network.lanes) {
      if (lane.turn || lane.rank === RANKS.ring) continue;
      const often = lane.rank === RANKS.main ? 4 : lane.rank === RANKS.through ? 2 : 1;
      for (let s = 12; s < lane.length - 12; s += 20) for (let n = 0; n < often; n++) this.starts.push({ lane, s });
    }
  }

  /**
   * Ein Schritt. `eye` ist der Blickpunkt, um den herum gefahren wird, `seen` sagt, ob eine Stelle gerade im Bild ist,
   * `count` die gewünschte Zahl Autos.
   */
  update(dt: number, eye: { x: number; z: number }, count: number, cat: Pedestrian | null, seen: (x: number, z: number) => boolean = () => false): void {
    this.populate(eye, count, seen);
    if (dt <= 0) return;
    this.on.clear();
    for (const car of this.cars) {
      const there = this.on.get(car.lane.id);
      if (there) there.push(car);
      else this.on.set(car.lane.id, [car]);
    }
    for (const car of this.cars) this.plan(car, dt, cat);
    for (const car of [...this.cars]) this.move(car, dt, cat);
  }

  remove(car: Car): void {
    const i = this.cars.indexOf(car);
    if (i < 0) return;
    this.cars.splice(i, 1);
    this.onGone(car);
  }

  /** Setzt ein Auto auf eine Spur, auch für Prüfungen. */
  add(build: Build, lane: Lane, s: number): Car {
    const car = new Car(build, lane, s, 0.88 + this.random() * 0.16);
    this.extend(car);
    this.pose(car);
    this.cars.push(car);
    return car;
  }

  private populate(eye: { x: number; z: number }, count: number, seen: (x: number, z: number) => boolean): void {
    for (const car of [...this.cars]) {
      const d = Math.hypot(car.x - eye.x, car.z - eye.z);
      const spare = this.cars.length > count && d > RANGE.near && !seen(car.x, car.z);
      if (d > RANGE.gone || spare) this.remove(car);
    }
    // Nach einem Sprung an eine andere Stelle ist auch dort schon Verkehr.
    if (Math.hypot(eye.x - this.last.x, eye.z - this.last.z) > RANGE.near) this.started = false;
    this.last.x = eye.x;
    this.last.z = eye.z;
    // Zu Beginn dürfen sie schon in der Nähe unterwegs sein.
    const nearest = this.started ? RANGE.near : RANGE.first;
    for (let tries = this.started ? 6 : 4000; tries > 0 && this.cars.length < count; tries--) {
      const { lane, s } = this.starts[Math.floor(this.random() * this.starts.length)] ?? {};
      if (!lane || s === undefined) break;
      const { x, z, hx, hz } = placeOn(lane, s, probe);
      const [dx, dz] = [eye.x - x, eye.z - z];
      const d = Math.hypot(dx, dz);
      if (d < nearest || d > RANGE.far || (this.started && d < RANGE.seen && seen(x, z))) continue;
      // Lieber solche, die herkommen
      if (dx * hx + dz * hz < 0 && this.random() < 0.7) continue;
      if (this.cars.some((o) => Math.hypot(o.x - x, o.z - z) < RANGE.between)) continue;
      this.add(this.pick(), lane, s);
    }
    this.started = true;
  }

  private pick(): Build {
    let left = this.random() * this.builds.reduce((sum, { share }) => sum + share, 0);
    for (const { build, share } of this.builds) if ((left -= share) <= 0) return build;
    return this.builds[0]!.build;
  }

  /** Sucht den Weg so weit voraus, wie das Auto schauen muss. */
  private extend(car: Car): void {
    let far = car.lane.length - car.s;
    for (const lane of car.route) far += lane.length;
    while (far < AHEAD) {
      const last = car.route.at(-1) ?? car.lane;
      if (!last.next.length) return;
      const choices = last.next.map((id) => this.network.lanes[id]!);
      // Durchgangsverkehr bleibt meist auf den großen Straßen.
      const weights = choices.map((lane) => {
        const target = lane.turn && lane.next.length ? this.network.lanes[lane.next[0]!]! : lane;
        return target.rank === RANKS.side ? 1 : target.rank === RANKS.through ? 2 : 5;
      });
      let left = this.random() * weights.reduce((a, b) => a + b, 0);
      const next = choices[weights.findIndex((w) => (left -= w) <= 0)] ?? choices[0]!;
      car.route.push(next);
      far += next.length;
    }
  }

  private plan(car: Car, dt: number, cat: Pedestrian | null): void {
    const v = car.speed;
    const half = car.build.length / 2;
    let wish = car.wish();
    let accel = Infinity;
    const hold = (value: number) => { if (value < accel) accel = value; };

    // Kurven und Tempo der nächsten Spuren
    let ahead = car.lane.length - car.s;
    const reach = (v * v) / (2 * BRAKE) + v * 2 + 18;
    for (const lane of car.route) {
      if (ahead > reach) break;
      wish = Math.min(wish, Math.sqrt(lane.limits[0]! ** 2 + 2 * 1.4 * Math.max(ahead, 0)));
      ahead += lane.length;
    }

    // Vordermann
    const leader = this.leader(car, reach);
    hold(follow(v, wish, leader ? leader.gap : Infinity, leader ? leader.speed : 0));

    // Kreuzung
    const at = car.route.findIndex((lane) => lane.turn);
    let toTurn = car.lane.length - car.s - half;
    for (let i = 0; i < at; i++) toTurn += car.route[i]!.length;
    const turn = car.lane.turn ? null : car.route[at];
    car.signal = this.signal(car, toTurn);
    if (turn && car.granted !== turn && toTurn < (v * v) / (2 * BRAKE * 0.8) + 9) {
      if (this.free(car, turn)) {
        car.granted = turn;
        car.waited = 0;
      } else {
        if (v < 0.5) car.waited += dt;
        // Wer schon halb drauf steht, hält trotzdem an.
        hold(halt(v, toTurn - 0.4, wish));
      }
    }

    // Engstelle
    this.narrow(car, half, v, wish, hold);

    // Katze
    const { danger, gap, near } = cat ? this.meets(car, cat, reach) : { danger: false, gap: Infinity, near: Infinity };
    const minding = car.minds(danger, dt);
    if (near < Infinity) wish = Math.min(wish, Math.sqrt(CAT.slow ** 2 + 2 * BRAKE * Math.max(near - 4, 0)));
    if (near < Infinity) hold(v > wish ? -Math.min((v - wish) * 1.5, 4) : PULL);
    // Springt sie auf ein fahrendes Auto, hält es ohne Ruck.
    if (danger) hold(gap > 0 ? halt(v, gap, wish) : near > 0 ? -HARD : -3.5);
    else if (minding && v < 1.5) hold(-BRAKE);
    if (car.held > HONK.first + car.honks * HONK.again) {
      car.honks++;
      this.onHonk(car);
    }

    accel = Math.min(Math.max(accel, -HARD), PULL);
    // Sanft anziehen und den Fuß nehmen, nur eine Notbremsung greift sofort.
    const jerk = accel < -3.5 ? 60 : 4;
    car.accel += Math.min(Math.max(accel - car.accel, -jerk * dt * 2), jerk * dt);
    car.braking = car.accel < -0.45 || (v < 0.2 && accel < 0.2);
  }

  private signal(car: Car, toTurn: number): number {
    const turn = car.lane.turn ? car.lane : toTurn < 45 ? car.route.find((lane) => lane.turn) : undefined;
    if (!turn) return 0;
    const target = this.network.lanes[turn.next[0]!];
    const source = car.lane.turn ? car.trail[0] : car.lane;
    // In den Kreisverkehr blinkt niemand, hinaus schon.
    if (target?.rank === RANKS.ring) return 0;
    if (source?.rank === RANKS.ring) return -1;
    const [a, b] = [placeOn(turn, 0, front), placeOn(turn, turn.length, back)];
    const angle = Math.atan2(a.hx * b.hz - a.hz * b.hx, a.hx * b.hx + a.hz * b.hz);
    return Math.abs(angle) < 0.6 ? 0 : angle > 0 ? -1 : 1;
  }

  /** Nächstes Auto auf dem eigenen Weg */
  private leader(car: Car, reach: number): { gap: number; speed: number } | null {
    let best: { gap: number; speed: number } | null = null;
    const half = car.build.length / 2;
    const take = (center: number, other: Car) => {
      const gap = center - half - other.build.length / 2;
      if (!best || gap < best.gap) best = { gap, speed: other.speed };
    };
    let before = -car.s;
    for (let i = -1; i < car.route.length; i++) {
      const lane = i < 0 ? car.lane : car.route[i]!;
      if (before > reach) break;
      for (const other of this.on.get(lane.id) ?? []) if (other !== car && before + other.s > 0) take(before + other.s, other);
      // Das Heck eines Autos, das eben abgebogen ist, steht noch auf dieser Spur.
      for (const id of lane.next) {
        if (this.network.lanes[id] === (i + 1 < car.route.length ? car.route[i + 1] : null)) continue;
        for (const other of this.on.get(id) ?? []) if (other !== car && other.trail[0] === lane && other.s < other.build.length / 2 + 0.5) take(before + lane.length + other.s, other);
      }
      before += lane.length;
    }
    return best;
  }

  /** Belegt ein Auto diesen Bogen, auch nur noch mit dem Heck? */
  private occupies(car: Car, turn: Lane): boolean {
    if (car.lane === turn || car.granted === turn) return true;
    return car.trail[0] === turn && car.s < car.build.length / 2 + 0.6;
  }

  private free(car: Car, turn: Lane): boolean {
    for (const other of this.cars) {
      if (other === car) continue;
      for (const id of turn.crosses) if (this.occupies(other, this.network.lanes[id]!)) return false;
    }
    // Nicht in eine Kreuzung fahren, hinter der es sich staut
    const exit = this.network.lanes[turn.next[0]!];
    if (exit) for (const other of this.on.get(exit.id) ?? []) if (other.speed < 1 && other.s - other.build.length / 2 < car.build.length + 2) return false;
    if (car.waited > PATIENCE + (car.id % 7) * 0.4) return true;
    for (const other of this.cars) {
      if (other === car || other.held > 0) continue;
      let way = other.lane.length - other.s - other.build.length / 2;
      for (const lane of other.route) {
        if (lane.turn) {
          if (turn.yields.includes(lane.id)) {
            if (way / Math.max(other.speed, 2.5) < ACCEPT) return false;
          }
          break;
        }
        way += lane.length;
      }
    }
    return true;
  }

  private narrow(car: Car, half: number, v: number, wish: number, hold: (accel: number) => void): void {
    if (car.zone && (car.s - half > car.zone.to || !this.network.narrow[car.lane.id]!.includes(car.zone))) car.zone = null;
    if (car.zone) return;
    const zone = this.network.narrow[car.lane.id]!.find(({ to }) => car.s - half < to);
    if (!zone) return;
    const gap = zone.from - car.s - half;
    if (gap > (v * v) / (2 * BRAKE * 0.8) + 9) return;
    const taken = this.cars.some((other) => other !== car && other.lane.id === zone.other
      && (other.zone?.from === zone.otherFrom || (other.s + other.build.length / 2 > zone.otherFrom && other.s - other.build.length / 2 < zone.otherTo)));
    // Wer schon darin ist (eben erst erschienen), fährt durch.
    if (!taken || gap < -1) car.zone = zone;
    else hold(halt(v, gap, wish));
  }

  /** Ist die Katze im Weg, und wie weit ist sie weg? */
  private meets(car: Car, cat: Pedestrian, reach: number): { danger: boolean; gap: number; near: number } {
    const none = { danger: false, gap: Infinity, near: Infinity };
    const { length, width, height } = car.build;
    const [half, side] = [length / 2, width / 2];
    if (Math.hypot(cat.x - car.x, cat.z - car.z) > reach + half + 6) return none;
    // Über dem Auto: auf einem Dach oder Baum daneben
    if (cat.height > height + 1.2) return none;
    // Auf, unter oder dicht am Auto
    const [sin, cos] = [Math.sin(car.yaw), Math.cos(car.yaw)];
    const [dx, dz] = [cat.x - car.x, cat.z - car.z];
    const [lateral, forward] = [dx * cos - dz * sin, dx * sin + dz * cos];
    if (Math.abs(lateral) < side + CAT.touch * 0.6 && Math.abs(forward) < half + CAT.touch) return { danger: true, gap: 0, near: 0 };
    let [gap, near] = [Infinity, Infinity];
    // Der eigene Weg voraus und die Katze dort, wo sie sein wird, wenn das Auto kommt
    for (let d = half; d < half + reach; d += 0.8) {
      const { x, z, hx, hz } = car.along(d, probe);
      const until = Math.min((d - half) / Math.max(car.speed, 2), CAT.seconds);
      for (let k = 0; k <= 3; k++) {
        const t = (until * k) / 3;
        const [cx, cz] = [cat.x + cat.vx * t - x, cat.z + cat.vz * t - z];
        const off = Math.abs(cx * hz - cz * hx), on = Math.abs(cx * hx + cz * hz);
        if (on > 0.8) continue;
        if (off < side + CAT.side) gap = Math.min(gap, Math.max(d - half - CAT.front, 0));
        if (off < side + CAT.near) near = Math.min(near, d - half);
      }
      if (gap < Infinity) break;
    }
    return { danger: gap < Infinity, gap, near };
  }

  private move(car: Car, dt: number, cat: Pedestrian | null): void {
    const before = car.speed;
    car.speed = Math.max(0, before + car.accel * dt);
    if (car.speed === 0 && car.accel < 0) car.accel = 0;
    let step = ((before + car.speed) / 2) * dt;
    // Letzte Sicherung: In die Katze hinein fährt kein Auto.
    if (cat && step > 0 && cat.height < car.build.height) {
      const [sin, cos] = [Math.sin(car.yaw), Math.cos(car.yaw)];
      const [dx, dz] = [cat.x - car.x, cat.z - car.z];
      const forward = dx * sin + dz * cos - car.build.length / 2;
      if (Math.abs(dx * cos - dz * sin) < car.build.width / 2 + 0.2 && forward > -0.6 && forward < 0.35 + step) step = car.speed = car.accel = 0;
    }
    car.s += step;
    car.way += step;
    while (car.s > car.lane.length) {
      const next = car.route.shift();
      if (!next) return this.remove(car);
      car.s -= car.lane.length;
      car.trail.unshift(car.lane);
      car.trail.length = Math.min(car.trail.length, 4);
      car.lane = next;
      if (!next.turn) car.granted = null;
    }
    this.extend(car);
    this.pose(car);
  }

  /** Beide Achsen stehen auf dem Weg, daraus folgen Lage und Lenkeinschlag. */
  private pose(car: Car): void {
    const { front: f, rear: r } = car.build;
    car.along(f, front);
    car.along(r, back);
    const [dx, dz] = [front.x - back.x, front.z - back.z];
    const long = Math.hypot(dx, dz) || 1;
    car.yaw = Math.atan2(dx, dz);
    const share = -r / (f - r);
    car.x = back.x + dx * share;
    car.z = back.z + dz * share;
    const turn = Math.atan2(front.hx * dz - front.hz * dx, front.hx * dx + front.hz * dz);
    car.steer = Math.min(Math.max(long ? turn : 0, -0.6), 0.6);
  }
}
