import type { CatPlayer } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import { beside, HOME } from '../home/index.ts';
import type { HuntSystem } from '../hunt/index.ts';
import type { MischiefEvent, MischiefSystem } from '../mischief/index.ts';
import { EXTRAS } from '../props/loose.ts';
import type { RestSystem } from '../rest/index.ts';
import type { TerritorySystem } from '../territory/index.ts';
import { CHAPTERS, JOBS, REMARKS } from './chapters.ts';
import { FINDS, isLoot } from './finds.ts';
import { Scene } from './scene.ts';
import { SCENES } from './scenes.ts';
import { emptyProgress, progressStore, Tale, type Goal, type Step, type StoryEvent } from './tale.ts';

/** Ein Gedanke bleibt so lange stehen: Grundzeit und je Zeichen (s), Pause danach */
const READ = { base: 1.7, letter: 0.052, gap: 0.35 };
/** So viele Gedanken warten höchstens, sonst redet die Katze der Handlung hinterher. */
const WAITING = 3;
/** Zwischen Ereignis und Szene (s) */
const BREATH = 1.3;
/** Bemerkungen ohne Aufgabe kommen frühestens so dicht hintereinander (s). */
const QUIET = 14;
/** Nach dem letzten Wort bleibt ein Gedanke noch so lange stehen (s), ein Bild der Szene etwas länger. */
const LINGER = { thought: 0.3, shot: 0.6 };
/** Die Beute liegt in Reihen neben dem Napf: Mitte der ersten Reihe, Abstand (m), Stücke je Reihe */
const [LEFT, TOP] = beside(HOME.bowl, HOME.view + Math.PI / 2, 0.55);
const SHELF = { x: LEFT, z: TOP, yaw: HOME.view, gap: 0.13, row: 5 };

export type StoryNews = 'count' | 'task' | 'chapter' | 'job' | 'find';

/** Spricht Gedanken laut aus. Siehe src/narrator/. */
export interface Speaker {
  /** Länge der Aufnahme (s), 0: Der Text bleibt stumm. */
  seconds(text: string): number;
  /** Spricht und nennt die Länge */
  say(text: string): number;
  stop(): void;
}

/** Aufgaben, Gedanken und Szenen. Hört zu, was die Katze tut, und führt den roten Faden. */
export class StorySystem implements System {
  readonly tale: Tale;
  /** Gedanke im Bild */
  thought: string | null = null;
  scene: Scene | null = null;
  /** Ton und Oberfläche hören hier zu. */
  readonly listeners = new Set<(news: StoryNews, text: string) => void>();
  /** Menü offen, auf Reisen oder im Rundflug: Dann ruht die Geschichte. */
  paused: () => boolean = () => true;
  speaker: Speaker | null = null;
  private readonly app: App;
  private readonly player: CatPlayer;
  private readonly mischief: MischiefSystem;
  private readonly thoughts: string[] = [];
  private reading = 0;
  /** Satz der Szene, der gerade gesprochen wird */
  private spoken: string | null = null;
  private quiet = 0;
  private breath = 0;
  private readonly waiting: string[] = [];
  private readonly started = new Set<string>();
  private readonly remarked = new Map<string, number>();

  constructor(app: App, player: CatPlayer, mischief: MischiefSystem, { hunt, territory, rest }: { hunt: HuntSystem | null; territory: TerritorySystem | null; rest: RestSystem | null }, progress = progressStore.load()) {
    this.app = app;
    this.player = player;
    this.mischief = mischief;
    this.tale = new Tale(CHAPTERS, JOBS, progress);
    for (const id of progress.found) mischief.loose.keep(id, true);
    this.showLoot();
    mischief.listeners.add((event) => this.hear(event));
    hunt?.listeners.add((event) => event === 'brought' && this.tell({ type: 'mouse' }));
    territory?.listeners.add((event) => event === 'mark' && this.tell({ type: 'mark' }));
    rest?.listeners.add(({ cosy }) => this.tell({ type: 'rest', cosy }));
  }

  /** Wohin der Pfeil zeigt: zum nächsten offenen Ziel des Kapitels */
  get goal(): Goal | null {
    const { x, z } = this.player.motion.position;
    let best: Goal | null = null;
    for (const { goal } of this.tale.tasks) {
      if (goal && (!best || Math.hypot(goal.x - x, goal.z - z) < Math.hypot(best.x - x, best.z - z))) best = goal;
    }
    return best;
  }

  /** Offene Ziele für die Karte */
  get goals(): Goal[] {
    return this.tale.tasks.flatMap(({ goal }) => goal ?? []);
  }

  /** Gerade sagt und zeigt die Geschichte nichts. */
  get idle(): boolean {
    return !this.scene && !this.thought && !this.thoughts.length && !this.waiting.length && !this.player.cameraman && !this.mischief.guide;
  }

  get loot(): { found: number; of: number } {
    return { found: this.tale.progress.found.filter(isLoot).length, of: FINDS.length };
  }

  has(id: string): boolean {
    return this.tale.progress.found.includes(id);
  }

  update(dt: number): void {
    if (this.scene) {
      this.speak(this.scene.text);
      if (!this.scene.done) return;
      if (this.player.cameraman === this.scene) this.player.cameraman = null;
      this.scene = null;
      // Ab jetzt trägt sie es selbst.
      if (this.has('gloeckchen')) this.mischief.loose.keep('gloeckchen', true);
    }
    if (dt <= 0 || this.player.away || this.paused()) return;
    this.quiet += dt;
    this.read(dt);
    this.begin();
    if (this.breath > 0) this.breath -= dt;
    else if (this.waiting.length && !this.player.cameraman && !this.mischief.guide) this.play(this.waiting.shift()!);
    this.arrive();
  }

  /** Von vorn, mit leerer Sammlung */
  restart(): void {
    for (const id of this.tale.progress.found) this.mischief.loose.keep(id, false);
    this.tale.progress = emptyProgress();
    this.started.clear();
    this.thoughts.length = this.waiting.length = 0;
    this.thought = null;
    this.speaker?.stop();
    this.showLoot();
    progressStore.save(this.tale.progress);
  }

  think(text: string | undefined): void {
    if (!text) return;
    if (this.thoughts.length >= WAITING) this.thoughts.shift();
    this.thoughts.push(text);
  }

  dispose(): void {
    if (this.player.cameraman === this.scene) this.player.cameraman = null;
  }

  private hear(event: MischiefEvent): void {
    if (event.type === 'knock') return;
    const { type, model, id, high } = event;
    if (type === 'crunch') return;
    if (type === 'goal') return this.tell({ type });
    if (type === 'find') this.collect(id);
    if (type === 'topple' && !this.wanted({ type, model, id, high })) this.remark(model);
    this.tell(type === 'find' ? { type, model, id } : { type, model, id, high });
  }

  /** Gehört das Ereignis zur laufenden Aufgabe? Dann spricht die Aufgabe. */
  private wanted(event: StoryEvent): boolean {
    return this.tale.tasks.some((task) => task.counts(event));
  }

  private remark(model: string): void {
    const list = REMARKS[model];
    const said = this.remarked.get(model) ?? 0;
    if (!list || said >= list.length || this.quiet < QUIET || this.thought) return;
    this.remarked.set(model, said + 1);
    this.quiet = 0;
    this.think(list[said]);
  }

  private collect(id: string | undefined): void {
    const find = FINDS.find((f) => f.id === id);
    if (!find || this.has(find.id)) return;
    this.think(find.thought);
    const { found, of } = this.loot;
    this.news('find', `${find.name} gefunden, ${found + 1} von ${of}`);
  }

  private tell(event: StoryEvent): void {
    const steps = this.tale.tell(event);
    if (event.type === 'find') this.showLoot();
    if (steps.length === 0 && event.type !== 'find') return;
    for (const step of steps) this.show(step);
    progressStore.save(this.tale.progress);
  }

  private show(step: Step): void {
    if (step.type === 'count') {
      const { task, now, of } = step;
      if ('each' in task) this.think(task.each?.[now - 1]);
      this.news('count', `${task.text}: ${now} von ${of}`);
    } else if (step.type === 'task') {
      this.think(step.task.end);
      if (step.task.after) this.queue(step.task.after);
      this.news('task', step.task.text);
    } else if (step.type === 'job') {
      this.think(step.job.end);
      this.news('job', step.job.text);
    } else this.news('chapter', step.chapter.title);
  }

  private news(news: StoryNews, text: string): void {
    for (const listen of this.listeners) listen(news, text);
  }

  private queue(scene: string): void {
    if (this.tale.progress.seen.includes(scene) || this.waiting.includes(scene)) return;
    this.waiting.push(scene);
    this.breath = BREATH;
  }

  /** Eine neue Aufgabe beginnt: erst ihre Szene, dann ihr Gedanke. */
  private begin(): void {
    for (const task of this.tale.tasks) {
      if (this.started.has(task.id)) continue;
      if (task.before && !this.tale.progress.seen.includes(task.before)) {
        this.queue(task.before);
        if (task.before === 'anfang') this.breath = 0;
        return;
      }
      if (this.waiting.length) return;
      this.started.add(task.id);
      this.think(task.start);
    }
  }

  private arrive(): void {
    const { motion } = this.player;
    const { x, y, z } = motion.position;
    for (const { id, goal, within } of this.tale.tasks) {
      if (!goal || !within || !this.started.has(id)) continue;
      if (Math.hypot(goal.x - x, goal.z - z) > within.reach || y - this.app.ground.heightAt(goal.x, goal.z) < (within.above ?? -Infinity)) continue;
      this.tell({ type: 'arrive', task: id });
      if (id === 'maibaum') this.tell({ type: 'find', model: 'gloeckchen', id: 'gloeckchen' });
    }
  }

  private play(id: string): void {
    const script = SCENES.find((scene) => scene.id === id);
    if (!script) return;
    const { app, player } = this;
    const { seen } = this.tale.progress;
    if (!seen.includes(id)) seen.push(id);
    progressStore.save(this.tale.progress);
    this.thought = null;
    this.thoughts.length = 0;
    this.speaker?.stop();
    // Jedes Bild steht mindestens so lange, wie sein Satz dauert.
    const shots = script.shots.map((shot) => {
      const length = shot.text ? (this.speaker?.seconds(shot.text) ?? 0) : 0;
      return length ? { ...shot, seconds: Math.max(shot.seconds, (shot.at ?? 0) + length + LINGER.shot) } : shot;
    });
    this.scene = player.cameraman = new Scene({ ...script, shots }, {
      camera: app.camera,
      groundAt: (x, z) => app.ground.heightAt(x, z),
      cat: () => ({ ...player.motion.position, yaw: player.motion.yaw, size: player.motion.size }),
      homeView: () => player.homeView(),
    });
  }

  private read(dt: number): void {
    this.reading -= dt;
    if (this.reading > 0) {
      if (this.reading < READ.gap) this.thought = null;
      return;
    }
    this.thought = this.thoughts.shift() ?? null;
    if (!this.thought) return;
    const spoken = this.speaker?.say(this.thought) ?? 0;
    this.reading = Math.max(READ.base + READ.letter * this.thought.length, spoken && spoken + LINGER.thought) + READ.gap;
  }

  /** Der Satz im Bild der Szene. Ist er weg, etwa beim Überspringen, verstummt die Stimme. */
  private speak(text: string | null): void {
    if (text === this.spoken) return;
    this.spoken = text;
    if (text) this.speaker?.say(text);
    else this.speaker?.stop();
  }

  /** Was gefunden ist, liegt neben dem Napf. */
  private showLoot(): void {
    const { x: left, z: top, yaw } = SHELF;
    const own = FINDS.filter(({ id }) => this.has(id));
    this.mischief.display(own.map(({ id }, i) => {
      const [u, v] = [((i % SHELF.row) - (SHELF.row - 1) / 2) * SHELF.gap, Math.floor(i / SHELF.row) * SHELF.gap];
      const x = left + u * Math.cos(yaw) + v * Math.sin(yaw);
      const z = top - u * Math.sin(yaw) + v * Math.cos(yaw);
      const model = EXTRAS.find((e) => e.id === id)?.model ?? 'gloeckchen';
      return { model, x, z, yaw: yaw + 0.4 * Math.sin(i * 2.4) };
    }));
  }
}
