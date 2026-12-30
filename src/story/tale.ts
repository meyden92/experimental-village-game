/** Was geschieht und was es bewirkt: Kapitel, Aufgaben, Nebenaufgaben. Kennt weder Bild noch Ton. Texte: chapters.ts */
import type { Cosy } from '../rest/places.ts';

export type StoryEvent =
  | { type: 'topple' | 'break' | 'grab' | 'eat'; model: string; id?: string; high?: boolean }
  | { type: 'find'; model: string; id?: string }
  | { type: 'mouse' | 'mark' | 'goal' }
  | { type: 'rest'; cosy: Cosy }
  /** Die Katze ist am Ziel der Aufgabe. */
  | { type: 'arrive'; task: string };

export interface Goal {
  x: number;
  z: number;
  /** Steht am Pfeil, höchstens zwei Wörter */
  label: string;
  /** Höhe über dem Boden (m), in der die Marke schwebt */
  y?: number;
}

export interface Task {
  id: string;
  text: string;
  /** So oft muss es geschehen, Vorgabe 1 */
  count?: number;
  counts: (event: StoryEvent) => boolean;
  goal?: Goal;
  /** Zählt als geschafft, sobald die Katze so nah am Ziel ist (m) und mindestens so hoch über dem Boden */
  within?: { reach: number; above?: number };
  /** Dieses Fundstück erledigt die Aufgabe, auch wenn es schon vorher eingesammelt war. */
  find?: string;
  /** Gedanke, wenn die Aufgabe beginnt, bei jedem Mal und am Ende */
  start?: string;
  each?: readonly string[];
  end?: string;
  /** Szene vor und nach der Aufgabe */
  before?: string;
  after?: string;
}

export interface Chapter {
  id: string;
  number: number;
  title: string;
  tasks: readonly Task[];
  /** Die Aufgaben lassen sich in beliebiger Reihenfolge erledigen. */
  free?: boolean;
}

export interface Job {
  id: string;
  text: string;
  count: number;
  counts: (event: StoryEvent) => boolean;
  end: string;
}

export interface Progress {
  /** Fertige Aufgaben und Kapitel */
  done: string[];
  /** Zwischenstand der offenen */
  counts: Record<string, number>;
  /** Eingesammelte Fundstücke */
  found: string[];
  /** Gezeigte Szenen */
  seen: string[];
}

export const emptyProgress = (): Progress => ({ done: [], counts: {}, found: [], seen: [] });

export type Step =
  | { type: 'count'; task: Task | Job; now: number; of: number }
  | { type: 'task'; task: Task }
  | { type: 'chapter'; chapter: Chapter }
  | { type: 'job'; job: Job };

export class Tale {
  progress: Progress;
  private readonly chapters: readonly Chapter[];
  readonly jobs: readonly Job[];

  constructor(chapters: readonly Chapter[], jobs: readonly Job[], progress = emptyProgress()) {
    this.chapters = chapters;
    this.jobs = jobs;
    this.progress = progress;
  }

  get chapter(): Chapter | null {
    return this.chapters.find(({ id }) => !this.is(id)) ?? null;
  }

  /** Offene Aufgaben des Kapitels: eine nach der anderen, oder alle auf einmal */
  get tasks(): Task[] {
    const { chapter } = this;
    if (!chapter) return [];
    const open = chapter.tasks.filter(({ id }) => !this.is(id));
    return chapter.free ? open : open.slice(0, 1);
  }

  /** Die Nebenaufgabe, die am weitesten ist; stehen alle gleich, die erste der Liste */
  get job(): Job | null {
    const share = ({ id, count }: Job) => (this.progress.counts[id] ?? 0) / count;
    const open = this.jobs.filter(({ id }) => !this.is(id));
    return open.reduce<Job | null>((best, job) => (best && share(best) >= share(job) ? best : job), null);
  }

  is(id: string): boolean {
    return this.progress.done.includes(id);
  }

  count(id: string): number {
    return this.progress.counts[id] ?? 0;
  }

  tell(event: StoryEvent): Step[] {
    const steps: Step[] = [];
    const { found } = this.progress;
    if (event.type === 'find' && event.id && !found.includes(event.id)) found.push(event.id);
    const { chapter, tasks } = this;
    for (const task of tasks) {
      if (task.find && event.type === 'find') continue;
      if (!task.counts(event) || !this.add(task.id, task.count ?? 1, task, steps)) continue;
      steps.push({ type: 'task', task });
    }
    this.catchUp(chapter, steps);
    for (const job of this.jobs) {
      if (this.is(job.id) || !job.counts(event) || !this.add(job.id, job.count, job, steps)) continue;
      steps.push({ type: 'job', job });
    }
    return steps;
  }

  /** Schließt ab, was schon in der Sammlung liegt, und danach das Kapitel. */
  private catchUp(chapter: Chapter | null, steps: Step[]): void {
    if (!chapter) return;
    for (const task of this.tasks) {
      if (!task.find || !this.progress.found.includes(task.find)) continue;
      this.progress.done.push(task.id);
      steps.push({ type: 'task', task });
      return this.catchUp(chapter, steps);
    }
    if (!chapter.tasks.every(({ id }) => this.is(id))) return;
    this.progress.done.push(chapter.id);
    steps.push({ type: 'chapter', chapter });
    this.catchUp(this.chapter, steps);
  }

  private add(id: string, of: number, task: Task | Job, steps: Step[]): boolean {
    const { counts, done } = this.progress;
    const now = (counts[id] ?? 0) + 1;
    if (now < of) {
      counts[id] = now;
      steps.push({ type: 'count', task, now, of });
      return false;
    }
    delete counts[id];
    done.push(id);
    return true;
  }
}

const KEY = 'karlshuld.aufgaben';
const texts = (list: unknown): string[] => (Array.isArray(list) ? [...new Set(list.filter((v): v is string => typeof v === 'string'))] : []);

/** Übernimmt nur, was brauchbar ist; ein verdorbener Stand darf das Spiel nicht aufhalten. */
export function parseProgress(text: string | null): Progress {
  try {
    const saved = JSON.parse(text ?? '{}') as Partial<Record<keyof Progress, unknown>> | null;
    if (!saved || typeof saved !== 'object') return emptyProgress();
    const counts = Object.entries(saved.counts ?? {}).filter((e): e is [string, number] => Number.isInteger(e[1]) && (e[1] as number) > 0);
    return { done: texts(saved.done), counts: Object.fromEntries(counts), found: texts(saved.found), seen: texts(saved.seen) };
  } catch {
    return emptyProgress();
  }
}

/** Der Browser kann das Speichern verbieten, dann zählt nur dieses Spiel. */
export const progressStore = {
  load(): Progress {
    try {
      return parseProgress(localStorage.getItem(KEY));
    } catch {
      return emptyProgress();
    }
  },
  save(progress: Progress): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(progress));
    } catch {
      // siehe oben
    }
  },
};
