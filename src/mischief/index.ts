import * as THREE from 'three/webgpu';
import type { CatPlayer, Prankster } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import type { Kit, KitPart } from '../props/kit.ts';
import { groundNormal } from '../cat/collision.ts';
import { catalog } from '../props/format.ts';
import { LooseProps, TRAITS, type LooseItem, type Stuff, type Trait } from '../props/loose.ts';
import type { PartName } from '../props/materials.ts';
import { sharedProps } from '../props/shared.ts';
import { Body, bump, shapeOf, shove, STEP, type Shape, type Surroundings } from './body.ts';
import { actor, Stage, type Actor } from './stage.ts';
import { inGoal } from './goals.ts';
import { Swipe } from './swipe.ts';

/** Katzenunfug: umwerfen, herunterschubsen, klauen, fressen, einsammeln. Anleitung: docs/unfug.md */

export type MischiefEvent =
  /** Etwas prallt auf, `strength` in m/s */
  | { type: 'knock'; stuff: Stuff; strength: number; at: THREE.Vector3 }
  | { type: 'topple' | 'break' | 'grab' | 'eat' | 'find' | 'crunch' | 'goal'; model: string; id?: string; stuff: Stuff; at: THREE.Vector3; high?: boolean };

/** Was die Taste gerade tut und wo es angezeigt wird */
export interface Offer {
  verb: string;
  at: THREE.Vector3;
}

/** Reichweite der Katze (m) und Blickwinkel, in dem sie etwas bemerkt (Kosinus) */
const REACH = { paw: 0.85, mouth: 0.75, ahead: 0.25 };
/** Höhe der Dinge über den Pfoten, an die Pfote und Maul kommen (m) */
const HEIGHT = { low: -0.12, paw: 0.42, mouth: 0.2 };
/** Schneller als `base + kg · perKilo` (m/s) wirft die Katze im Vorbeilaufen um. */
const RAM = { base: 0.7, perKilo: 0.5 };
/** Schwung eines Hiebs (m/s am Gegenstand): am Boden kippt er, auf dem Tisch rutscht er. */
const HIT = { ground: 1.9, high: 1.5, up: 0.25 };
const GRAB = { time: 0.55, bite: 0.5, gap: 0.27 };
const EAT = { time: 3, crunch: 0.42 };
/** Ein Fundstück verschwindet so lange nach dem Aufheben in der Sammlung (s). */
const KEEP = 1.6;
const MOST = { bodies: 26, shards: 48 };
/** Drehungen (rad) gegen den geraden Weg, in dieser Reihenfolge probiert */
const FOOTING = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.1, -2.1, 2.6, -2.6, 3.1];
const MAX_STEPS = 8;
/** Geneigter als das (Kosinus) gilt es als umgeworfen. */
const TOPPLED = Math.cos(0.9);
/** Bleibt es schräg an etwas gelehnt liegen, genügt weniger. */
const LEANING = Math.cos(0.35);
/** Steht hinter einem Topf der nächste, geht der Hieb um so viel (rad) daran vorbei. */
const ASIDE = [0, 0.45, -0.45, 0.9, -0.9];
const SHARDS = { ton: [1, 2, 2, 3, 3, 4, 4, 4], weiss: [1, 2, 3, 3, 4, 4], braun: [1, 2, 2, 3, 4, 4] } as const;
const SEARCH = 0.1;
const UP = new THREE.Vector3(0, 1, 0);

interface Target {
  item?: LooseItem;
  thing?: Thing;
}

interface Thing extends Actor {
  trait: Trait;
  body: Body | null;
  item: LooseItem | null;
  /** Stand noch aufrecht an seinem Platz */
  upright: boolean;
  shard: boolean;
  startY: number;
  high: boolean;
  /** Wächst in der ersten Sekunde, bei verschütteter Erde */
  grows?: number;
  told: number;
  /** Der Ball liegt im Tor. */
  scored?: boolean;
}

const v = new THREE.Vector3();
const w = new THREE.Vector3();
const paws = new THREE.Vector3();
const speed = new THREE.Vector3();
const q = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const mouth = new THREE.Matrix4();
const LEAVES = (part: PartName) => part === 'cut' || part === 'scancut';

export class MischiefSystem implements System, Prankster {
  readonly listeners = new Set<(event: MischiefEvent) => void>();
  readonly loose: LooseProps;
  gaze: THREE.Vector3 | null = null;
  /** Was die Taste gerade tut, null: nichts */
  offer: Offer | null = null;
  /** Hält anderes die Katze gerade ab, etwa eine Maus? */
  busy: () => boolean = () => false;
  private readonly app: App;
  private readonly player: CatPlayer;
  private readonly kit: Kit;
  private readonly stage: Stage;
  private readonly things = new Set<Thing>();
  private readonly shapes = new Map<string, Shape>();
  private readonly surroundings: Surroundings;
  private swipe: Swipe | null = null;
  private target: Target | null = null;
  private grab: { time: number; thing: Thing; taken: boolean; from: THREE.Vector3; turn: THREE.Quaternion; guide: { x: number; z: number; yaw: number; speed: number } } | null = null;
  private held: Thing | null = null;
  private heldFor = 0;
  private meal: { time: number; thing: Thing; bites: number; at: THREE.Vector3 } | null = null;
  private search = 0;
  private readonly look = new THREE.Vector3();
  private readonly offerAt = new THREE.Vector3();
  private lastWall = false;
  private shown: Actor[] = [];

  private constructor(app: App, player: CatPlayer, kit: Kit, stage: Stage, loose: LooseProps) {
    this.app = app;
    this.player = player;
    this.kit = kit;
    this.stage = stage;
    this.loose = loose;
    loose.onLeave = (item) => this.forget(item);
    const { colliders } = app;
    this.surroundings = {
      floor: (x, z, top) => {
        const y = app.ground.heightAt(x, z);
        if (top < y) return y;
        for (const s of colliders.surfacesBelow(x, z, top, y)) if (s.normal.y > 0.3) return Math.max(y, s.y);
        return y;
      },
      normal: (x, z, target) => groundNormal(app.ground, x, z, target),
      wall: (center, radius) => (this.lastWall ? colliders.closest(center, radius, 'all', true) : null),
    };
    app.scene.add(stage.object);
    player.prankster = this;
  }

  static async create(app: App, player: CatPlayer): Promise<MischiefSystem | null> {
    if (!app.world) return null;
    const [kit, materials] = await sharedProps();
    const stage = new Stage(kit, materials);
    stage.warmUp([...Object.keys(TRAITS), 'scherbe-ton-1', 'erdhaufen']);
    return new MischiefSystem(app, player, kit, stage, LooseProps.of(app.world));
  }

  get guide() {
    return this.swipe?.guide ?? (this.grab && !this.grab.taken ? this.grab.guide : null);
  }

  get paw() {
    return this.swipe?.paw ? { at: this.swipe.paw, side: this.swipe.side } : null;
  }

  get carrying(): boolean {
    return this.held !== null && this.meal === null;
  }

  /** Was die Katze gerade im Maul trägt */
  get prey(): string | null {
    return this.carrying ? this.held!.model : null;
  }

  get eating(): boolean {
    return this.meal !== null;
  }

  get dip(): number {
    if (this.grab) return Math.sin(Math.PI * Math.min(1, this.grab.time / GRAB.time));
    if (this.meal) {
      const { time } = this.meal;
      const ends = Math.min(1, time / 0.3, (EAT.time - time) / 0.35);
      return ends * (0.9 + 0.1 * Math.sin(time * 14));
    }
    return 0;
  }

  /** Taste. false: Es gibt nichts zu tun. */
  act(): boolean {
    if (this.swipe || this.grab || this.meal) return true;
    if (this.held) {
      if (this.held.trait.mouth !== 'food') return true;
      this.eat();
      return true;
    }
    this.find();
    const { target } = this;
    if (!target) return false;
    const trait = target.item?.trait ?? target.thing!.trait;
    if (trait.mouth) this.reach(target);
    else this.strike(target);
    this.offer = null;
    return true;
  }

  /** Der Spieler will weiterlaufen. */
  stop(): void {
    this.swipe = null;
    if (this.grab && !this.grab.taken) this.grab = null;
  }

  update(dt: number): void {
    if (dt <= 0 || this.player.away) return;
    const { motion } = this.player;
    this.swipe?.update(dt, motion.position);
    if (this.swipe?.done || (this.swipe && motion.mode !== 'ground')) this.swipe = null;
    this.pass(dt);
    this.simulate(dt);
    this.chew(dt);
    this.carry(dt);
    if ((this.search -= dt) <= 0) {
      this.search = SEARCH;
      this.find();
    }
    const at = this.swipe?.target ?? (this.grab ? this.grab.thing.position : null) ?? (this.offer && !this.held ? this.offer.at : null);
    this.gaze = at ? this.look.copy(at) : null;
    this.stage.show(this.shown.length ? [...this.things, ...this.shown] : this.things, this.app.camera.position);
  }

  /** Legt etwas neu in die Welt, etwa für eine Szene. */
  lay(model: string, foot: THREE.Vector3, yaw = 0): void {
    const thing = this.make(model, TRAITS[model]!, null);
    this.loosen(thing, foot, q.setFromAxisAngle(UP, yaw));
  }

  /** Stellt Dinge nur zum Ansehen auf den Boden. */
  display(list: readonly { model: string; x: number; z: number; yaw: number }[]): void {
    this.shown = list.map(({ model, x, z, yaw }) => {
      const one = actor(model);
      one.position.set(x, this.app.ground.heightAt(x, z), z);
      one.quaternion.setFromAxisAngle(UP, yaw);
      return one;
    });
  }

  dispose(): void {
    if (this.player.prankster === this) this.player.prankster = null;
    this.loose.onLeave = () => {};
    this.stage.dispose();
  }

  // Finden ---------------------------------------------------------------------------

  private find(): void {
    this.offer = this.target = null;
    const { motion } = this.player;
    if (this.swipe || this.grab || this.meal) return;
    const { x, y, z } = motion.position;
    const { size } = motion;
    const ahead = v.set(Math.sin(motion.yaw), 0, Math.cos(motion.yaw)).clone();
    if (this.held) {
      if (this.held.trait.mouth === 'food' && motion.mode === 'ground' && motion.speed < 2.5) this.offer = { verb: 'Fressen', at: this.offerAt.set(x + ahead.x * 0.25, y + 0.42 * size, z + ahead.z * 0.25) };
      return;
    }
    if (motion.mode !== 'ground' || motion.swimming || motion.speed > 3 || this.busy()) return;
    let best = Infinity;
    const consider = (at: { x: number; y: number; z: number }, trait: Trait, width: number, found: Target) => {
      const [dx, dz] = [at.x - x, at.z - z];
      const distance = Math.hypot(dx, dz);
      const edge = Math.max(0, distance - width);
      if (edge > (trait.mouth ? REACH.mouth : REACH.paw) * size) return;
      const facing = distance > 0.02 ? (dx * ahead.x + dz * ahead.z) / distance : 1;
      if (facing < REACH.ahead && edge > 0.12) return;
      const up = at.y - y;
      if (up < HEIGHT.low - (trait.mouth ? 0.05 : 0) || up > (trait.mouth ? HEIGHT.mouth : HEIGHT.paw) * size) return;
      const cost = edge + (1 - facing) * 0.35 - (trait.mouth ? 0.18 : 0);
      if (cost < best) [best, this.target] = [cost, found];
    };
    for (const item of this.loose.items.values()) {
      const { placed: p } = item;
      if (Math.abs(p.x - x) > 1.6 || Math.abs(p.z - z) > 1.6 || this.loose.isGone(p)) continue;
      consider({ x: p.x, y: item.y, z: p.z }, item.trait, this.shapeFor(p.model, p.scale).inner, { item });
    }
    for (const thing of this.things) {
      if (!thing.body?.asleep || thing.shard || !(thing.trait.mouth || thing.upright || thing.trait.round || this.isHigh(thing.position))) continue;
      const foot = thing.body.position;
      consider({ x: foot.x, y: foot.y - thing.body.shape.inner, z: foot.z }, thing.trait, thing.body.shape.inner, { thing });
    }
    const target = this.target as Target | null;
    if (!target) return;
    const trait = target.item?.trait ?? target.thing!.trait;
    const at = this.offerAt;
    let high = false;
    if (target.item) {
      const { placed: p, y: base } = target.item;
      at.set(p.x, base + this.kitHeight(p.model) * p.scale + 0.1, p.z);
      high = this.isHigh(v.set(p.x, base, p.z));
    } else {
      at.copy(target.thing!.body!.position);
      at.y += target.thing!.body!.shape.inner + 0.12;
      high = this.isHigh(target.thing!.position);
    }
    const verb = trait.mouth === 'food' ? 'Klauen' : trait.mouth === 'find' ? 'Mitnehmen' : trait.round ? 'Anstupsen' : high ? 'Herunterschubsen' : 'Umwerfen';
    this.offer = { verb, at };
  }

  private isHigh({ x, y, z }: THREE.Vector3): boolean {
    return y - this.app.ground.heightAt(x, z) > 0.28;
  }

  // Pfote und Maul -------------------------------------------------------------------

  private strike(target: Target): void {
    const { motion } = this.player;
    const { position: cat, size } = motion;
    const at = new THREE.Vector3();
    let edge: number;
    let tall: number;
    let foot: number;
    if (target.item) {
      const { placed: p, y } = target.item;
      const shape = this.shapeFor(p.model, p.scale);
      [edge, tall, foot] = [shape.inner, this.kitHeight(p.model) * p.scale, y];
      at.set(p.x, 0, p.z);
    } else {
      const { shape, position } = target.thing!.body!;
      [edge, tall, foot] = [shape.inner, shape.inner * 2, position.y - shape.inner];
      at.copy(position);
    }
    // So weit oben, wie die Pfote kommt: Dort kippt es am leichtesten.
    at.y = THREE.MathUtils.clamp(foot + Math.min(tall * 0.72, 0.3), cat.y + 0.05, cat.y + 0.16 * size);
    const high = target.item ? this.isHigh(v.set(at.x, foot, at.z)) : this.isHigh(target.thing!.position);
    const swipe = new Swipe(at, edge, this.footing(at, edge + 0.3 * size), high, size, Math.random() < 0.5 ? 1 : -1);
    swipe.onHit = (strength) => {
      const thing = target.thing ?? (target.thing = this.free(target.item!));
      const { body } = thing;
      if (!body) return;
      const { trait } = thing;
      const kick = (high ? HIT.high : HIT.ground) * strength * (trait.round ? 1.6 : 1) * (trait.mass < 1 && !high ? 0.75 : 1);
      const yaw = swipe.guide.yaw + (high || trait.round ? 0 : this.aside(thing, swipe.guide.yaw, tall));
      v.set(Math.sin(yaw), HIT.up, Math.cos(yaw)).multiplyScalar(kick * body.mass);
      // Ein Stups trifft unten und schiebt, der Hieb trifft oben und kippt.
      w.copy(body.position);
      if (strength > 0.5 && !trait.round) w.y = Math.max(w.y, at.y);
      body.hit(v, w);
      this.tell({ type: 'knock', stuff: trait.stuff, strength: 0.5 * strength, at: body.position.clone() });
    };
    this.swipe = swipe;
  }

  /** Wohin ein Topf fallen kann, ohne am Nachbarn oder an der Wand zu lehnen: Drehung gegen den Hieb */
  private aside(thing: Thing, yaw: number, tall: number): number {
    const { position, shape } = thing.body!;
    const others = [
      ...[...this.loose.items.values()].filter((item) => item !== thing.item && !item.trait.mouth && !this.loose.isGone(item.placed) && Math.abs(item.y - thing.position.y) < 0.3)
        .map(({ placed: p }) => ({ x: p.x, z: p.z, inner: this.shapeFor(p.model, p.scale).inner })),
      ...[...this.things].filter((other) => other !== thing && other.body && !other.shard && !other.trait.mouth)
        .map(({ body }) => ({ x: body!.position.x, z: body!.position.z, inner: body!.shape.inner })),
    ];
    const free = (turn: number) => {
      const [dx, dz] = [Math.sin(yaw + turn), Math.cos(yaw + turn)];
      const blocked = others.some(({ x, z, inner }) => {
        const along = (x - position.x) * dx + (z - position.z) * dz;
        const beside = Math.abs((x - position.x) * dz - (z - position.z) * dx);
        return along > 0 && along < tall + inner && beside < inner + shape.inner * 0.8;
      });
      const end = w.set(position.x + dx * tall * 0.8, thing.position.y + shape.inner + 0.03, position.z + dz * tall * 0.8);
      return !blocked && !this.app.colliders.closest(end, shape.inner * 0.8, 'all', true);
    };
    return ASIDE.find(free) ?? 0;
  }

  /** Woher sie herangeht: von dort, wo sie steht. Hinge sie dabei über der Tischkante, dann von der nächsten Seite mit Boden unter den Füßen. */
  private footing(at: THREE.Vector3, gap: number): { x: number; z: number } {
    const { x, y, z } = this.player.motion.position;
    const straight = Math.atan2(x - at.x, z - at.z);
    for (const turn of FOOTING) {
      const [dx, dz] = [Math.sin(straight + turn), Math.cos(straight + turn)];
      const firm = [gap - 0.1, gap + 0.13].every((d) => Math.abs(this.surroundings.floor(at.x + dx * d, at.z + dz * d, y + 0.12) - y) < 0.12);
      if (firm) return { x: at.x + dx * gap, z: at.z + dz * gap };
    }
    return { x, z };
  }

  private reach(target: Target): void {
    const { size } = this.player.motion;
    const thing = target.thing ?? this.free(target.item!, true);
    const at = thing.position;
    const gap = GRAB.gap * size;
    const from = this.footing(at, gap);
    const yaw = Math.atan2(at.x - from.x, at.z - from.z);
    this.grab = {
      time: 0, thing, taken: false, from: at.clone(), turn: thing.quaternion.clone(),
      guide: { x: at.x - Math.sin(yaw) * gap, z: at.z - Math.cos(yaw) * gap, yaw, speed: 0.9 },
    };
  }

  /** Beute im Maul: aufnehmen, tragen, einsammeln */
  private carry(dt: number): void {
    const { grab } = this;
    if (grab) {
      const { position } = this.player.motion;
      const near = Math.hypot(grab.guide.x - position.x, grab.guide.z - position.z) < 0.05;
      if (grab.time > 0 || near || (grab.guide.speed -= dt * 0.5) < 0.4) grab.time += dt;
      const share = THREE.MathUtils.smoothstep(grab.time / GRAB.time, GRAB.bite, 0.8);
      if (share > 0 && !grab.taken) {
        grab.taken = true;
        grab.thing.body = null;
        this.held = grab.thing;
        this.heldFor = 0;
        const { model, trait, item, position: at } = grab.thing;
        this.tell({ type: trait.mouth === 'find' ? 'find' : 'grab', model, id: item?.id, stuff: trait.stuff, at: at.clone() });
      }
      if (grab.taken) {
        this.hold(grab.thing);
        grab.thing.position.lerpVectors(grab.from, v.copy(grab.thing.position), share);
        grab.thing.quaternion.slerpQuaternions(grab.turn, q2.copy(grab.thing.quaternion), share);
      }
      if (grab.time >= GRAB.time) this.grab = null;
      return;
    }
    const { held } = this;
    if (!held || this.meal) return;
    this.heldFor += dt;
    this.hold(held);
    if (held.trait.mouth === 'find' && this.heldFor > KEEP) {
      if (held.item?.id) this.loose.take(held.item, true);
      this.things.delete(held);
      this.held = null;
    }
  }

  /** Quer zwischen die Zähne */
  private hold(thing: Thing): void {
    if (!this.player.mouth(mouth)) return;
    mouth.decompose(v, q, w);
    const shape = this.shapeFor(thing.model);
    const [wide, , long] = this.kitSize(thing.model);
    thing.quaternion.copy(q);
    if (long > wide) thing.quaternion.multiply(q2.setFromAxisAngle(UP, Math.PI / 2));
    thing.position.copy(w.copy(shape.center).multiplyScalar(-1).applyQuaternion(thing.quaternion)).add(v).add(w.set(0, 0.013, -0.002).applyQuaternion(q));
  }

  private eat(): void {
    const thing = this.held!;
    const { position, yaw, size } = this.player.motion;
    const at = new THREE.Vector3(position.x + Math.sin(yaw) * GRAB.gap * size, 0, position.z + Math.cos(yaw) * GRAB.gap * size);
    at.y = this.surroundings.floor(at.x, at.z, position.y + 0.12);
    this.meal = { time: 0, thing, bites: 0, at };
    this.held = null;
  }

  private chew(dt: number): void {
    const { meal } = this;
    if (!meal) return;
    const { motion } = this.player;
    const { thing } = meal;
    // Wer losläuft, lässt den Rest liegen.
    if (motion.speed > 0.5 && meal.time > 0.3) {
      this.meal = null;
      this.loosen(thing, meal.at, thing.quaternion.clone(), thing.scale);
      return;
    }
    meal.time += dt;
    const down = THREE.MathUtils.smoothstep(meal.time, 0, 0.3);
    this.hold(thing);
    thing.position.lerp(meal.at, down);
    q.setFromAxisAngle(UP, motion.yaw + 0.5);
    thing.quaternion.slerp(q, down);
    const bites = Math.floor((meal.time - 0.35) / EAT.crunch);
    if (bites > meal.bites && meal.time < EAT.time - 0.25) {
      meal.bites = bites;
      thing.scale = Math.max(0.25, 1 - bites * 0.14);
      this.tell({ type: 'crunch', model: thing.model, stuff: 'essen', at: meal.at.clone() });
    }
    if (meal.time < EAT.time - 0.25) return;
    thing.hidden = true;
    if (meal.time < EAT.time) return;
    this.things.delete(thing);
    this.meal = null;
    this.tell({ type: 'eat', model: thing.model, id: thing.item?.id, stuff: 'essen', at: meal.at.clone() });
  }

  // Körper ---------------------------------------------------------------------------

  /** Im Vorbeirennen, beim Landen und beim Spaziergang über den gedeckten Tisch */
  private pass(dt: number): void {
    const { motion } = this.player;
    const { position, size, yaw } = motion;
    const fast = motion.mode === 'climb' || this.player.cameraman ? 0 : motion.speed;
    speed.set(Math.sin(yaw) * fast, 0, Math.cos(yaw) * fast);
    const { x, y, z } = position;
    const radius = 0.085 * size;
    if (fast > 0.25 || motion.verticalSpeed < -1) {
      for (const item of this.loose.items.values()) {
        const { placed: p, trait } = item;
        if (Math.abs(p.x - x) > 1 || Math.abs(p.z - z) > 1 || trait.mouth || this.loose.isGone(p)) continue;
        const { inner } = this.shapeFor(p.model, p.scale);
        const tall = this.kitHeight(p.model) * p.scale;
        if (item.y > y + 0.32 * size || item.y + tall < y - 0.04) continue;
        const front = v.set(x + Math.sin(yaw) * 0.15 * size, 0, z + Math.cos(yaw) * 0.15 * size);
        const gap = Math.min(Math.hypot(p.x - front.x, p.z - front.z), Math.hypot(p.x - x, p.z - z)) - inner - radius;
        const onTop = motion.mode !== 'ground' && motion.verticalSpeed < -1 && y > item.y + tall * 0.5 && Math.hypot(p.x - x, p.z - z) < inner;
        const toward = (p.x - x) * speed.x + (p.z - z) * speed.z > 0;
        const need = tall < 0.1 ? 0.25 : RAM.base + RAM.perKilo * trait.mass;
        if (!onTop && (fast < need || !toward || gap > 0.025 + fast * Math.max(dt, 0.02))) continue;
        const { body } = this.free(item);
        w.copy(speed).multiplyScalar(0.55 * trait.mass);
        if (onTop) w.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(1.4 * trait.mass);
        body!.hit(w, v.set(p.x, item.y + Math.min(tall * 0.8, 0.26 * size), p.z));
      }
    }
    if (fast < 0.08) return;
    for (const { body } of this.things) {
      if (!body || Math.abs(body.position.x - x) > 1 || Math.abs(body.position.z - z) > 1) continue;
      for (const along of [0.13, -0.1]) {
        paws.set(x + Math.sin(yaw) * along * size, y + 0.13 * size, z + Math.cos(yaw) * along * size);
        shove(body, paws, radius * 0.9, speed);
      }
    }
  }

  private simulate(dt: number): void {
    const awake: Thing[] = [];
    for (const thing of this.things) {
      if (thing.grows !== undefined && thing.grows < 1) {
        thing.grows = Math.min(1, thing.grows + dt * 3.5);
        thing.scale = 0.35 + 0.65 * Math.sin((thing.grows * Math.PI) / 2);
      }
      if (thing.body && !thing.body.asleep) awake.push(thing);
    }
    // Was noch fällt, gehört nicht in die Karte der Fußschatten, was liegt, schon.
    const falling = awake.length > 0;
    if (this.stage.object.userData['falling'] !== falling) {
      this.stage.object.userData['falling'] = falling;
      this.app.shifted();
    }
    if (!falling) return;
    const steps = Math.min(MAX_STEPS, Math.max(1, Math.round(dt / STEP)));
    for (const { body } of awake) body!.sense(this.surroundings);
    for (let i = 0; i < steps; i++) {
      // Nach Wänden sieht es einmal je Bild, das reicht bei diesem Tempo.
      this.lastWall = i === 0;
      for (const { body } of awake) body!.step(this.surroundings);
    }
    for (const a of awake) {
      if (a.shard) continue;
      for (const b of this.things) if (b !== a && b.body && !b.shard && a.body!.position.distanceTo(b.body.position) < 0.7) bump(a.body!, b.body);
    }
    for (const thing of awake) this.follow(thing, dt);
    // Weckt ein rollender Topf seinen Nachbarn?
    for (const thing of awake) {
      if (thing.shard || !thing.body || thing.body.velocity.length() < 0.7) continue;
      this.touch(thing);
    }
  }

  /** Was noch unberührt dasteht, kippt mit, wenn etwas dagegenfällt. */
  private touch(thing: Thing): void {
    const { position, shape, velocity, mass } = thing.body!;
    for (const item of this.loose.items.values()) {
      const { placed: p, trait } = item;
      if (item === thing.item || Math.abs(p.x - position.x) > 0.6 || Math.abs(p.z - position.z) > 0.6 || trait.mouth === 'find' || this.loose.isGone(p)) continue;
      const other = this.shapeFor(p.model, p.scale);
      if (Math.abs(item.y + other.center.y - position.y) > other.outer + shape.inner) continue;
      if (Math.hypot(p.x - position.x, p.z - position.z) > (other.inner + shape.inner) * 1.05) continue;
      if (velocity.length() * mass < 0.6 * trait.mass) continue;
      bump(thing.body!, this.free(item).body!);
    }
  }

  private follow(thing: Thing, dt: number): void {
    const { body, trait } = thing;
    if (!body) return;
    body.foot(thing.position);
    thing.quaternion.copy(body.quaternion);
    thing.told -= dt;
    const { impact } = body;
    body.impact = 0;
    const soft = this.soft(body.position);
    if (trait.breaks && !thing.shard && impact * soft > trait.breaks.from) return this.shatter(thing);
    if (impact > 0.35 && thing.told <= 0 && !(thing.shard && impact < 0.8)) {
      thing.told = 0.09;
      this.tell({ type: 'knock', stuff: trait.stuff, strength: impact * soft * (thing.shard ? 0.4 : 1), at: body.position.clone() });
    }
    if (trait.round) {
      const { x, y, z } = body.position;
      const inside = inGoal(x, y - this.app.ground.heightAt(x, z), z);
      if (inside && !thing.scored) this.tell({ type: 'goal', model: thing.model, stuff: trait.stuff, at: body.position.clone() });
      thing.scored = inside;
      return;
    }
    if (!thing.upright || thing.shard) return;
    const fell = thing.startY - thing.position.y > 0.2;
    if (!fell && v.copy(UP).applyQuaternion(body.quaternion).y > (body.asleep ? LEANING : TOPPLED)) return;
    thing.upright = false;
    if (!trait.mouth) this.tell({ type: 'topple', model: thing.model, id: thing.item?.id, stuff: trait.stuff, at: body.position.clone(), high: thing.high });
  }

  /** Wiese und Erde dämpfen. */
  private soft({ x, y, z }: THREE.Vector3): number {
    const { ground } = this.app;
    if (y - ground.heightAt(x, z) > 0.4) return 1;
    const kind = ground.footingAt?.(x, z);
    return kind === 'grass' || kind === 'soil' ? 0.62 : 1;
  }

  private shatter(thing: Thing): void {
    const { body, trait, model, tint } = thing;
    const { shards } = trait.breaks!;
    const at = body!.position.clone();
    const [wide, tall] = this.kitSize(model);
    const small = shards === 'ton' ? thing.scale * Math.min(1, wide / 0.4) : model === 'sukkulente' ? 1 : 0.62;
    const list = SHARDS[shards];
    for (const [i, n] of list.entries()) {
      const a = (i / list.length) * Math.PI * 2 + Math.random() * 0.6;
      const piece = this.make(`scherbe-${shards}-${n}`, { ...trait, mass: 0.05 + trait.mass * 0.05 }, null);
      piece.shard = true;
      if (model === 'tasse') piece.tint.copy(tint);
      const out = (0.25 + 0.5 * Math.random()) * Math.min(0.16, wide * 0.4);
      v.set(at.x + Math.cos(a) * out, at.y + (Math.random() - 0.3) * tall * 0.3, at.z + Math.sin(a) * out);
      q.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.loosen(piece, v, q, small);
      piece.body!.friction = 0.7;
      piece.body!.velocity.copy(body!.velocity).multiplyScalar(0.45).add(w.set(Math.cos(a), 0.7 + Math.random(), Math.sin(a)).multiplyScalar(0.55 + Math.random() * 0.7));
      piece.body!.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(16);
    }
    if (trait.stuff === 'ton' || model === 'sukkulente') this.spill(thing, at);
    this.things.delete(thing);
    if (thing.upright) this.tell({ type: 'topple', model, id: thing.item?.id, stuff: trait.stuff, at, high: thing.high });
    this.tell({ type: 'break', model, id: thing.item?.id, stuff: trait.stuff, at, high: thing.high });
  }

  /** Erde und Pflanze bleiben liegen. */
  private spill(thing: Thing, at: THREE.Vector3): void {
    const { model, trait } = thing;
    if (model === 'tontopf' || model === 'tontopf-liegend') return;
    const y = this.surroundings.floor(at.x, at.z, at.y + 0.05);
    const heap = this.make('erdhaufen', trait, null);
    heap.shard = true;
    heap.grows = 0;
    heap.scale = 0.35;
    heap.position.set(at.x, y, at.z);
    groundNormal(this.app.ground, at.x, at.z, v);
    heap.quaternion.setFromUnitVectors(UP, v).multiply(q.setFromAxisAngle(UP, Math.random() * 6));
    this.add(heap);
    const parts = this.kit.get(model)![0]!;
    if (!parts.some(({ part }) => LEAVES(part))) return;
    const plant = this.make(model, { ...trait, mass: 0.6, stuff: 'essen', breaks: undefined }, null);
    plant.shard = true;
    plant.only = LEAVES;
    plant.scale = thing.scale;
    const shape = this.shapeOfParts(`${model} Pflanze`, parts.filter(({ part }) => LEAVES(part)), thing.scale);
    plant.body = new Body(shape, 0.6);
    plant.body.friction = 0.9;
    plant.body.drag = 4;
    plant.body.place(thing.position, thing.quaternion);
    plant.body.velocity.copy(thing.body!.velocity).multiplyScalar(0.4);
    plant.body.foot(plant.position);
    plant.quaternion.copy(thing.quaternion);
    this.add(plant);
  }

  /** Nimmt einen Gegenstand aus der Ausstattung und macht einen eigenen Körper daraus. */
  private free(item: LooseItem, forMouth = false): Thing {
    // Beim Herangehen kann die Schulter es schon gestreift haben.
    for (const thing of this.things) {
      if (thing.item !== item || !thing.body) continue;
      if (forMouth) thing.body.asleep = true;
      return thing;
    }
    const { placed: p, trait } = item;
    this.loose.take(item);
    this.app.shifted();
    const thing = this.make(p.model, trait, p.color);
    thing.item = item;
    thing.high = this.isHigh(v.set(p.x, item.y, p.z));
    this.loosen(thing, v.set(p.x, item.y, p.z), q.setFromAxisAngle(UP, p.yaw), p.scale);
    if (forMouth) thing.body!.asleep = true;
    return thing;
  }

  private make(model: string, trait: Trait, color: string | null): Thing {
    return { ...actor(model, color), trait, body: null, item: null, upright: true, shard: false, startY: 0, high: false, told: 0 };
  }

  private loosen(thing: Thing, foot: THREE.Vector3, turn: THREE.Quaternion, scale = 1): void {
    thing.scale = scale;
    thing.hidden = false;
    const body = new Body(this.shapeFor(thing.model, scale), thing.trait.mass * scale ** 3);
    body.place(foot, turn);
    if (thing.trait.round) {
      body.bounce = 0.55;
      body.drag = 0.35;
    }
    thing.body = body;
    thing.position.copy(foot);
    thing.quaternion.copy(turn);
    thing.startY = foot.y;
    this.add(thing);
  }

  /** Wird es zu viel, verschwindet das Fernste. */
  private add(thing: Thing): void {
    this.things.add(thing);
    const alike = [...this.things].filter((t) => t.shard === thing.shard && t !== thing);
    if (alike.length < (thing.shard ? MOST.shards : MOST.bodies)) return;
    const eye = this.app.camera.position;
    const far = alike.filter((t) => t !== this.held && t !== this.grab?.thing && t !== this.meal?.thing).sort((a, b) => b.position.distanceToSquared(eye) - a.position.distanceToSquared(eye))[0];
    if (far) this.things.delete(far);
  }

  /** Die Zelle ist entladen: Dort steht beim nächsten Besuch wieder alles, wie es war. */
  private forget(item: LooseItem): void {
    for (const thing of this.things) {
      const own = thing.item === item || (thing.item === null && Math.hypot(thing.position.x - item.placed.x, thing.position.z - item.placed.z) < 1);
      if (own && thing !== this.held && thing !== this.grab?.thing && thing !== this.meal?.thing) this.things.delete(thing);
    }
  }

  private tell(event: MischiefEvent): void {
    for (const listen of this.listeners) listen(event);
  }

  // Formen ---------------------------------------------------------------------------

  private kitSize(model: string): readonly [number, number, number] {
    return catalog[model]!.size;
  }

  private kitHeight(model: string): number {
    return catalog[model]!.size[1];
  }

  private shapeFor(model: string, scale = 1): Shape {
    return this.shapeOfParts(model, this.kit.get(model)![1]!, scale);
  }

  private shapeOfParts(name: string, parts: readonly KitPart[], scale: number): Shape {
    const key = `${name} ${scale}`;
    let shape = this.shapes.get(key);
    if (shape) return shape;
    const all = (wanted: boolean) => parts.filter(({ part }) => LEAVES(part) === wanted).flatMap(({ geometry }) => Array.from(geometry.getAttribute('position').array, (n) => n * scale));
    const [hard, soft] = [all(false), all(true)];
    // Eine Pflanze ohne Topf besteht nur aus Laub.
    this.shapes.set(key, (shape = hard.length ? shapeOf(hard, soft, 0.42) : shapeOf(soft)));
    return shape;
  }
}
