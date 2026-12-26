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
}

export function readParams(search: string): Params {
  const q = new URLSearchParams(search);
  const ratio = Number(q.get('pr') ?? 2);
  return {
    cam: q.get('cam'),
    course: q.has('course') ? (q.get('course') === 'auto' ? 'auto' : 'play') : null,
    props: q.has('teile'),
    gl: q.has('gl'),
    stats: q.has('stats'),
    manual: q.has('manual'),
    pixelRatio: Number.isFinite(ratio) && ratio > 0 ? ratio : 2,
  };
}
