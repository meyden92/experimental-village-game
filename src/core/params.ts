import { isMood, type MoodName } from '../sky/moods.ts';

/** Schalter in der Adresszeile. Übersicht in docs/entwicklung.md. */
export interface Params {
  /** Kamerapunkt aus data/cameras.json */
  cam: string | null;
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
  /** Obergrenze für Pixel pro CSS-Pixel */
  pixelRatio: number;
  /** Anteil der gerechneten Bildpunkte je Achse; null richtet sich nach der Bildgröße */
  renderScale: number | null;
  /** Licht- und Wetterstimmung aus src/sky/moods.ts */
  mood: MoodName;
  /** Teile des Lichts, die zum Messen wegbleiben */
  without: ReadonlySet<string>;
}

export function readParams(search: string): Params {
  const q = new URLSearchParams(search);
  const scale = Number(q.get('scale'));
  const mood = q.get('stimmung');
  const ratio = Number(q.get('pr') ?? 2);
  return {
    cam: q.get('cam'),
    course: q.has('course') ? (q.get('course') === 'auto' ? 'auto' : 'play') : null,
    props: q.has('teile'),
    gl: q.has('gl'),
    stats: q.has('stats'),
    manual: q.has('manual'),
    pixelRatio: Number.isFinite(ratio) && ratio > 0 ? ratio : 2,
    renderScale: scale > 0 ? Math.min(scale, 1) : null,
    mood: isMood(mood) ? mood : 'dunst',
    without: new Set(q.get('ohne')?.split(',')),
  };
}
