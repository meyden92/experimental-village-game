import { storage } from '../ui/settings.ts';
import type { Heard } from './director.ts';

const KEY = 'karlshuld.erzaehler';

/** Was der Spieler schon gehört hat, bleibt im Browser, damit nicht bei jedem Besuch dasselbe kommt. */
export const heardStore = {
  load(): Heard {
    try {
      const saved: unknown = JSON.parse(storage()?.getItem(KEY) ?? '{}');
      if (typeof saved !== 'object' || saved === null) return {};
      return Object.fromEntries(Object.entries(saved).filter(([, count]) => Number.isInteger(count) && count > 0)) as Heard;
    } catch {
      return {};
    }
  },
  save(heard: Heard): void {
    try {
      storage()?.setItem(KEY, JSON.stringify(heard));
    } catch {
      // Speicher voll oder gesperrt: Dann fängt er beim nächsten Besuch von vorn an.
    }
  },
};
