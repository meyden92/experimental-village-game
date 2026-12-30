import { describe, expect, it } from 'vitest';
import { CHAPTERS, JOBS } from '../src/story/chapters.ts';
import { FINDS } from '../src/story/finds.ts';
import { SCENES } from '../src/story/scenes.ts';
import { emptyProgress, parseProgress, Tale, type StoryEvent } from '../src/story/tale.ts';
import { EXTRAS } from '../src/props/loose.ts';

const find = (id: string): StoryEvent => ({ type: 'find', model: 'x', id });
const grab: StoryEvent = { type: 'grab', model: 'wurst' };
const eat: StoryEvent = { type: 'eat', model: 'wurst' };
const topple: StoryEvent = { type: 'topple', model: 'tontopf' };

describe('Geschichte', () => {
  it('lässt sich von vorn bis hinten durchspielen', () => {
    const tale = new Tale(CHAPTERS, JOBS);
    expect(tale.tasks.map(({ id }) => id)).toEqual(['klauen']);
    for (const event of [grab, eat, topple, topple, topple, find('feder-1'), find('feder-2'), find('loeffel-1')]) tale.tell(event);
    expect(tale.chapter?.id).toBe('beute');
    expect(tale.tasks).toHaveLength(6);
    for (const id of ['ring', 'murmel', 'kronkorken', 'muenze', 'silberloeffel', 'schluessel']) tale.tell(find(id));
    expect(tale.tasks.map(({ id }) => id)).toEqual(['maibaum']);
    tale.tell({ type: 'arrive', task: 'maibaum' });
    const steps = tale.tell({ type: 'arrive', task: 'heim' });
    expect(steps.at(-1)?.type).toBe('chapter');
    expect(tale.chapter).toBeNull();
    expect(tale.tasks).toEqual([]);
  });

  it('bleibt nicht hängen, wenn ein Fundstück vor seiner Aufgabe eingesammelt wird', () => {
    const tale = new Tale(CHAPTERS, JOBS);
    for (const id of ['feder-1', 'feder-2', 'loeffel-1', 'ring', 'murmel', 'kronkorken', 'muenze', 'silberloeffel', 'schluessel']) tale.tell(find(id));
    expect(tale.tasks.map(({ id }) => id)).toEqual(['klauen']);
    for (const event of [grab, eat, topple, topple, topple]) tale.tell(event);
    expect(tale.tasks.map(({ id }) => id)).toEqual(['maibaum']);
  });

  it('zeigt die Nebenaufgabe, die am weitesten ist', () => {
    const tale = new Tale(CHAPTERS, JOBS);
    expect(tale.job?.id).toBe('maeuse');
    tale.tell({ type: 'topple', model: 'gartenzwerg' });
    tale.tell({ type: 'topple', model: 'gartenzwerg' });
    expect(tale.job?.id).toBe('zwerge');
    expect(tale.count('zwerge')).toBe(2);
  });

  it('übernimmt einen gespeicherten Stand und verwirft Unsinn', () => {
    expect(parseProgress('{"done":["klauen",3],"counts":{"zwerge":2,"x":"y"},"found":"nein"}')).toEqual({ done: ['klauen'], counts: { zwerge: 2 }, found: [], seen: [] });
    expect(parseProgress('kaputt')).toEqual(emptyProgress());
    expect(parseProgress('null')).toEqual(emptyProgress());
  });

  it('nennt nur Szenen und Fundstücke, die es gibt', () => {
    const scenes = SCENES.map(({ id }) => id);
    for (const task of CHAPTERS.flatMap(({ tasks }) => tasks)) for (const id of [task.before, task.after]) if (id) expect(scenes).toContain(id);
    const placed = EXTRAS.map(({ id }) => id);
    for (const { id } of FINDS) if (id !== 'gloeckchen') expect(placed).toContain(id);
    expect(new Set(placed).size).toBe(placed.length);
  });
});
