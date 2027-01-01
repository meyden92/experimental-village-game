import type { BirdSystem } from '../birds/index.ts';
import type { CatPlayer } from '../cat/player.ts';
import type { VitalsEvent } from '../cat/vitals.ts';
import type { App, System } from '../core/app.ts';
import type { HuntSystem } from '../hunt/index.ts';
import type { MischiefSystem } from '../mischief/index.ts';
import type { RestSystem } from '../rest/index.ts';
import type { DayCycle } from '../sky/cycle.ts';
import type { StorySystem } from '../story/index.ts';
import type { TerritorySystem } from '../territory/index.ts';
import type { TrafficSystem } from '../traffic/index.ts';
import { spotsOf } from '../world/spots.ts';
import { Director } from './director.ts';
import { heardStore } from './heard.ts';
import lines from './lines.json' with { type: 'json' };
import type { Topic } from './topics.ts';
import { hourTopic, spotAt, Watch, weatherTopic } from './watch.ts';

/** So oft schaut er sich um (s). */
const LOOK = 0.7;
/** Ab so vielen Bäumen in diesem Umkreis (m) ist es ein Wald. */
const FOREST = { trees: 14, within: 20 };
/** So nah (m) und so schnell (m/s) fällt ihm ein Auto auf. */
const CAR = { near: 8, speed: 4 };
/** So weit vor den Pfoten (m) liegt das Wasser, an dem sie steht. */
const SHORE = 2.5;

const HUNT: Partial<Record<string, Topic>> = { caught: 'gefangen', missed: 'verfehlt', eaten: 'mausgefressen', brought: 'mitgebracht' };
const MISCHIEF: Partial<Record<string, Topic>> = { topple: 'umwerfen', break: 'zerbrechen', grab: 'klauen', eat: 'fressen', goal: 'tor' };
const COSY = { sun: 'sonnenplatz', high: 'aussicht', roof: 'unterdach' } as const;
const BODY: Record<VitalsEvent, Topic> = { tired: 'muede', hungry: 'hungrig', starving: 'verhungert' };

interface Life {
  mischief: MischiefSystem;
  hunt: HuntSystem | null;
  birds: BirdSystem | null;
  territory: TerritorySystem | null;
  rest: RestSystem | null;
  traffic: TrafficSystem | null;
  cycle: DayCycle;
}

/** Der Erzähler: kommentiert, wo die Katze ist und was sie tut. Anleitung: docs/erzaehler.md */
export class Narrator implements System {
  /** false: Er schweigt, nur die Geschichte denkt weiter. */
  on = true;
  readonly director: Director;
  private readonly app: App;
  private readonly player: CatPlayer;
  private readonly story: StorySystem;
  private readonly life: Life;
  private readonly spots: ReturnType<typeof spotsOf>;
  private readonly watch = new Watch();
  private clock = 0;
  private flown = false;
  private wet = false;
  private meows: number;
  private honks: number;

  constructor(app: App, player: CatPlayer, story: StorySystem, life: Life, heard = heardStore.load()) {
    this.app = app;
    this.player = player;
    this.story = story;
    this.life = life;
    this.spots = spotsOf(app);
    this.meows = player.meows;
    this.director = new Director(lines, heard);
    const { mischief, hunt, birds, territory, rest, traffic } = life;
    const tell = (topic: Topic | undefined) => topic && this.director.notice(topic);
    mischief.listeners.add(({ type }) => tell(MISCHIEF[type]));
    hunt?.listeners.add((event) => tell(HUNT[event]));
    birds?.listeners.add((event) => event === 'flush' && tell('voegel'));
    territory?.listeners.add((event) => tell(event === 'mark' ? 'markieren' : event === 'pull' ? 'kratzen' : undefined));
    rest?.listeners.add(({ cosy }) => tell(COSY[cosy]));
    this.honks = traffic?.honks ?? 0;
    if (story.tale.progress.seen.includes('anfang')) tell('rueckkehr');
  }

  /** Ausdauer und Hunger. false: Er schweigt dazu. */
  feel(event: VitalsEvent): boolean {
    if (this.on) this.director.notice(BODY[event]);
    return this.on;
  }

  update(dt: number): void {
    const { player, story, director } = this;
    if (player.away) this.flown = true;
    if (!this.on || dt <= 0 || player.away || story.paused()) return;
    if (this.flown) director.notice('rundflug');
    this.flown = false;
    const { motion } = player;
    const { x, y, z } = motion.position;
    const { speed, size, mode, swimming } = motion;
    const ground = this.app.ground.heightAt(x, z);
    for (const topic of this.watch.update(dt, { x, y, z, ground, speed, size, mode, swimming, lying: this.life.rest?.pose != null })) director.notice(topic);
    if (player.meows !== this.meows) director.notice('miauen');
    this.meows = player.meows;
    const honks = this.life.traffic?.honks ?? 0;
    if (honks !== this.honks) director.notice('hupe');
    this.honks = honks;
    this.clock += dt;
    if (this.clock > LOOK) {
      this.clock = 0;
      for (const topic of this.look(x, z, y - ground)) if (topic) director.notice(topic);
    }
    const text = director.next(dt, story.idle);
    if (!text) return;
    story.think(text);
    heardStore.save(director.heard);
  }

  /** Was es hier und jetzt zu sehen gibt */
  private *look(x: number, z: number, height: number): Generator<Topic | null> {
    const { app, life: { cycle, traffic } } = this;
    yield spotAt(x, z);
    if (height < 0.3) {
      if (app.ground.footingAt?.(x, z) === 'asphalt') yield 'strasse';
      if (this.spots.kind(x, z) === 'field') yield 'feld';
      if (this.spots.crowns(x, z, FOREST.within).length >= FOREST.trees) yield 'wald';
      const { yaw, swimming } = this.player.motion;
      if (!swimming && app.ground.swimsAt?.(x + Math.sin(yaw) * SHORE, z + Math.cos(yaw) * SHORE)) yield 'wasserrand';
    }
    const close = traffic?.near[0];
    if (close && close.car.speed > CAR.speed && Math.hypot(close.body.center.x - x, close.body.center.z - z) < CAR.near) yield 'auto';
    if (!cycle.running) return;
    const { now } = cycle.weather;
    yield weatherTopic(now);
    if (this.wet && now.rain < 0.05 && now.cover < 0.6 && cycle.dark < 0.3) yield 'aufklaren';
    this.wet = now.rain > 0.35 || (this.wet && now.rain >= 0.05) || (this.wet && now.cover >= 0.6);
    yield hourTopic(cycle.hour, cycle.dark);
  }
}
