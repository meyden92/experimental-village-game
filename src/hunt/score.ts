import type { Laid, Score } from './hunt.ts';

const KEY = 'karlshuld.jagd';
const count = (value: unknown) => (Number.isInteger(value) && (value as number) > 0 ? (value as number) : 0);
const isLaid = (l: Partial<Laid> | null) => l !== null && typeof l === 'object' && [l.x, l.z, l.yaw].every(Number.isFinite);

/** Übernimmt nur, was brauchbar ist; ein verdorbener Stand darf das Spiel nicht aufhalten. */
export function parseScore(text: string | null): Score {
  try {
    const saved = JSON.parse(text ?? '{}') as Partial<Score> | null;
    const gifts = Array.isArray(saved?.gifts) ? saved.gifts.filter(isLaid).map(({ x, z, yaw }) => ({ x, z, yaw, gift: true })) : [];
    return { caught: count(saved?.caught), brought: count(saved?.brought), gifts: gifts.slice(-8) };
  } catch {
    return { caught: 0, brought: 0, gifts: [] };
  }
}

/** Der Browser kann das Speichern verbieten, dann zählt nur dieses Spiel. */
export const scoreStore = {
  load(): Score {
    try {
      return parseScore(localStorage.getItem(KEY));
    } catch {
      return parseScore(null);
    }
  },
  save(score: Score): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(score));
    } catch {
      // siehe oben
    }
  },
};
