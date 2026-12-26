type Rgb = readonly [number, number, number];

/** Eine Licht- und Wetterstimmung. Alle Farben sind linear, alle Lichtwerte beziehen sich auf `sun.intensity`. */
export interface Mood {
  sun: {
    elevation: number;
    /** Im Uhrzeigersinn ab Norden */
    azimuth: number;
    color: Rgb;
    /** Bestrahlungsstärke senkrecht zur Sonne */
    intensity: number;
    /** Halber Öffnungswinkel der Sonnenscheibe in rad, bestimmt die Weichheit der Schatten. */
    angularRadius: number;
  };
  /** Himmelslicht im Verhältnis zum gezeigten Himmel */
  skylight: Rgb;
  sky: {
    /** Farbe, gegen die der Himmel am Horizont läuft */
    saturated: Rgb;
    /** Streuung an Luft im Zenit für Rot, Grün, Blau */
    rayleigh: Rgb;
    /** Trübung durch Dunst, farblos */
    haze: number;
    /** Aufhellung um die Sonne: Stärke und Bündelung zweier Keulen */
    glow: readonly { strength: number; g: number }[];
    glowColor: Rgb;
    /** Geschlossene Wolkendecke: Farbe, Deckung und ab welcher Höhe über dem Horizont (Sinus) sie beginnt */
    deck?: { color: Rgb; amount: number; from: number; to: number };
  };
  clouds: { coverage: number; opacity: number; color: Rgb; /** Dichte Stellen dunkler, 0 bis 1 */ shade: number; band: number; /** Faserigkeit, 1 streifig bis 0 weich */ fibre: number };
  /** Dunst ab `from` Metern; nach `half` weiteren Metern ist die Hälfte des Kontrasts weg. */
  haze: { from: number; half: number; max: number };
  /** Licht, das Dunst in der Sonne in die Kamera streut. Häuser und Bäume schneiden Strahlen hinein. */
  shafts: number;
  look: { exposure: number; contrast: number; saturation: number; shadows: Rgb; highlights: Rgb };
  /** Nässe des Bodens, 0 trocken bis 1 mit Pfützen */
  wetness: number;
}

/** Hauptstimmung laut docs/stil/stil.md: 5. Juni, 18:10 Uhr Sommerzeit. */
const abend: Mood = {
  sun: { elevation: 27, azimuth: 274, color: [1, 0.76, 0.49], intensity: 10, angularRadius: 0.0047 },
  skylight: [1.04, 0.82, 0.63],
  sky: {
    saturated: [1.95, 1.82, 1.6],
    rayleigh: [0.05, 0.115, 0.27],
    haze: 0.02,
    glow: [{ strength: 0.055, g: 0.76 }, { strength: 0.1, g: 0.35 }],
    glowColor: [1, 0.86, 0.66],
  },
  clouds: { coverage: 0.24, opacity: 0.45, color: [2.5, 2.42, 2.28], shade: 0, band: 0.65, fibre: 0.75 },
  haze: { from: 100, half: 2400, max: 0.9 },
  shafts: 0,
  look: { exposure: 0.62, contrast: 1.38, saturation: 1.22, shadows: [0.985, 1, 1.025], highlights: [1.01, 1.002, 0.985] },
  wetness: 0,
};

/** Gegen 20:15 Uhr: tiefe goldene Sonne von Nordwesten durch feuchten Dunst. */
const dunst: Mood = {
  sun: { elevation: 9.5, azimuth: 297, color: [1, 0.55, 0.235], intensity: 7.4, angularRadius: 0.006 },
  skylight: [0.88, 0.99, 1.06],
  sky: {
    saturated: [1.75, 1.36, 1.06],
    rayleigh: [0.026, 0.088, 0.21],
    haze: 0.012,
    glow: [{ strength: 0.09, g: 0.8 }, { strength: 0.24, g: 0.45 }],
    glowColor: [1, 0.64, 0.33],
  },
  clouds: { coverage: 0.34, opacity: 0.55, color: [2.1, 1.45, 1.08], shade: 0.3, band: 0.6, fibre: 0.55 },
  haze: { from: 30, half: 600, max: 0.88 },
  shafts: 0.042,
  look: { exposure: 0.8, contrast: 1.4, saturation: 1.2, shadows: [0.95, 0.995, 1.07], highlights: [1.03, 1, 0.95] },
  wetness: 0.15,
};

/** Nach dem Schauer: schwere Wolken, darunter bricht die Abendsonne durch, der Boden ist nass. */
const regen: Mood = {
  sun: { elevation: 15, azimuth: 290, color: [1, 0.66, 0.36], intensity: 8, angularRadius: 0.006 },
  skylight: [0.95, 0.93, 0.9],
  sky: {
    saturated: [1.7, 1.45, 1.15],
    rayleigh: [0.034, 0.08, 0.2],
    haze: 0.015,
    glow: [{ strength: 0.06, g: 0.76 }, { strength: 0.12, g: 0.4 }],
    glowColor: [1, 0.72, 0.42],
    deck: { color: [0.24, 0.28, 0.35], amount: 0.93, from: 0.05, to: 0.3 },
  },
  clouds: { coverage: 0.62, opacity: 0.85, color: [0.62, 0.62, 0.64], shade: 0.85, band: 0.5, fibre: 0.8 },
  haze: { from: 40, half: 900, max: 0.92 },
  shafts: 0.012,
  look: { exposure: 0.8, contrast: 1.5, saturation: 1.18, shadows: [0.96, 1, 1.05], highlights: [1.02, 1, 0.97] },
  wetness: 1,
};

export const MOODS = { abend, dunst, regen };
export type MoodName = keyof typeof MOODS;

export const isMood = (name: string | null): name is MoodName => name !== null && Object.hasOwn(MOODS, name);
