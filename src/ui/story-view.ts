import * as THREE from 'three/webgpu';
import type { Pad } from '../cat/gamepad.ts';
import type { HuntSystem } from '../hunt/index.ts';
import type { MischiefSystem, Offer } from '../mischief/index.ts';
import { CHAPTERS, JOBS } from '../story/chapters.ts';
import { FINDS } from '../story/finds.ts';
import type { StorySystem } from '../story/index.ts';
import type { Task } from '../story/tale.ts';
import { keycaps } from './controls.ts';

/** Ab dieser Entfernung (m) schwebt die Marke über dem Ziel, näher dran verschwindet sie. */
const MARK = { from: 60, to: 1.6 };
/** So lange bleibt eine geschaffte Aufgabe abgehakt stehen (s). */
const TICKED = 2.6;

const at = new THREE.Vector3();

/** Aufgaben, Gedanken, Tastenanzeige am Gegenstand und die Balken einer Szene */
export class StoryView {
  private readonly find: <T extends Element>(selector: string) => T;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pad: Pad;
  private readonly story: StorySystem | null;
  private readonly mischief: MischiefSystem | null;
  private readonly hunt: HuntSystem | null;
  private readonly groundAt: (x: number, z: number) => number;
  private drawn = '';
  private offer = '';
  private cinema = '';
  private ticked: { text: string; left: number }[] = [];

  constructor(find: <T extends Element>(selector: string) => T, camera: THREE.PerspectiveCamera, pad: Pad, story: StorySystem | null, mischief: MischiefSystem | null, hunt: HuntSystem | null, groundAt: (x: number, z: number) => number) {
    this.find = find;
    this.camera = camera;
    this.pad = pad;
    this.story = story;
    this.mischief = mischief;
    this.hunt = hunt;
    this.groundAt = groundAt;
    story?.listeners.add((news, text) => {
      if (news === 'task' || news === 'job') this.ticked.push({ text, left: TICKED });
    });
    if (!story) find<HTMLElement>('[data-go="tasks"]').hidden = true;
  }

  /** Einmal je Bild, solange gespielt wird */
  update(dt: number, padInUse: boolean): void {
    this.showScene(padInUse);
    this.showOffer(this.story?.scene ? null : (this.hunt?.offer ?? this.mischief?.offer ?? null), padInUse);
    this.showMark();
    this.showTasks(dt);
  }

  /** Seite „Aufgaben“ im Menü */
  fillPage(): void {
    const { story } = this;
    if (!story) return;
    const { tale } = story;
    const box = this.find<HTMLElement>('#tale');
    const parts: Node[] = [];
    for (const chapter of CHAPTERS) {
      const own = tale.chapter === chapter;
      if (!own && !tale.is(chapter.id)) break;
      const open = tale.tasks;
      const tasks = chapter.tasks.filter((task) => tale.is(task.id) || open.includes(task));
      parts.push(heading(`Kapitel ${chapter.number}: ${chapter.title}`), list(tasks.map((task) => row(taskText(story, task), tale.is(task.id)))));
    }
    parts.push(heading('Nebenbei'), list(JOBS.map((job) => {
      const done = tale.is(job.id);
      return row(`${job.text}${done ? '' : `: ${tale.count(job.id)} von ${job.count}`}`, done);
    })));
    const { found, of } = story.loot;
    parts.push(heading(`Sammlung: ${found} von ${of}`), list(FINDS.map(({ id, name, place }) => row(story.has(id) ? name : `Fehlt noch: ${place}`, story.has(id)))));
    box.replaceChildren(...parts);
  }

  private showTasks(dt: number): void {
    const { story } = this;
    const box = this.find<HTMLElement>('#tasks');
    if (!story) return;
    for (const one of this.ticked) one.left -= dt;
    this.ticked = this.ticked.filter(({ left }) => left > 0);
    const { chapter, tasks, job } = story.tale;
    const open = tasks.map((task) => taskText(story, task));
    const side = job && `${job.text}: ${story.tale.count(job.id)} von ${job.count}`;
    const state = JSON.stringify([chapter?.id, this.ticked.map(({ text }) => text), open, side]);
    if (state === this.drawn) return;
    this.drawn = state;
    const parts: Node[] = [];
    if (chapter) {
      const title = document.createElement('h2');
      title.textContent = chapter.title;
      parts.push(title);
    }
    parts.push(list([...this.ticked.map(({ text }) => row(text, true)), ...open.map((text) => row(text, false))]));
    if (side) {
      const line = document.createElement('p');
      line.append(small('Nebenbei'), side);
      parts.push(line);
    }
    box.replaceChildren(...parts);
    box.hidden = parts.length === 0;
  }

  /** Verb und Taste stehen am Gegenstand selbst. */
  private showOffer(offer: Offer | null, padInUse: boolean): void {
    const pill = this.find<HTMLElement>('#act');
    const visible = offer !== null && this.place(pill, offer.at);
    pill.hidden = !visible;
    if (!visible) return;
    const text = `${padInUse ? '{x}' : '[E]'} ${offer.verb}`;
    if (this.offer === text) return;
    this.offer = text;
    pill.replaceChildren(keycaps(text, this.pad));
  }

  private showMark(): void {
    const mark = this.find<HTMLElement>('#mark');
    const goal = this.story && !this.story.scene && !this.mischief?.offer ? this.story.goal : null;
    let visible = false;
    if (goal) {
      at.set(goal.x, this.groundAt(goal.x, goal.z) + (goal.y ?? 0.4) + 0.25, goal.z);
      const distance = at.distanceTo(this.camera.position);
      visible = distance < MARK.from && distance > MARK.to && this.place(mark, at);
    }
    mark.hidden = !visible;
  }

  private showScene(padInUse: boolean): void {
    const { story } = this;
    if (!story) return;
    const { scene } = story;
    const text = scene ? scene.text : story.thought;
    const title = scene?.title ?? null;
    const state = `${scene?.bars ?? false}|${text}|${title?.text}|${padInUse}`;
    if (state === this.cinema) return;
    this.cinema = state;
    this.find('#hud').classList.toggle('scene', scene?.bars ?? false);
    const line = this.find<HTMLElement>('#thought');
    line.classList.toggle('shown', text !== null);
    // Beim Ausblenden bleibt der Text stehen.
    if (text) line.textContent = text;
    const card = this.find<HTMLElement>('#cinema .title');
    card.classList.toggle('shown', title !== null);
    if (title) card.replaceChildren(small(`Kapitel ${title.number}`), title.text);
    this.find<HTMLElement>('#cinema .skip').replaceChildren(keycaps(`${padInUse ? '{a}' : '[Leertaste]'} Überspringen`, this.pad));
  }

  /** Setzt das Element an diese Stelle der Welt. false: außerhalb des Bilds */
  private place(element: HTMLElement, world: THREE.Vector3): boolean {
    const p = at.copy(world).project(this.camera);
    if (p.z > 1 || Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05) return false;
    element.style.transform = `translate(${((p.x + 1) * 50).toFixed(2)}vw, ${((1 - p.y) * 50).toFixed(2)}vh) translate(-50%, -100%)`;
    return true;
  }
}

const taskText = (story: StorySystem, { id, text, count }: Task): string => (count && !story.tale.is(id) ? `${text}: ${story.tale.count(id)} von ${count}` : text);

function heading(text: string): HTMLElement {
  const title = document.createElement('h2');
  title.textContent = text;
  return title;
}

function small(text: string): HTMLElement {
  const part = document.createElement('small');
  part.textContent = text;
  return part;
}

function row(text: string, done: boolean): HTMLLIElement {
  const item = document.createElement('li');
  item.classList.toggle('done', done);
  item.textContent = text;
  if (done) item.append(Object.assign(document.createElement('span'), { className: 'unseen', textContent: ' (erledigt)' }));
  return item;
}

function list(rows: HTMLLIElement[]): HTMLUListElement {
  const box = document.createElement('ul');
  box.className = 'ticks';
  box.append(...rows);
  return box;
}
