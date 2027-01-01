import { isSort, type Sort } from '../weather/weather.ts';
import { isMood, type MoodName } from '../sky/moods.ts';

/** Schalter in der Adresszeile. Übersicht in docs/entwicklung.md. */
export interface Params {
  /** Kamerapunkt aus data/cameras.json */
  cam: string | null;
  /** Startplatz x, z und Blickpunkt x, z statt des Zuhauses, für Werkzeuge */
  start: readonly number[] | null;
  /** Testparcours statt der Welt; „auto“ läuft ihn von selbst ab */
  course: 'play' | 'auto' | null;
  /** Schaubild aller Ausstattungsteile statt der Welt */
  props: boolean;
  /** WebGL 2 erzwingen */
  gl: boolean;
  /** Messwerte einblenden */
  stats: boolean;
  /** Bilder nur auf Anforderung rechnen, für tools/shot.ts und tools/measure.ts */
  manual: boolean;
  /** Sichtweite in m, 0 ohne Grenze. Im Spiel gilt sonst die Wahl im Menü. */
  sight: number;
  /** Obergrenze für Pixel pro CSS-Pixel */
  pixelRatio: number;
  /** Anteil der gerechneten Bildpunkte je Achse; null richtet sich nach der Bildgröße */
  renderScale: number | null;
  /** Licht- und Wetterstimmung aus src/sky/moods.ts */
  mood: MoodName;
  /** true, wenn die Stimmung in der Adresszeile steht: Uhr und Wetter stehen dann still. */
  fixedMood: boolean;
  /** Uhrzeit, auf die das Spiel gestellt wird, z. B. 22.5; null beginnt um 19:30 Uhr */
  hour: number | null;
  /** Wetterlage aus src/weather/weather.ts; null lässt das Wetter laufen */
  weather: Sort | null;
  /** Fahrende Autos auch in Prüfbildern, wo sie sonst fehlen */
  cars: boolean;
  /** Verdecktes auch in Prüfbildern weglassen, wo sonst alles gezeichnet wird */
  hide: boolean;
  /** Teile des Lichts, die zum Messen wegbleiben, oder `autos` und `verdecktes` */
  without: ReadonlySet<string>;
}

export function readParams(search: string): Params {
  const q = new URLSearchParams(search);
  const scale = Number(q.get('scale'));
  const mood = q.get('stimmung');
  const weather = q.get('wetter');
  const ratio = Number(q.get('pr') ?? 2);
  return {
    cam: q.get('cam'),
    start: readPlace(q.get('start')),
    course: q.has('course') ? (q.get('course') === 'auto' ? 'auto' : 'play') : null,
    props: q.has('teile'),
    gl: q.has('gl'),
    stats: q.has('stats'),
    manual: q.has('manual'),
    sight: Math.max(0, Number(q.get('sicht')) || 0),
    pixelRatio: Number.isFinite(ratio) && ratio > 0 ? ratio : 2,
    renderScale: scale > 0 ? Math.min(scale, 1) : null,
    mood: isMood(mood) ? mood : 'dunst',
    fixedMood: isMood(mood),
    hour: readHour(q.get('uhr')),
    weather: isSort(weather) ? weather : null,
    cars: q.has('autos'),
    hide: q.has('verdecktes'),
    without: new Set(q.get('ohne')?.split(',')),
  };
}

/** „331,357“ oder mit Blickpunkt „331,357,340,350“ */
export function readPlace(text: string | null): readonly number[] | null {
  const place = text?.split(',').map(Number) ?? [];
  return (place.length === 2 || place.length === 4) && place.every(Number.isFinite) ? place : null;
}

/** „22“, „22:30“ oder „22.5“ */
export function readHour(text: string | null): number | null {
  const found = /^(\d{1,2})(?:([:.])(\d{1,2}))?$/.exec(text ?? '');
  if (!found) return null;
  const [, hour, sign, rest = '0'] = found;
  const value = Number(hour) + (sign === ':' ? Number(rest) / 60 : Number(`0.${rest}`));
  return value < 24 ? value : null;
}
