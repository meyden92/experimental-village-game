/** Lieblingsplätze: Stellen, an denen die Katze gern lag. Kennt weder Bild noch Ton. */

/** Was einen Platz gemütlich macht */
export type Cosy = 'sun' | 'high' | 'roof';

export interface Place {
  cosy: Cosy;
  x: number;
  y: number;
  z: number;
}

export const PLACES = {
  /** Näher beieinander ist es derselbe Platz (m). */
  apart: 8,
  /** So viele behält der Browser. */
  most: 200,
};

const KEY = 'karlshuld.plaetze';
const KINDS: readonly unknown[] = ['sun', 'high', 'roof'] satisfies Cosy[];
const usable = (p: Partial<Place> | null): p is Place =>
  p !== null && typeof p === 'object' && KINDS.includes(p.cosy) && [p.x, p.y, p.z].every(Number.isFinite);

export class Places {
  readonly list: Place[];

  constructor(list: Place[] = []) {
    this.list = list;
  }

  near(x: number, z: number): Place | null {
    return this.list.find((p) => Math.hypot(p.x - x, p.z - z) < PLACES.apart) ?? null;
  }

  /** false: Hier in der Nähe hat sie schon einen. */
  add(place: Place): boolean {
    if (this.near(place.x, place.z)) return false;
    this.list.push(place);
    if (this.list.length > PLACES.most) this.list.shift();
    return true;
  }
}

/** Übernimmt nur, was brauchbar ist; ein verdorbener Stand darf das Spiel nicht aufhalten. */
export function parsePlaces(text: string | null): Place[] {
  try {
    const saved: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(saved) ? saved.filter(usable).slice(-PLACES.most) : [];
  } catch {
    return [];
  }
}

/** Der Browser kann das Speichern verbieten, dann zählt nur dieses Spiel. */
export const placeStore = {
  load(): Place[] {
    try {
      return parsePlaces(localStorage.getItem(KEY));
    } catch {
      return [];
    }
  },
  save(list: readonly Place[]): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      // siehe oben
    }
  },
};
