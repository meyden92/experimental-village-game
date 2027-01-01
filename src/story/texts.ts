/** Alles, was die Katze in der Geschichte denkt. Der Erzähler spricht jeden dieser Texte. */
import { BODY, CHAPTERS, JOBS, REMARKS } from './chapters.ts';
import { FINDS } from './finds.ts';
import { SCENES } from './scenes.ts';

export function storyTexts(): string[] {
  const texts = [
    ...SCENES.flatMap(({ shots }) => shots.map(({ text }) => text)),
    ...CHAPTERS.flatMap(({ tasks }) => tasks.flatMap((task) => [task.start, ...('each' in task ? (task.each ?? []) : []), task.end])),
    ...JOBS.map(({ end }) => end),
    ...FINDS.map(({ thought }) => thought),
    ...Object.values(REMARKS).flat(),
    ...Object.values(BODY),
  ];
  return [...new Set(texts.filter((text) => text !== undefined && text !== ''))] as string[];
}
