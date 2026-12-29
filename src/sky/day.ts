import { MOODS, type Mood } from './moods.ts';
import { moonAt, sunAt, type Place } from './clock.ts';
import type { Weather } from '../weather/weather.ts';

type Rgb = readonly [number, number, number];

/**
 * Licht zu jeder Uhrzeit: Stützstellen nach Sonnenhöhe, dazwischen gemischt. Zwei davon sind die von Hand
 * abgestimmten Stimmungen `abend` und `dunst`. Die Lichtwerte fallen nachts viel weniger als in Wirklichkeit,
 * und die Belichtung gleicht nur einen Teil aus: Die Nacht soll dunkel wirken und trotzdem lesbar bleiben.
 */

/** Flacher scheint kein Licht: Die Schattenkarten würden sonst sehr tief. */
const LOWEST_LIGHT = 5;
/** Mondlicht bei Vollmond, senkrecht gemessen, und seine Farbe */
const MOON = { intensity: 0.115, color: [0.68, 0.81, 1] as Rgb, radius: 0.0055 };
/** Zwischen diesen Höhen blendet der Mond ein, und bei diesen Sonnenhöhen löst er sie ab. */
const MOON_RISE = [1, 8] as const;
const MOON_TAKES_OVER = [-1, -7] as const;

const NIGHT_LOOK = { contrast: 1.24, saturation: 1.02, shadows: [0.94, 0.99, 1.08] as Rgb, highlights: [1.02, 1, 0.97] as Rgb };
const NO_GLOW = [{ strength: 0, g: 0.95 }, { strength: 0, g: 0.8 }, { strength: 0, g: 0.5 }];

interface Key {
  /** Sonnenhöhe in Grad */
  at: number;
  mood: Mood;
}

const noon: Mood = {
  sun: { elevation: 62, azimuth: 180, color: [1, 0.93, 0.8], intensity: 11.5, angularRadius: 0.0047 },
  skylight: [0.98, 0.96, 0.9],
  sky: {
    saturated: [1.75, 1.9, 2.05],
    rayleigh: [0.052, 0.12, 0.27],
    haze: 0.014,
    glow: [{ strength: 0.03, g: 0.95 }, { strength: 0.05, g: 0.76 }, { strength: 0.06, g: 0.35 }],
    glowColor: [1, 0.96, 0.88],
    ember: [1, 1, 1],
  },
  clouds: { coverage: 0.26, opacity: 0.45, color: [2.6, 2.6, 2.6], shade: 0, band: 0.35 },
  haze: { from: 140, half: 3200, max: 0.9 },
  shafts: 0,
  look: { exposure: 0.55, against: 0, contrast: 1.36, saturation: 1.18, shadows: [0.985, 1, 1.02], highlights: [1.005, 1, 0.99] },
  wetness: 0,
};

const low: Mood = {
  sun: { elevation: 6, azimuth: 297.5, color: [1, 0.5, 0.2], intensity: 4.6, angularRadius: 0.007 },
  skylight: [1.5, 1.52, 1.56],
  sky: {
    saturated: [1.32, 1.14, 1.04],
    rayleigh: [0.03, 0.088, 0.27],
    haze: 0.012,
    glow: [{ strength: 0.014, g: 0.95 }, { strength: 0.06, g: 0.8 }, { strength: 0.13, g: 0.5 }],
    glowColor: [1, 0.44, 0.14],
    ember: [1, 0.62, 0.3],
  },
  clouds: { coverage: 0.36, opacity: 0.5, color: [2.2, 1.5, 1.12], shade: 0.15, band: 0.7 },
  haze: { from: 50, half: 800, max: 0.9 },
  shafts: 0.03,
  look: { exposure: 1.12, against: 0.24, contrast: 1.31, saturation: 1.2, shadows: [0.98, 1, 1.03], highlights: [1.01, 1, 0.98] },
  wetness: 0.18,
};

/** Die Sonne steht am Horizont und streift nur noch. */
const set: Mood = {
  sun: { elevation: 0, azimuth: 305, color: [1, 0.36, 0.11], intensity: 0.5, angularRadius: 0.009 },
  skylight: [1.3, 1.35, 1.45],
  sky: {
    saturated: [0.72, 0.6, 0.6],
    rayleigh: [0.028, 0.075, 0.23],
    haze: 0.012,
    glow: [{ strength: 0.008, g: 0.95 }, { strength: 0.035, g: 0.8 }, { strength: 0.08, g: 0.5 }],
    glowColor: [1, 0.36, 0.12],
    ember: [1.1, 0.58, 0.3],
  },
  clouds: { coverage: 0.38, opacity: 0.5, color: [1.5, 0.72, 0.56], shade: 0.2, band: 0.75 },
  haze: { from: 45, half: 750, max: 0.9 },
  shafts: 0.012,
  look: { exposure: 1.75, against: 0.12, contrast: 1.28, saturation: 1.16, shadows: [0.97, 1, 1.04], highlights: [1.015, 1, 0.98] },
  wetness: 0.22,
};

/** Blaue Stunde */
const dusk: Mood = {
  sun: { elevation: -4, azimuth: 311, color: [1, 0.36, 0.11], intensity: 0, angularRadius: 0.009 },
  skylight: [1.15, 1.2, 1.3],
  sky: {
    saturated: [0.2, 0.205, 0.27],
    rayleigh: [0.03, 0.07, 0.19],
    haze: 0.012,
    glow: [{ strength: 0, g: 0.95 }, { strength: 0.007, g: 0.8 }, { strength: 0.03, g: 0.5 }],
    glowColor: [1, 0.4, 0.16],
    ember: [1.9, 0.95, 0.5],
  },
  clouds: { coverage: 0.36, opacity: 0.45, color: [0.34, 0.22, 0.24], shade: 0.2, band: 0.7 },
  haze: { from: 45, half: 800, max: 0.88 },
  shafts: 0,
  look: { exposure: 3, against: 0, contrast: 1.25, saturation: 1.1, shadows: [0.95, 0.99, 1.07], highlights: [1.02, 1, 0.97] },
  wetness: 0.25,
};

const late: Mood = {
  ...dusk,
  sun: { ...dusk.sun, elevation: -9, azimuth: 320 },
  skylight: [0.72, 0.75, 0.82],
  sky: {
    saturated: [0.04, 0.049, 0.077],
    rayleigh: [0.05, 0.085, 0.17],
    haze: 0.02,
    glow: [{ strength: 0, g: 0.95 }, { strength: 0.0006, g: 0.8 }, { strength: 0.0035, g: 0.5 }],
    glowColor: [1, 0.5, 0.26],
    ember: [1.5, 1.05, 0.75],
  },
  clouds: { coverage: 0.34, opacity: 0.4, color: [0.062, 0.062, 0.082], shade: 0.2, band: 0.6 },
  look: { exposure: 5, against: 0, ...NIGHT_LOOK },
};

const night: Mood = {
  ...late,
  sun: { ...dusk.sun, elevation: -16, azimuth: 340 },
  skylight: [0.62, 0.66, 0.72],
  sky: {
    saturated: [0.0145, 0.018, 0.027],
    rayleigh: [0.08, 0.12, 0.2],
    haze: 0.03,
    glow: NO_GLOW,
    glowColor: [1, 0.6, 0.4],
    ember: [1, 1, 1],
  },
  clouds: { coverage: 0.32, opacity: 0.38, color: [0.026, 0.03, 0.042], shade: 0.2, band: 0.5 },
  haze: { from: 50, half: 900, max: 0.86 },
  look: { exposure: 6, against: 0, ...NIGHT_LOOK },
};

const KEYS: readonly Key[] = [
  { at: -16, mood: night }, { at: -9, mood: late }, { at: -4, mood: dusk }, { at: 0, mood: set }, { at: 6, mood: low },
  { at: sunAt(19.5).elevation, mood: MOODS.dunst }, { at: MOODS.abend.sun.elevation, mood: MOODS.abend }, { at: 62, mood: noon },
];

/** Am Morgen ist die Luft kühler und klarer gefärbt, dafür liegt Bodennebel über dem Moos. */
const MORNING = { ember: [0.98, 0.76, 0.6] as Rgb, sun: [1, 0.72, 0.46] as Rgb, mist: 0.42, from: -7, full: 1, fades: 9, gone: 24 };

const smooth = (x: number, from: number, to: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const line = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Licht mischt sich nach Blendenstufen, nicht nach Menge. */
const stops = (a: number, b: number, t: number): number => (t <= 0 ? a : t >= 1 ? b : a > 0 && b > 0 ? a * (b / a) ** t : line(a, b, t));
const color = (a: Rgb, b: Rgb, t: number, mix = stops): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

const lobes = ({ glow }: Mood['sky']) => (glow.length >= 3 ? glow : [{ strength: 0, g: 0.95 }, ...glow]);
const WHITE: Rgb = [1, 1, 1];

export function blendMoods(a: Mood, b: Mood, t: number): Mood {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const glowB = lobes(b.sky);
  return {
    sun: {
      elevation: line(a.sun.elevation, b.sun.elevation, t),
      azimuth: line(a.sun.azimuth, b.sun.azimuth, t),
      color: color(a.sun.color, b.sun.color, t),
      intensity: line(a.sun.intensity, b.sun.intensity, t),
      angularRadius: line(a.sun.angularRadius, b.sun.angularRadius, t),
    },
    skylight: color(a.skylight, b.skylight, t),
    sky: {
      saturated: color(a.sky.saturated, b.sky.saturated, t),
      rayleigh: color(a.sky.rayleigh, b.sky.rayleigh, t),
      haze: stops(a.sky.haze, b.sky.haze, t),
      glow: lobes(a.sky).map((lobe, i) => ({ strength: line(lobe.strength, glowB[i]!.strength, t), g: line(lobe.g, glowB[i]!.g, t) })),
      glowColor: color(a.sky.glowColor, b.sky.glowColor, t),
      ember: color(a.sky.ember ?? WHITE, b.sky.ember ?? WHITE, t),
    },
    clouds: {
      coverage: line(a.clouds.coverage, b.clouds.coverage, t),
      opacity: line(a.clouds.opacity, b.clouds.opacity, t),
      color: color(a.clouds.color, b.clouds.color, t),
      shade: line(a.clouds.shade, b.clouds.shade, t),
      band: line(a.clouds.band, b.clouds.band, t),
    },
    haze: { from: line(a.haze.from, b.haze.from, t), half: stops(a.haze.half, b.haze.half, t), max: line(a.haze.max, b.haze.max, t) },
    shafts: line(a.shafts, b.shafts, t),
    look: {
      exposure: stops(a.look.exposure, b.look.exposure, t),
      against: line(a.look.against ?? 0, b.look.against ?? 0, t),
      contrast: line(a.look.contrast, b.look.contrast, t),
      saturation: line(a.look.saturation, b.look.saturation, t),
      shadows: color(a.look.shadows, b.look.shadows, t),
      highlights: color(a.look.highlights, b.look.highlights, t),
    },
    wetness: line(a.wetness, b.wetness, t),
  };
}

/** Klares Licht bei einer Sonnenhöhe, wie am Abend */
function eveningAt(elevation: number): Mood {
  const above = KEYS.findIndex(({ at }) => at >= elevation);
  if (above === 0) return KEYS[0]!.mood;
  if (above < 0) return KEYS.at(-1)!.mood;
  const [a, b] = [KEYS[above - 1]!, KEYS[above]!];
  return blendMoods(a.mood, b.mood, (elevation - a.at) / (b.at - a.at));
}

/** 0 am Tag bis 1 in der Nacht. Danach gehen Laternen und Fenster. */
export const darkness = (elevation: number): number => 1 - smooth(elevation, -5, 1.5);

/** Helligkeit draußen im Verhältnis zur Stimmung `dunst`, für alles, was nicht aus dem Licht der Szene folgt. */
export const outdoorLevel = (mood: Mood): number => {
  const total = ({ sun, sky, skylight }: Mood) => 0.35 * sun.intensity * Math.sin(Math.max(sun.elevation, 8) * (Math.PI / 180)) + 1.3 * sky.saturated[1] * skylight[1];
  return total(mood) / total(MOODS.dunst);
};

function withMorning(mood: Mood, sun: Place): Mood {
  const share = smooth(sun.elevation, MORNING.from, MORNING.full) * (1 - smooth(sun.elevation, MORNING.fades, MORNING.gone));
  if (sun.azimuth > 180 || share <= 0) return mood;
  const { sky, haze } = mood;
  return {
    ...mood,
    sun: { ...mood.sun, color: color(mood.sun.color, MORNING.sun, share * 0.6) },
    sky: { ...sky, ember: color(sky.ember ?? WHITE, MORNING.ember, share), glowColor: color(sky.glowColor, MORNING.sun, share * 0.6) },
    haze: { ...haze, from: line(haze.from, 15, share), half: haze.half * line(1, MORNING.mist, share) },
    wetness: Math.max(mood.wetness, 0.3 * share),
  };
}

/** Lichtstimmung zu einer Zeit in Tagen ab der ersten Mitternacht. */
export function moodAt(days: number, weather: Weather): Mood {
  const sun = sunAt((days % 1) * 24);
  const moon = moonAt(days);
  let mood = withMorning(eveningAt(sun.elevation), sun);
  // Beleuchteter Anteil der Scheibe
  const lit = (1 - Math.cos(moon.phase * 2 * Math.PI)) / 2;
  const moonlight = smooth(moon.elevation, ...MOON_RISE) * smooth(-sun.elevation, -MOON_TAKES_OVER[0], -MOON_TAKES_OVER[1]) * lit ** 1.5;
  // Bei −0,6 Grad ist die Sonne weg, erst danach kommt der Mond. So springt die Richtung nur, wenn nichts scheint.
  const bySun = sun.elevation > -0.6;
  const place = bySun ? sun : moon;
  mood = {
    ...mood,
    sun: {
      elevation: Math.max(place.elevation, LOWEST_LIGHT),
      azimuth: place.azimuth,
      color: bySun ? mood.sun.color : MOON.color,
      intensity: bySun ? mood.sun.intensity * smooth(sun.elevation, -0.6, 1) : MOON.intensity * moonlight,
      angularRadius: bySun ? mood.sun.angularRadius : MOON.radius,
    },
    sky: { ...mood.sky, source: sun },
    night: {
      stars: smooth(-sun.elevation, 5, 14) * (1 - 0.35 * moonlight),
      moon: { ...moon, light: smooth(-sun.elevation, -6, 6) },
    },
  };
  // Der Mond hellt den ganzen Himmel etwas auf.
  if (moonlight > 0) mood = { ...mood, sky: { ...mood.sky, saturated: color(mood.sky.saturated, mood.sky.saturated.map((c) => c + 0.006) as unknown as Rgb, moonlight) } };
  const groundFog = groundFogAt(sun, weather);
  const heat = heatAt(sun, weather);
  const under = cloudOver(mood, weather);
  return { ...under, ...(groundFog > 0 && { groundFog }), ...(heat > 0 && { heat }) };
}

/** Von etwa 10:30 bis 16:30 Uhr ist der Asphalt heiß genug, dass die Luft darüber flimmert. Nässe, Schnee und eine Wolkendecke kühlen ihn, Wind verwirbelt die heiße Schicht. */
export function heatAt({ elevation }: Place, { cover, heavy, fog, rain, snow, wet, white, wind }: Weather): number {
  const dry = Math.max(0, 1 - 1.4 * cover) * (1 - 0.35 * heavy) * (1 - fog) * (1 - Math.min(1, 3 * Math.max(rain, wet))) * (1 - Math.min(1, 3 * Math.max(snow, white)));
  return smooth(elevation, 42, 56) * dry * (1 - 0.6 * smooth(wind, 1.2, 2.5));
}

/** Nach klaren, ruhigen Nächten steigt ab etwa 3 Uhr Nebel aus dem Moos und bleibt, bis ihn die Sonne auflöst. Regen und Wind vertreiben ihn. */
const GROUND_FOG = { rises: -14, full: -4, fades: 9, gone: 21, /** Rest bei der Wetterlage Nebel, zu jeder Zeit */ foggy: 0.7 };

export function groundFogAt({ elevation, azimuth }: Place, { cover, rain, snow, wind, fog }: Weather): number {
  const morning = azimuth < 180 ? smooth(elevation, GROUND_FOG.rises, GROUND_FOG.full) * (1 - smooth(elevation, GROUND_FOG.fades, GROUND_FOG.gone)) : 0;
  const calm = (1 - Math.min(1, 3 * rain)) * (1 - Math.min(1, 2 * snow)) * (1 - smooth(wind, 1.2, 2)) * (1 - 0.6 * cover);
  return Math.max(morning * calm, GROUND_FOG.foggy * fog);
}

const grey = ([r, g, b]: Rgb): number => 0.25 * r + 0.6 * g + 0.15 * b;

/** Wetter über das klare Licht legen: Decke, Dunst, weiches Licht, nasser Boden. */
export function cloudOver(mood: Mood, weather: Weather): Mood {
  const { cover, heavy, fog, rain, snow, wet, pools, storm, flash } = weather;
  if (cover + heavy + fog + rain + snow + wet + pools + flash <= 0) return mood;
  const { sun, sky, look, haze } = mood;
  const level = grey(sky.saturated);
  // Eine Regendecke ist dunkler als eine dünne, und Schnee am Boden hellt sie von unten auf.
  const dim = (line(0.62, 0.3, Math.max(rain, heavy * 0.6)) + 0.12 * snow) * (1 - 0.25 * storm) * (1 - 0.45 * darkness((sky.source ?? sun).elevation));
  const deck: Rgb = [level * dim * 0.93, level * dim, level * dim * 1.1];
  const clear = 1 - cover;
  const veil = Math.max(fog, 0);
  const sunlight = (1 - 0.97 * cover) * (1 - 0.9 * veil);
  // Nebel nimmt dem Himmel jede Zeichnung und liegt als helles Grau über allem.
  const mist = Math.max(veil, 0);
  // Ein Rest der Himmelsfarbe bleibt, damit Morgennebel anders aussieht als der am Mittag.
  const foggy = sky.saturated.map((c, i) => (0.6 * level + 0.4 * c) * [0.6, 0.62, 0.64][i]!) as unknown as Rgb;
  const deckAmount = Math.max(cover * 0.97, mist * 0.95);
  const falling = Math.max(rain * 0.75, snow * 0.9);
  const half = haze.half * (1 - falling) + 260 * falling;
  return {
    ...mood,
    sun: { ...sun, intensity: sun.intensity * sunlight, color: color(sun.color, WHITE, 0.4 * mist), angularRadius: sun.angularRadius * (1 + 2 * Math.max(cover, mist)) },
    skylight: mood.skylight.map((c) => c * (1 + 0.45 * cover + 0.5 * mist) + flash * 10) as unknown as Rgb,
    sky: {
      ...sky,
      glow: sky.glow.map((lobe) => ({ ...lobe, strength: lobe.strength * (0.15 + 0.85 * clear) * (1 - 0.6 * mist) })),
      ...(deckAmount > 0.01 && { deck: { color: color(deck, foggy, mist, line), amount: deckAmount, from: line(line(0.12, -0.05, cover), -0.3, mist), to: line(0.35, 0.08, Math.max(cover, mist)) } }),
    },
    clouds: { ...mood.clouds, opacity: mood.clouds.opacity * (1 - 0.8 * cover) * (1 - mist), band: mood.clouds.band * (1 - cover) * (1 - mist) },
    heavy: {
      coverage: line(0.3, 0.72, Math.max(cover, heavy * 0.7)),
      opacity: 0.85 * Math.max(heavy, cover * 0.6) * (1 - 0.92 * mist),
      color: color(mood.clouds.color, [level * 0.55, level * 0.57, level * 0.62], cover, line),
      shade: line(0.42, 0.72, Math.max(rain, cover * 0.4)) + 0.13 * storm,
      fibre: 0.75,
    },
    haze: {
      from: line(haze.from * (1 - 0.8 * falling), 0, mist),
      half: Math.exp(line(Math.log(half), Math.log(32), mist)),
      max: line(Math.max(haze.max, 0.96 * falling), 1, mist),
    },
    shafts: mood.shafts * clear * (1 - mist),
    look: {
      ...look,
      exposure: look.exposure * (1 + 0.35 * cover * (1 - 0.4 * snow) - 0.16 * mist - 0.22 * rain) * (1 - 0.42 * storm) * (1 - 0.32 * weather.white),
      against: (look.against ?? 0) * clear * (1 - mist),
      saturation: line(look.saturation, 1.02, 0.7 * Math.max(cover, mist)),
      contrast: line(look.contrast, look.contrast - 0.05, mist),
    },
    night: mood.night && { stars: mood.night.stars * clear * (1 - mist), moon: { ...mood.night.moon, light: mood.night.moon.light * Math.max(0, 1 - cover * 1.05) * (1 - mist * 0.95) } },
    wetness: Math.max(mood.wetness, wet),
    pools: Math.max(mood.wetness, pools),
  };
}
