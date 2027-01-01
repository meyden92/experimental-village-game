import { Vole, type Meadow, type Spot, type Threat, type VoleEvent } from './vole.ts';

export const HUNT = {
  voles: 3,
  /** In diesem Ring um die Katze graben Mäuse ihr Loch (m) */
  ring: [4.5, 13],
  /** Abstand zweier Löcher */
  apart: 4,
  leave: 26,
  /** Sekunden zwischen zwei Versuchen, eine Stelle für ein Loch zu finden */
  search: 0.4,
  /** So viele Stellen prüft jeder Versuch, denn auf Höfen ist wenig Rasen. */
  tries: 5,
  /** So weit springt die Katze gezielt auf eine Maus. */
  pounce: [0.2, 1.9],
  /** Kosinus des Winkels zur Blickrichtung, in dem sie noch als Ziel gilt */
  aim: 0.62,
  /** Vorderpfoten vor der Körpermitte, und so nah daran muss die Maus beim Aufsetzen sein */
  paws: 0.17,
  grip: 0.25,
  /** So weit wendet sich die Katze einer Maus zu. */
  notice: 7,
  /** Ab hier spannt sie sich zum Sprung. */
  tense: 1.8,
  /** Kopf hinunter und wieder hoch beim Packen und Ablegen (s) */
  dip: 0.7,
  /** So lange (s) frisst sie an einer Maus, mit einem Biss alle `bite` Sekunden. */
  meal: 2.6,
  bite: 0.42,
  /** Vor dem Haus gilt eine Maus so nah an der Matte als mitgebracht. */
  door: 1.3,
  /** So weit vor der Körpermitte liegt eine abgelegte Maus */
  mouth: 0.27,
  reach: 0.4,
  gifts: 8,
} as const;

export interface CatState extends Threat {
  y: number;
  yaw: number;
  mode: 'ground' | 'air' | 'leap' | 'climb';
  swimming: boolean;
  /** Größe gegenüber der gebauten Katze */
  size?: number;
}

export interface Field extends Meadow {
  /** Kann hier ein Loch sein: weicher Boden, frei und trocken? */
  soft(x: number, z: number): boolean;
}

/** Eine Maus, die die Katze abgelegt hat */
export interface Laid extends Spot {
  yaw: number;
  /** Liegt vor der Haustür */
  gift: boolean;
}

export interface Score {
  caught: number;
  brought: number;
  gifts: Laid[];
}

export type HuntEvent = VoleEvent | 'caught' | 'missed' | 'laid' | 'brought' | 'bite' | 'eaten';
export type Lesson = 'sneak' | 'wait' | 'pounce' | 'carry' | 'lay';

/** Stelle am Boden vor dem Maul */
function muzzle({ x, z, yaw, size = 1 }: CatState): Spot {
  const reach = HUNT.mouth * size;
  return { x: x + Math.sin(yaw) * reach, z: z + Math.cos(yaw) * reach };
}

/** Die Jagd: Mäuse rund um die Katze, der Satz, der Fang und der Weg nach Hause. Kennt weder Bild noch Ton. */
export class Hunt {
  readonly voles: Vole[] = [];
  readonly laid: Laid[] = [];
  readonly score: Score;
  carrying = false;
  /** Sekunden, seit die Katze den Kopf zum Packen oder Ablegen senkt; Infinity heißt gar nicht */
  dipped = Infinity;
  /** Sekunden, seit die Katze an der Maus in ihrem Maul frisst; null heißt gar nicht */
  meal: number | null = null;
  /** Hier lag die Maus, die sie gerade packt. */
  from: Laid | null = null;
  tell: (event: HuntEvent, at: Spot) => void = () => {};
  private readonly field: Field;
  private readonly door: Spot;
  private clock = 0;
  private wasLeaping = false;
  private aimed = false;

  constructor(field: Field, door: Spot, score: Score = { caught: 0, brought: 0, gifts: [] }) {
    this.field = field;
    this.door = door;
    this.score = score;
    this.laid.push(...score.gifts);
  }

  update(dt: number, cat: CatState): void {
    this.dipped += dt;
    this.chew(dt, cat);
    this.clock += dt;
    if (this.clock > HUNT.search) {
      this.clock = 0;
      this.populate(cat);
    }
    const leaping = cat.mode === 'leap' || cat.mode === 'air';
    if (this.wasLeaping && !leaping && this.aimed) this.land(cat);
    if (!leaping) this.aimed = false;
    this.wasLeaping = leaping;
    for (const vole of this.voles) vole.update(dt, cat, (event) => this.tell(event, vole));
  }

  /** Maus, auf die ein Sprung in Richtung `heading` zielt */
  prey(cat: CatState, heading = cat.yaw): Vole | null {
    if (this.carrying || cat.swimming) return null;
    const [near, far] = HUNT.pounce;
    return this.closest(cat, (vole, distance) => {
      if (distance < near || distance > far || vole.out < 0.6) return false;
      return ((vole.x - cat.x) * Math.sin(heading) + (vole.z - cat.z) * Math.cos(heading)) / distance > HUNT.aim;
    });
  }

  /** Der Sprung gilt einer Maus. Beim Aufsetzen entscheidet sich, ob sie noch da ist. */
  pounce(): void {
    this.aimed = true;
  }

  /** Maus, der die Katze zuhört */
  noticed(cat: CatState): Vole | null {
    return this.closest(cat, (_, distance) => distance < HUNT.notice);
  }

  /** Vögel warnen auch die Mäuse. */
  warn({ x, z }: Spot, reach: number): void {
    for (const vole of this.voles) if (Math.hypot(vole.x - x, vole.z - z) < reach) vole.startle();
  }

  /** 0 bis 1: so sehr spannt sich die lauernde Katze vor dem Satz. */
  tension(cat: CatState): number {
    const vole = cat.low ? this.prey(cat) : null;
    if (!vole) return 0;
    return Math.min(1, Math.max(0, (HUNT.tense - Math.hypot(vole.x - cat.x, vole.z - cat.z)) / 0.4));
  }

  /** Liegt die Maus im Maul vor der Haustür, wenn die Katze sie jetzt ablegt? */
  private giving({ x, z }: Spot): boolean {
    return Math.hypot(x - this.door.x, z - this.door.z) < HUNT.door;
  }

  /** Frisst sie mit dieser Taste, was sie trägt? Vor der Haustür ist die Maus ein Geschenk. */
  canEat(cat: CatState): boolean {
    return this.carrying && this.meal === null && cat.mode === 'ground' && !cat.swimming && this.dipped >= HUNT.dip && !this.giving(muzzle(cat));
  }

  /** Frisst die Maus, wenn die Katze `hungry` ist, legt sie sonst ab oder nimmt eine liegende auf. false, wenn es nichts zu tun gibt. */
  act(cat: CatState, hungry = false): boolean {
    if (this.meal !== null) return true;
    if (cat.mode !== 'ground' || cat.swimming || this.dipped < HUNT.dip) return false;
    if (hungry && this.canEat(cat)) {
      this.meal = 0;
      return true;
    }
    const { x, z } = muzzle(cat);
    if (this.carrying) {
      const gift = this.giving({ x, z });
      const laid = { x, z, yaw: cat.yaw + Math.PI / 2, gift };
      this.carrying = false;
      this.dipped = 0;
      this.from = null;
      this.laid.push(laid);
      if (!gift) this.trim((l) => !l.gift, 3);
      else {
        this.score.brought++;
        this.trim((l) => l.gift, HUNT.gifts);
        this.score.gifts = this.laid.filter((l) => l.gift);
      }
      this.tell(gift ? 'brought' : 'laid', laid);
      return true;
    }
    const at = this.within(x, z);
    if (!at) return false;
    this.laid.splice(this.laid.indexOf(at), 1);
    this.take(at);
    return true;
  }

  /** Liegt eine Maus in Reichweite, die noch nicht zu Hause ist? */
  canPick(cat: CatState): boolean {
    const { x, z } = muzzle(cat);
    return !this.carrying && this.within(x, z) !== null;
  }

  atDoor(cat: Spot): boolean {
    return Math.hypot(cat.x - this.door.x, cat.z - this.door.z) < HUNT.door + 0.1;
  }

  /** Was der Spieler gerade wissen muss */
  lesson(cat: CatState): Lesson | null {
    if (this.carrying) return this.atDoor(cat) ? 'lay' : 'carry';
    const vole = this.closest(cat, (v, distance) => distance < 6 && v.state !== 'flee');
    if (!vole) return null;
    if (vole.state === 'freeze') return 'wait';
    return this.prey(cat) && Math.hypot(vole.x - cat.x, vole.z - cat.z) < 1.35 ? 'pounce' : 'sneak';
  }

  /** Wer losläuft, behält die Maus im Maul. */
  private chew(dt: number, cat: CatState): void {
    if (this.meal === null) return;
    if (cat.mode !== 'ground' || (cat.speed > 0.5 && this.meal > 0.3)) {
      this.meal = null;
      return;
    }
    const before = Math.floor(this.meal / HUNT.bite);
    this.meal += dt;
    if (this.meal >= HUNT.meal) {
      this.meal = null;
      this.carrying = false;
      return this.tell('eaten', cat);
    }
    if (Math.floor(this.meal / HUNT.bite) > before) this.tell('bite', cat);
  }

  private closest(cat: Spot, fits: (vole: Vole, distance: number) => boolean): Vole | null {
    let best: Vole | null = null;
    let least = Infinity;
    for (const vole of this.voles) {
      const distance = Math.hypot(vole.x - cat.x, vole.z - cat.z);
      if (!vole.abroad || distance >= least || !fits(vole, distance)) continue;
      best = vole;
      least = distance;
    }
    return best;
  }

  private within(x: number, z: number): Laid | null {
    return this.laid.find((l) => !l.gift && Math.hypot(l.x - x, l.z - z) < HUNT.reach) ?? null;
  }

  private land(cat: CatState): void {
    const x = cat.x + Math.sin(cat.yaw) * HUNT.paws;
    const z = cat.z + Math.cos(cat.yaw) * HUNT.paws;
    const vole = this.closest({ x, z }, (_, distance) => distance < HUNT.grip);
    if (!vole) return this.tell('missed', { x, z });
    vole.state = 'caught';
    this.voles.splice(this.voles.indexOf(vole), 1);
    this.score.caught++;
    this.take({ x: vole.x, z: vole.z, yaw: vole.yaw, gift: false });
    this.tell('caught', vole);
  }

  private take(from: Laid): void {
    this.carrying = true;
    this.dipped = 0;
    this.from = from;
  }

  private trim(kind: (laid: Laid) => boolean, most: number): void {
    while (this.laid.filter(kind).length > most) this.laid.splice(this.laid.findIndex(kind), 1);
  }

  /** Löcher weit hinter der Katze verschwinden, vor ihr entstehen neue. */
  private populate(cat: Spot): void {
    const { voles, field } = this;
    for (let i = voles.length - 1; i >= 0; i--) {
      const vole = voles[i]!;
      const far = Math.hypot(vole.home.x - cat.x, vole.home.z - cat.z);
      if (far > HUNT.leave || (vole.shaken && vole.state === 'below' && vole.time > 3 && far > 8)) voles.splice(i, 1);
    }
    if (voles.length >= HUNT.voles) return;
    for (let i = 0; i < HUNT.tries; i++) {
      const angle = field.random() * Math.PI * 2;
      const far = HUNT.ring[0] + field.random() * (HUNT.ring[1] - HUNT.ring[0]);
      const home = { x: cat.x + Math.sin(angle) * far, z: cat.z + Math.cos(angle) * far };
      if (voles.some((v) => Math.hypot(v.home.x - home.x, v.home.z - home.z) < HUNT.apart)) continue;
      if (field.soft(home.x, home.z)) return void voles.push(new Vole(home, field));
    }
  }
}
