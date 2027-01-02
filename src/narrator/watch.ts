import landmarks from '../../data/orte.json' with { type: 'json' };
import { SPEED } from '../cat/motion.ts';
import { EXTRAS } from '../props/loose.ts';
import type { Weather } from '../weather/weather.ts';
import type { Topic } from './topics.ts';

/** Orte, zu denen er etwas zu sagen hat: Mitte und Umkreis (m) */
interface Spot {
  topic: Topic;
  x: number;
  z: number;
  reach: number;
}

const landmark = (topic: Topic, name: string, reach: number): Spot => {
  const { x, z } = landmarks.find((place) => place.name === name)!;
  return { topic, x, z, reach };
};
/** Läden, Wirtshäuser und andere Orte liegen dort, wo data/unfug.json ein Fundstück hat. */
const beside = (topic: Topic, reach: number, ...ids: string[]): Spot[] =>
  ids.map((id) => {
    const { x, z } = EXTRAS.find((extra) => extra.id === id)!;
    return { topic, x, z, reach };
  });

export const SPOTS: readonly Spot[] = [
  landmark('rathaus', 'Rathaus', 35), landmark('ludwig', 'St. Ludwig', 38), landmark('christuskirche', 'Christuskirche', 32),
  landmark('schule', 'Schule', 45), landmark('maibaum', 'Maibaum', 14), landmark('moos', 'Haus im Moos', 90),
  ...beside('laden', 28, 'muenze-laden', 'murmel-norma', 'loeffel-lederer'),
  ...beside('tankstelle', 24, 'schluessel-tank'), ...beside('wirtshaus', 24, 'kronkorken-wirt', 'ring-moosalm'),
  ...beside('bank', 20, 'muenze-bank'), ...beside('storch', 40, 'murmel-storch'),
  { topic: 'sportplatz', x: -520, z: 0, reach: 70 }, { topic: 'schafe', x: 399, z: 503, reach: 42 },
];

/** Der nächste Ort, in dessen Umkreis man steht */
export function spotAt(x: number, z: number): Topic | null {
  const within = SPOTS.map((spot) => ({ topic: spot.topic, share: Math.hypot(spot.x - x, spot.z - z) / spot.reach })).filter(({ share }) => share < 1);
  return within.toSorted((a, b) => a.share - b.share)[0]?.topic ?? null;
}

/** Was die Uhr zu sagen gibt */
export function hourTopic(hour: number, dark: number): Topic | null {
  if (hour < 0.4) return 'mitternacht';
  if (dark > 0.85) return 'nacht';
  if (hour >= 5 && hour < 8.5) return 'morgen';
  if (hour >= 11.8 && hour < 13) return 'mittag';
  return hour >= 18 && hour < 22 ? 'abend' : null;
}

export function weatherTopic({ rain, snow, storm, fog }: Pick<Weather, 'rain' | 'snow' | 'storm' | 'fog'>): Topic | null {
  if (storm > 0.5) return 'gewitter';
  if (snow > 0.4) return 'schnee';
  if (rain > 0.35) return 'regen';
  return fog > 0.5 ? 'nebel' : null;
}

export interface Stance {
  x: number;
  y: number;
  z: number;
  /** Höhe des Bodens unter der Katze */
  ground: number;
  speed: number;
  size: number;
  mode: 'ground' | 'air' | 'leap' | 'climb' | 'hang';
  swimming: boolean;
  /** Sie liegt. */
  lying: boolean;
}

/** So lange (s) muss etwas dauern, bevor er es bemerkt. */
const LASTS = { rennen: 4, schleichen: 3.5, klettern: 1, oben: 1.5, schwimmen: 0.6, liegen: 2.5, warten: 75 } as const;
type Lasting = keyof typeof LASTS;
/** Ab diesem Fall (m) lobt er die Landung. */
const FALL = 2.6;
/** So hoch (m) über dem Boden ist oben. */
const HIGH = 2.3;
/** Weiter (m) kommt keine Katze zwischen zwei Bildern. */
const JUMP = 60;

/** Liest aus der Bewegung der Katze, was sie gerade tut. */
export class Watch {
  private readonly lasted = new Map<Lasting, number>();
  private top: number | null = null;
  private last: { x: number; z: number } | null = null;

  /** Anlässe dieses Bilds */
  update(dt: number, now: Stance): Topic[] {
    const { x, y, z, speed, size, mode, swimming, lying } = now;
    const topics: Topic[] = [];
    if (this.last && Math.hypot(x - this.last.x, z - this.last.z) > JUMP) {
      topics.push('reise');
      this.lasted.clear();
      this.top = null;
    }
    this.last = { x, z };
    const flying = mode === 'air' || mode === 'leap';
    if (flying) this.top = Math.max(this.top ?? y, y);
    else {
      if (this.top !== null && mode === 'ground' && !swimming && this.top - y > FALL) topics.push('sturz');
      this.top = null;
    }
    const pace = speed / size;
    const walking = mode === 'ground' && !swimming && !lying;
    const does: Record<Lasting, boolean> = {
      rennen: walking && pace > SPEED.walk * 1.3,
      schleichen: walking && pace > 0.15 && pace < SPEED.sneak * 1.25,
      klettern: mode === 'climb',
      oben: walking && y - now.ground > HIGH,
      schwimmen: swimming,
      liegen: lying,
      warten: walking && pace < 0.05,
    };
    for (const [topic, on] of Object.entries(does) as [Lasting, boolean][]) {
      const time = on ? (this.lasted.get(topic) ?? 0) + dt : 0;
      this.lasted.set(topic, time);
      // Einmal je Gelegenheit, nur beim Warten fragt er immer wieder nach.
      if (time >= LASTS[topic] && (time - dt < LASTS[topic] || topic === 'warten')) topics.push(topic);
    }
    return topics;
  }
}
