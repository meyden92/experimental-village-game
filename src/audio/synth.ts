/** Berechnete Klänge. Reine Funktionen auf Zahlenreihen, damit sie sich ohne Browser prüfen lassen. */
import type { Footing } from '../world/terrain.ts';

const TAU = Math.PI * 2;

/** Fester Zufall: gleiche Zahl, gleiche Folge. Werte von 0 bis 1. */
export function random(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Burst {
  /** Beginn, Anstieg und Abklingzeit (auf 1/e) in Sekunden */
  at?: number;
  attack: number;
  decay: number;
  gain: number;
}

type Filter = 'low' | 'band' | 'high';

/** Gefiltertes Rauschen mit Hüllkurve, addiert auf `out`. */
function noise(out: Float32Array, rate: number, rnd: () => number, filter: Filter, hz: number, q: number, b: Burst): void {
  // Zustandsvariablenfilter (TPT), bleibt auch bei hohen Frequenzen stabil.
  const g = Math.tan((Math.PI * Math.min(hz, rate * 0.45)) / rate);
  const k = 1 / q;
  const a = 1 / (1 + g * (g + k));
  let low = 0;
  let band = 0;
  const start = Math.round((b.at ?? 0) * rate);
  const end = Math.min(out.length, start + Math.ceil((b.attack + b.decay * 7) * rate));
  for (let i = Math.max(0, start); i < end; i++) {
    const v3 = rnd() * 2 - 1 - low;
    const v1 = a * band + g * a * v3;
    const v2 = low + g * v1;
    const input = v3 + low;
    band = 2 * v1 - band;
    low = 2 * v2 - low;
    const value = filter === 'low' ? v2 : filter === 'band' ? v1 * k : input - k * v1 - v2;
    out[i]! += value * envelope((i - start) / rate, b) * b.gain;
  }
}

function envelope(t: number, { attack, decay }: Burst): number {
  return t < attack ? t / attack : Math.exp((attack - t) / decay);
}

function tone(out: Float32Array, rate: number, from: number, to: number, b: Burst): void {
  const start = Math.round((b.at ?? 0) * rate);
  const length = Math.ceil((b.attack + b.decay * 7) * rate);
  let phase = 0;
  for (let i = 0; i < length && start + i < out.length; i++) {
    phase += (TAU * (from + ((to - from) * i) / length)) / rate;
    out[start + i]! += Math.sin(phase) * envelope(i / rate, b) * b.gain;
  }
}

/** Blendet das Ende aus, damit kein Knacken bleibt. */
function finish(out: Float32Array, rate: number): Float32Array<ArrayBuffer> {
  const fade = Math.min(out.length, Math.round(0.008 * rate));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i]! *= i / fade;
  return out as Float32Array<ArrayBuffer>;
}

const seconds = (rate: number, s: number) => new Float32Array(Math.ceil(rate * s));

/**
 * Eine Pfote setzt auf. Der weiche Ballen klingt überall gleich dumpf, der Belag gibt
 * den Rest dazu: Splitter im Kies, Halme im Gras, Eigentöne in Holz, Ziegel und Blech.
 */
export function pawStep(footing: Footing, seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 7919 + 13);
  const vary = (value: number, share = 0.15) => value * (1 + (rnd() * 2 - 1) * share);
  const out = seconds(rate, footing === 'metal' ? 0.5 : 0.24);
  const pad = (gain: number, hz = 190) =>
    noise(out, rate, rnd, 'low', vary(hz), 0.8, { attack: 0.004, decay: vary(0.018), gain });
  const claw = (gain: number, hz: number) =>
    noise(out, rate, rnd, 'band', vary(hz), 3, { at: 0.004 + rnd() * 0.012, attack: 0.0005, decay: 0.003, gain });
  const ring = (partials: [hz: number, decay: number, gain: number][]) => {
    const shift = vary(1, 0.05);
    for (const [hz, decay, gain] of partials) tone(out, rate, hz * shift, hz * shift, { attack: 0.001, decay, gain: vary(gain, 0.3) });
  };

  switch (footing) {
    case 'asphalt':
      pad(0.8);
      noise(out, rate, rnd, 'band', vary(2600), 0.7, { attack: 0.002, decay: 0.009, gain: 0.16 });
      claw(0.12, 5200);
      break;
    case 'stone':
      pad(0.8, 220);
      noise(out, rate, rnd, 'band', vary(1900), 0.8, { attack: 0.0015, decay: 0.008, gain: 0.18 });
      claw(0.2, 4300);
      break;
    case 'gravel': {
      pad(0.55);
      const stones = 11 + Math.floor(rnd() * 9);
      for (let i = 0; i < stones; i++) {
        // Die meisten Steinchen rutschen gleich beim Aufsetzen, ein paar rollen nach.
        noise(out, rate, rnd, 'band', 1500 + rnd() * 5200, 2.5 + rnd() * 4, {
          at: 0.002 + rnd() ** 2 * 0.12,
          attack: 0.0006,
          decay: 0.002 + rnd() * 0.006,
          gain: 0.12 + rnd() ** 2 * 0.6,
        });
      }
      noise(out, rate, rnd, 'high', 2500, 0.7, { attack: 0.012, decay: 0.03, gain: 0.05 });
      break;
    }
    case 'soil':
      pad(1, 130);
      noise(out, rate, rnd, 'band', vary(620), 0.6, { attack: 0.006, decay: 0.02, gain: 0.16 });
      break;
    case 'grass': {
      pad(0.4, 140);
      const blades = 4 + Math.floor(rnd() * 3);
      for (let i = 0; i < blades; i++) {
        noise(out, rate, rnd, 'band', 2600 + rnd() * 4200, 0.8, {
          at: rnd() * 0.07,
          attack: 0.012 + rnd() * 0.02,
          decay: 0.012 + rnd() * 0.022,
          gain: 0.05 + rnd() * 0.08,
        });
      }
      break;
    }
    case 'water': {
      noise(out, rate, rnd, 'band', vary(1300), 0.7, { attack: 0.006, decay: 0.035, gain: 0.5 });
      const drops = 3 + Math.floor(rnd() * 3);
      for (let i = 0; i < drops; i++) {
        const hz = 500 + rnd() * 900;
        tone(out, rate, hz, hz * (1.4 + rnd() * 0.6), { at: 0.02 + rnd() * 0.09, attack: 0.002, decay: 0.009, gain: 0.1 + rnd() * 0.14 });
      }
      break;
    }
    case 'wood':
      pad(0.7, 240);
      ring([[196, 0.034, 0.34], [331, 0.024, 0.2], [548, 0.014, 0.1]]);
      claw(0.16, 3100);
      break;
    case 'tile':
      pad(0.6, 260);
      ring([[840, 0.012, 0.12], [1690, 0.009, 0.08], [2730, 0.006, 0.05]]);
      claw(0.24, 4800);
      break;
    case 'metal':
      pad(0.75, 170);
      ring([[142, 0.07, 0.3], [387, 0.05, 0.1], [913, 0.035, 0.04], [2140, 0.02, 0.018]]);
      claw(0.12, 5600);
      break;
  }
  return finish(out, rate);
}

/** Krallen an Rinde oder Holz: ein kurzer Zug aus vielen feinen Rissen. */
export function clawScratch(seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 6151 + 5);
  const out = seconds(rate, 0.22);
  for (let i = 0; i < 26; i++) {
    const at = (i / 26) * 0.12 + rnd() * 0.006;
    noise(out, rate, rnd, 'band', 1800 + rnd() * 2600, 2.2, { at, attack: 0.0008, decay: 0.003 + rnd() * 0.003, gain: 0.16 + rnd() * 0.3 });
  }
  noise(out, rate, rnd, 'low', 260, 0.8, { attack: 0.003, decay: 0.014, gain: 0.4 });
  return finish(out, rate);
}

/** Fell streicht an Holz oder Putz entlang: zwei weiche, dumpfe Züge. */
export function furBrush(seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 2777 + 13);
  const out = seconds(rate, 1.3);
  for (const at of [0, 0.42 + rnd() * 0.1]) {
    noise(out, rate, rnd, 'band', 700 + rnd() * 300, 0.6, { at, attack: 0.16, decay: 0.13, gain: 0.4 });
    noise(out, rate, rnd, 'band', 2600 + rnd() * 600, 0.7, { at: at + 0.04, attack: 0.12, decay: 0.09, gain: 0.12 });
  }
  return finish(out, rate);
}

/** Rosa Rauschen, das ohne hörbare Naht endlos läuft. Grundlage für Wind und Laub. */
export function windNoise(seed: number, rate: number, length: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed);
  const overlap = Math.round(rate * 0.5);
  const count = Math.round(rate * length);
  const raw = new Float32Array(count + overlap);
  let [b0, b1, b2] = [0, 0, 0];
  for (let i = 0; i < raw.length; i++) {
    const white = rnd() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    raw[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
  }
  return seamless(raw, overlap);
}

/** Blendet das Ende in den Anfang, damit der Klang endlos laufen kann. Er wird um die Überblendung kürzer. */
export function seamless(raw: Float32Array, overlap: number): Float32Array<ArrayBuffer> {
  const count = raw.length - overlap;
  const out = raw.slice(0, count) as Float32Array<ArrayBuffer>;
  for (let i = 0; i < overlap; i++) {
    const t = (i / overlap) * (Math.PI / 2);
    out[i] = raw[i]! * Math.sin(t) + raw[count + i]! * Math.cos(t);
  }
  return out;
}

/** Eine Maus huscht durch Halme: ein paar leise, trockene Knister kurz hintereinander. */
export function rustle(seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 4513 + 29);
  const out = seconds(rate, 0.55);
  const count = 9 + Math.floor(rnd() * 7);
  for (let i = 0; i < count; i++) {
    noise(out, rate, rnd, 'band', 3200 + rnd() * 4800, 0.9, {
      at: (i / count) * 0.4 + rnd() * 0.03, attack: 0.004 + rnd() * 0.012, decay: 0.006 + rnd() * 0.014, gain: 0.1 + rnd() ** 2 * 0.3,
    });
  }
  return finish(out, rate);
}

/** Kurzer Schreckruf einer Feldmaus: zwei bis drei hohe, heisere Piepser. */
export function squeak(seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 3571 + 41);
  const out = seconds(rate, 0.4);
  const count = 2 + Math.floor(rnd() * 2);
  for (let i = 0; i < count; i++) {
    const at = i * (0.085 + rnd() * 0.03);
    const hz = 5200 + rnd() * 1300;
    const b = { at, attack: 0.006, decay: 0.014, gain: 0.3 * (1 - i * 0.2) };
    tone(out, rate, hz * 0.86, hz * 1.12, b);
    tone(out, rate, hz * 1.72, hz * 2.24, { ...b, gain: b.gain * 0.22 });
    noise(out, rate, rnd, 'band', hz, 5, { ...b, gain: b.gain * 0.5 });
  }
  return finish(out, rate);
}

/** Flügelschlag beim Auffliegen: schnelle, weiche Luftstöße, die sich entfernen. `beat` in Schlägen je Sekunde */
export function whirr(seed: number, rate: number, beat: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 2741 + 17);
  const out = seconds(rate, 0.95);
  const count = Math.floor(0.8 * beat);
  for (let i = 0; i < count; i++) {
    const at = i / beat + rnd() * 0.006;
    const fade = (1 - i / count) ** 1.3;
    const width = 0.32 / beat;
    noise(out, rate, rnd, 'band', (beat > 12 ? 1500 : 850) * (0.85 + rnd() * 0.3), 0.7, { at, attack: width, decay: width * 0.8, gain: 0.55 * fade });
    noise(out, rate, rnd, 'high', 3800, 0.7, { at, attack: width * 0.6, decay: width * 0.5, gain: 0.09 * fade });
  }
  return finish(out, rate);
}

/** Zetern der Amsel beim Auffliegen: eine hastige, abfallende Reihe scharfer Pfiffe */
export function blackbirdAlarm(seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 5227 + 3);
  const out = seconds(rate, 1.9);
  const count = 11 + Math.floor(rnd() * 5);
  let at = 0;
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const hz = (3500 - 1100 * t) * (0.96 + rnd() * 0.08);
    const b = { at, attack: 0.007, decay: 0.017, gain: 0.34 * Math.min(1, 0.4 + i * 0.25) * (1 - t * 0.6) };
    tone(out, rate, hz * 1.18, hz * 0.8, b);
    tone(out, rate, hz * 2.36, hz * 1.6, { ...b, gain: b.gain * 0.2 });
    noise(out, rate, rnd, 'band', hz, 6, { ...b, gain: b.gain * 0.35 });
    at += 0.075 + 0.05 * t + rnd() * 0.012;
  }
  return finish(out, rate);
}

/** Tixen der Amsel und Schnärren der Sperlinge, wenn sie eine Katze entdecken: kurze, harte Laute */
export function scold(seed: number, rate: number, hz: number, count: number, gap: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 1987 + 71);
  const out = seconds(rate, count * gap * 1.2 + 0.15);
  for (let i = 0; i < count; i++) {
    const b = { at: i * gap * (0.95 + rnd() * 0.15), attack: 0.002, decay: 0.008, gain: 0.3 };
    const f = hz * (0.95 + rnd() * 0.1);
    tone(out, rate, f * 1.25, f * 0.8, b);
    noise(out, rate, rnd, 'band', f, 3, { ...b, gain: 0.4 });
  }
  return finish(out, rate);
}

/** Regen als dichtes Prasseln: feines Rauschen, dazu einzelne Tropfen, die auf Blätter und Pflaster schlagen. Läuft endlos. */
export function rainfall(seed: number, rate: number, length: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 733 + 5);
  const overlap = Math.round(rate * 0.5);
  const raw = new Float32Array(Math.round(rate * length) + overlap);
  let [low, before] = [0, 0];
  for (let i = 0; i < raw.length; i++) {
    const white = rnd() * 2 - 1;
    low += (white - low) * 0.42;
    raw[i] = (low - before * 0.6) * 0.16;
    before = low;
  }
  for (let n = 0; n < length * 420; n++) {
    const start = Math.floor(rnd() * raw.length);
    const pitch = 1400 + rnd() * 5200;
    const loud = 0.05 + 0.22 * rnd() ** 5;
    const count = Math.min(raw.length - start, Math.round(rate * (0.004 + rnd() * 0.012)));
    for (let i = 0; i < count; i++) raw[start + i]! += Math.sin((2 * Math.PI * pitch * i) / rate) * loud * (1 - i / count) ** 3;
  }
  return seamless(raw, overlap);
}

/** Zwei Feldgrillen durcheinander: kurze Reihen aus drei bis vier hellen Stößen, mit Pausen dazwischen. Läuft endlos. */
export function crickets(seed: number, rate: number, length: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 389 + 17);
  const overlap = Math.round(rate * 0.5);
  const raw = new Float32Array(Math.round(rate * length) + overlap);
  for (const [pitch, loud, every] of [[4350 + rnd() * 250, 0.3, 0.42], [4720 + rnd() * 300, 0.12, 0.47]] as const) {
    for (let t = rnd() * every; t < length; t += every * (0.94 + rnd() * 0.12)) {
      if (Math.sin(t * 0.9 + seed) > 0.86) continue;
      const pulses = rnd() < 0.7 ? 3 : 4;
      for (let p = 0; p < pulses; p++) {
        const start = Math.round((t + p * 0.034) * rate);
        const count = Math.round(rate * 0.019);
        for (let i = 0; i < count && start + i < raw.length; i++) {
          raw[start + i]! += Math.sin((2 * Math.PI * pitch * i) / rate) * Math.sin((Math.PI * i) / count) ** 1.5 * loud * (0.7 + 0.1 * p);
        }
      }
    }
  }
  return seamless(raw, overlap);
}

/** Donner: `far` von 0 (Krachen über dem Dorf) bis 1 (langes Grollen am Horizont) */
export function thunder(seed: number, rate: number, far: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 977 + 41);
  const length = 4 + far * 5;
  const out = seconds(rate, length);
  const rolls = Array.from({ length: 5 + Math.round(far * 4) }, (_, i) => ({ at: i === 0 ? 0.02 : rnd() ** 1.3 * length * 0.62, loud: i === 0 ? 1 : 0.25 + rnd() * 0.6, long: 0.25 + rnd() * (0.6 + far) }));
  let [a, b, c] = [0, 0, 0];
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    let level = 0;
    for (const { at, loud, long } of rolls) if (t > at) level += loud * Math.min(1, (t - at) / (0.02 + far * 0.25)) * Math.exp(-(t - at) / long);
    const white = rnd() * 2 - 1;
    a += (white - a) * 0.012;
    b += (a - b) * 0.03;
    c += (white - c) * (0.5 * Math.exp(-t * 7) + 0.03);
    out[i] = (b * 15 + a * 2.2 + c * (1 - far) ** 2 * 0.75) * level * Math.min(1, (length - t) / 1.2);
  }
  const loudest = out.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  return out.map((v) => (v / loudest) * 0.85) as Float32Array<ArrayBuffer>;
}

/** Zündungen je Sekunde im Klang von `motor` */
export const FIRING = 30;

/** Laufender Vierzylinder mit `FIRING` Zündungen je Sekunde, endlos. `rough`: 0 ruhig bis 1 nagelnder Diesel */
export function motor(seed: number, rate: number, length: number, rough: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 911 + 17);
  const overlap = Math.round(rate * 0.25);
  const raw = new Float32Array(Math.round(rate * length) + overlap);
  const period = 1 / FIRING;
  // Jeder Zylinder klingt etwas anders, sonst brummte es wie ein Netzteil.
  const cylinders = Array.from({ length: 4 }, () => ({ gain: 0.8 + rnd() * 0.4, hz: 0.94 + rnd() * 0.12, late: (rnd() - 0.5) * period * 0.06 }));
  for (let i = 0; i * period < raw.length / rate; i++) {
    const { gain, hz, late } = cylinders[i % 4]!;
    const b = { at: Math.max(0, i * period + late + (rnd() - 0.5) * period * 0.03), attack: 0.002, decay: 0.011, gain: gain * (0.92 + rnd() * 0.16) };
    tone(raw, rate, 96 * hz, 62 * hz, { ...b, gain: b.gain * 0.3 });
    tone(raw, rate, 190 * hz, 150 * hz, { ...b, decay: 0.006, gain: b.gain * 0.13 });
    noise(raw, rate, rnd, 'band', 420 * hz, 1.2, { ...b, decay: 0.007, gain: b.gain * 0.16 });
    noise(raw, rate, rnd, 'band', 1900 * hz, 1.6, { ...b, attack: 0.0006, decay: 0.0025, gain: b.gain * (0.03 + rough * 0.13) });
  }
  return seamless(raw, overlap);
}

/** Autohupe: zwei Töne im Abstand einer kleinen Terz */
export function horn(rate: number, length: number): Float32Array<ArrayBuffer> {
  const out = seconds(rate, length + 0.08);
  for (const hz of [415, 494]) {
    for (let k = 1; k <= 14; k++) {
      // Das Horn verstärkt um 2 kHz.
      const gain = (0.075 / k ** 0.55) * (0.35 + Math.exp(-(((hz * k - 2100) / 1300) ** 2)));
      for (let i = 0; i < out.length; i++) {
        const t = i / rate;
        const shape = Math.min(t / 0.012, 1) * Math.min(Math.max((length + 0.05 - t) / 0.05, 0), 1);
        out[i]! += Math.sin(TAU * hz * k * t + k) * gain * shape;
      }
    }
  }
  return finish(out, rate);
}

/** Woraus ein Gegenstand ist, soweit man es hört. `erde` und `ding` klingen kaum. */
export type Rattle = 'ton' | 'porzellan' | 'glas' | 'stein' | 'holz' | 'blech' | 'kunststoff' | 'essen' | 'ding';

/** Eigentöne (Hz), Ausklang (s), Anteil. Gemessen an Aufnahmen solcher Dinge klingen sie nie ganz rein. */
const PARTIALS: Record<Rattle, readonly (readonly [hz: number, decay: number, gain: number])[]> = {
  ton: [[610, 0.03, 0.34], [1130, 0.022, 0.2], [1870, 0.014, 0.12], [2960, 0.008, 0.07]],
  porzellan: [[1720, 0.075, 0.26], [3350, 0.05, 0.2], [5280, 0.03, 0.12], [7900, 0.016, 0.06]],
  glas: [[1290, 0.09, 0.26], [2840, 0.07, 0.18], [4630, 0.045, 0.12], [7150, 0.02, 0.06]],
  stein: [[430, 0.016, 0.26], [910, 0.011, 0.14], [2100, 0.006, 0.08]],
  holz: [[205, 0.032, 0.42], [365, 0.024, 0.26], [690, 0.014, 0.14]],
  blech: [[265, 0.13, 0.26], [610, 0.16, 0.2], [1240, 0.13, 0.14], [2380, 0.09, 0.1], [3910, 0.05, 0.05]],
  kunststoff: [[240, 0.026, 0.34], [470, 0.018, 0.16]],
  essen: [[120, 0.02, 0.2]],
  ding: [[4100, 0.05, 0.1], [6400, 0.035, 0.07]],
};

/** Etwas schlägt auf: ein dumpfer Stoß, dazu die Eigentöne des Materials */
export function knock(stuff: Rattle, seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 6367 + stuff.length * 97 + 11);
  const out = seconds(rate, stuff === 'blech' ? 1 : 0.6);
  const soft = stuff === 'essen' || stuff === 'ding';
  noise(out, rate, rnd, 'low', 230 + rnd() * 80, 0.8, { attack: 0.0015, decay: 0.016, gain: soft ? 0.25 : 0.75 });
  noise(out, rate, rnd, 'band', 2300 + rnd() * 1200, 0.8, { attack: 0.0006, decay: 0.005, gain: soft ? 0.05 : 0.24 });
  const shift = 0.93 + rnd() * 0.14;
  for (const [hz, decay, gain] of PARTIALS[stuff]) {
    const f = hz * shift * (0.985 + rnd() * 0.03);
    tone(out, rate, f, f * 0.997, { attack: 0.0008, decay: decay * (0.8 + rnd() * 0.4), gain: gain * (0.7 + rnd() * 0.6) });
  }
  return finish(out, rate);
}

/** Etwas zerspringt: ein harter Bruch, dann fallen und rutschen die Scherben nach. */
export function smash(stuff: 'ton' | 'porzellan' | 'glas', seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 7549 + stuff.length * 31 + 3);
  const out = seconds(rate, 1.3);
  const bright = stuff === 'ton' ? 1 : stuff === 'porzellan' ? 1.7 : 2;
  noise(out, rate, rnd, 'low', 300, 0.8, { attack: 0.001, decay: 0.028, gain: stuff === 'ton' ? 1 : 0.5 });
  noise(out, rate, rnd, 'band', 1900 * bright, 0.7, { attack: 0.0006, decay: 0.022, gain: 0.7 });
  noise(out, rate, rnd, 'high', 4200, 0.7, { attack: 0.0006, decay: 0.012, gain: 0.3 });
  const pieces = 15 + Math.floor(rnd() * 8);
  for (let i = 0; i < pieces; i++) {
    const at = 0.012 + rnd() ** 1.8 * 0.75;
    const fade = (1 - at) ** 1.4;
    const size = 0.75 + rnd() * 1.1;
    noise(out, rate, rnd, 'band', 2600 * bright * size ** -0.5, 2, { at, attack: 0.0005, decay: 0.004, gain: 0.32 * fade });
    for (const [hz, decay, gain] of PARTIALS[stuff]) {
      const f = hz * size * 1.35;
      if (f < rate * 0.42) tone(out, rate, f, f * 0.996, { at, attack: 0.0006, decay: decay * 0.7, gain: gain * fade * (0.25 + rnd() * 0.45) });
    }
  }
  return finish(out, rate);
}

/** Ein Biss: feuchtes, kurzes Knacken */
export function munch(seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 3343 + 57);
  const out = seconds(rate, 0.3);
  for (let i = 0; i < 9; i++) {
    noise(out, rate, rnd, 'band', 900 + rnd() * 2100, 1.4, { at: rnd() * 0.12, attack: 0.002, decay: 0.005 + rnd() * 0.008, gain: 0.12 + rnd() * 0.25 });
  }
  noise(out, rate, rnd, 'low', 420, 0.9, { at: 0.02, attack: 0.02, decay: 0.03, gain: 0.35 });
  return finish(out, rate);
}

/** Etwas Kleines, Glänzendes klimpert im Maul. */
export function jingle(seed: number, rate: number): Float32Array<ArrayBuffer> {
  const rnd = random(seed * 9173 + 7);
  const out = seconds(rate, 1.1);
  for (let i = 0; i < 4; i++) {
    const at = i * 0.07 + rnd() * 0.03;
    const base = 3350 * (0.97 + rnd() * 0.06);
    for (const [ratio, gain] of [[1, 0.2], [1.51, 0.13], [2.02, 0.08]] as const) tone(out, rate, base * ratio, base * ratio, { at, attack: 0.001, decay: 0.16 / ratio, gain: gain * 0.75 ** i });
  }
  return finish(out, rate);
}

/** Leiser Zweiklang, wenn eine Aufgabe geschafft ist: gezupfte Saite, erst Grundton, dann Quarte oder Oktave */
export function chime(big: boolean, rate: number): Float32Array<ArrayBuffer> {
  const out = seconds(rate, big ? 3 : 1.8);
  const notes = big ? [293.7, 392, 493.9, 587.3] : [392, 523.3];
  for (const [i, hz] of notes.entries()) {
    const at = i * (big ? 0.15 : 0.11);
    for (let k = 1; k <= 5; k++) tone(out, rate, hz * k * (1 + 0.0006 * k * k), hz * k, { at, attack: 0.003, decay: (big ? 0.55 : 0.34) / k ** 0.8, gain: 0.15 / k ** 1.4 });
  }
  return finish(out, rate);
}
