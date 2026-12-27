/**
 * Grafikstufen. `mac` ist auf 30 Bilder je Sekunde auf einem MacBook Air ausgelegt, `hoch` und `max` nutzen
 * starke Grafikkarten aus. Eine Einsparung, die man sehen könnte, gehört nur in die Stufe `mac`.
 *
 * Die Stufe steht beim Laden des Moduls fest und wechselt nur mit einem Neustart. Deshalb darf sie auch in
 * Konstanten stehen: `const DROPS = { mac: 4000, hoch: 12000, max: 40000 }[quality.name]`.
 */
export const QUALITY_NAMES = ['mac', 'hoch', 'max'] as const;
export type QualityName = (typeof QUALITY_NAMES)[number];

export interface Quality {
  readonly name: QualityName;
  /** Höchste Zahl gezeigter und gerechneter Bildpunkte; den Unterschied ergänzt das zeitliche Hochskalieren. */
  readonly shownPixels: number;
  readonly drawnPixels: number;
  /** Größe der Umgebungsverdeckung im Verhältnis zum gerechneten Bild */
  readonly occlusion: number;
  /** Schattenkarten nah, mittel, fern: Kantenlänge und nach wie vielen Bildern sie neu entstehen */
  readonly shadows: { readonly size: readonly [number, number, number]; readonly frames: readonly [number, number, number]; /** Proben im Halbschatten, Vielfaches */ readonly samples: number };
  /** Vielfaches der Entfernungen, ab denen Gras dünner wird und endet, und der Halme in den ferneren Stufen */
  readonly grass: { readonly reach: number; readonly density: number };
  /** Vielfaches der Entfernungen, ab denen Pflanzen und Kleinteile gröbere Formen bekommen */
  readonly detail: number;
}

export const QUALITIES: Readonly<Record<QualityName, Quality>> = {
  mac: {
    name: 'mac', shownPixels: 4e6, drawnPixels: 2.6e6, occlusion: 0.7,
    // Die nahe Karte mit 4096 kostete auf der Wiese in jedem zweiten Bild 25 ms, das Laub der Bäume liegt darin vielfach übereinander.
    shadows: { size: [2048, 4096, 4096], frames: [2, 6, 90], samples: 0.5 },
    grass: { reach: 1, density: 1 }, detail: 1,
  },
  hoch: {
    name: 'hoch', shownPixels: 6e6, drawnPixels: 5e6, occlusion: 0.85,
    shadows: { size: [4096, 4096, 4096], frames: [1, 3, 45], samples: 1.5 },
    grass: { reach: 1.5, density: 1.5 }, detail: 1.6,
  },
  max: {
    name: 'max', shownPixels: 8.3e6, drawnPixels: 8.3e6, occlusion: 1,
    shadows: { size: [8192, 8192, 8192], frames: [1, 2, 30], samples: 2 },
    grass: { reach: 2, density: 2 }, detail: 2.5,
  },
};

export const isQualityName = (value: unknown): value is QualityName => (QUALITY_NAMES as readonly unknown[]).includes(value);

/** Stufe zum Namen, den der Browser für die Grafikkarte nennt, etwa „ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 …)“. Im Zweifel `mac`. */
export function qualityFor(card: string): QualityName {
  const nvidia = /RTX\s*(\d)0(\d)0/i.exec(card);
  if (nvidia && !/laptop|mobile|max-q/i.test(card)) {
    const [generation, rank] = [Number(nvidia[1]), Number(nvidia[2])];
    if (generation >= 4 && rank >= 7) return 'max';
    if (rank >= 8 || (generation >= 3 && rank >= 6)) return 'hoch';
    return 'mac';
  }
  if (nvidia) return Number(nvidia[1]) >= 4 && Number(nvidia[2]) >= 7 ? 'hoch' : 'mac';
  const amd = /RX\s*(\d)(\d)\d0/i.exec(card);
  if (amd) {
    const [generation, rank] = [Number(amd[1]), Number(amd[2])];
    // Die Reihe 9000 zählt anders: 9070 ist dort die stärkste Karte.
    if (generation === 9) return /RX\s*907/i.test(card) ? 'max' : 'hoch';
    return generation >= 7 && rank >= 8 ? 'max' : generation >= 6 && rank >= 7 ? 'hoch' : 'mac';
  }
  if (/Apple M\d+ (Max|Ultra)/i.test(card)) return 'hoch';
  return 'mac';
}

const KEY = 'karlshuld.grafikstufe';

/** Wahl des Spielers, null richtet sich nach der Grafikkarte. Sie gilt ab dem nächsten Start. */
export function chosenQuality(): QualityName | null {
  try {
    const saved = localStorage.getItem(KEY);
    return isQualityName(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function chooseQuality(name: QualityName | null): void {
  try {
    if (name) localStorage.setItem(KEY, name);
    else localStorage.removeItem(KEY);
  } catch {
    // Speicher gesperrt: Es bleibt bei der Stufe zur Grafikkarte.
  }
}

/** Name der Grafikkarte, leer wenn der Browser ihn verschweigt */
function cardName(): string {
  const gl = document.createElement('canvas').getContext('webgl', { powerPreference: 'high-performance' });
  if (!gl) return '';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/** Stufe, die ohne Wahl des Spielers gilt */
export const automaticQuality = (): QualityName => qualityFor(cardName());

/** In Tests und Workern gilt `mac`, ebenso für Prüfbilder und Messungen, wenn die Adresszeile nichts anderes sagt. */
function pick(): QualityName {
  if (typeof document === 'undefined' || typeof location === 'undefined') return 'mac';
  const query = new URLSearchParams(location.search);
  const wanted = query.get('stufe');
  if (isQualityName(wanted)) return wanted;
  if (query.has('manual')) return 'mac';
  return chosenQuality() ?? automaticQuality();
}

export const quality: Quality = QUALITIES[pick()];
