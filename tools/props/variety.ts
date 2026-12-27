/** Abwechslung bei häufigen Gartensachen: Bauart und Farbe je Hof. */
import type { Item } from './plan.ts';
import { Random } from './random.ts';

interface Choice {
  /** Gleicher Name heißt gleicher Wurf, damit Tisch und Stühle zusammenpassen. */
  set?: string;
  /** Jedes Exemplar würfelt für sich, nicht der ganze Hof. */
  each?: boolean;
  models: Record<string, number>;
}

/**
 * Bauarten, die auf der Grundfläche der ersten Platz haben (Test in tests/props.test.ts).
 * Gewählt wird erst nach dem Aufstellen, so bleibt der Ort jedes Gegenstands gleich.
 */
export const VARIANTS: Record<string, Choice> = {
  trampolin: { models: { trampolin: 42, 'trampolin-klein': 26, 'trampolin-offen': 18, 'trampolin-boden': 14 } },
  schaukel: { models: { schaukel: 34, 'schaukel-metall': 28, 'schaukel-nest': 16, spielturm: 22 } },
  sandkasten: { models: { sandkasten: 40, 'sandkasten-stamm': 26, sandmuschel: 14, planschbecken: 20 } },
  rutsche: { models: { rutsche: 45, 'rutsche-welle': 55 } },
  grill: { models: { grill: 50, 'grill-gas': 35, 'grill-stein': 15 } },
  hochbeet: { models: { hochbeet: 60, 'hochbeet-metall': 40 } },
  liege: { models: { liege: 55, 'liege-kunststoff': 45 } },
  regentonne: { models: { regentonne: 50, 'regentonne-blau': 30, 'regentonne-holz': 20 } },
  komposter: { models: { komposter: 60, 'komposter-thermo': 40 } },
  briefkasten: { models: { briefkasten: 40, 'briefkasten-weiss': 32, 'briefkasten-stahl': 28 } },
  gartenbank: { models: { gartenbank: 55, 'gartenbank-guss': 45 } },
  waeschespinne: { models: { waeschespinne: 26, 'waeschespinne-leer': 32, 'waeschespinne-voll': 20, 'waeschespinne-zu': 22 } },
  holzstapel: { each: true, models: { holzstapel: 45, 'holzstapel-plane': 35, 'holzstapel-rund': 20 } },
  fahrrad: { each: true, models: { 'fahrrad-stadt': 32, 'fahrrad-tief': 28, 'fahrrad-berg': 24, 'fahrrad-kind': 16 } },
  kuebel: { each: true, models: { kuebel: 10, 'tontopf-geranie': 26, 'tontopf-hortensie': 22, 'kuebel-fass': 20, 'kuebel-stamm': 22 } },
  'kuebel-grau': { each: true, models: { 'kuebel-grau': 45, 'kuebel-eckig': 55 } },
  gewaechshaus: { models: { gewaechshaus: 45, folientunnel: 30, tomatendach: 25 } },
  tonne: { each: true, models: { tonne: 62, 'tonne-farbig': 28, 'tonne-voll': 10 } },
  'topf-klein': { each: true, models: { 'topf-klein': 25, 'tontopf-geranie': 25, 'tontopf-immergruen': 25, sukkulente: 25 } },
  topfpflanze: { each: true, models: { topfpflanze: 45, 'tontopf-hortensie': 30, 'tontopf-immergruen': 25 } },
  'topfpflanze-hoch': { each: true, models: { 'topfpflanze-hoch': 50, 'kuebel-stamm': 50 } },
  picknicktisch: { models: { picknicktisch: 40, biertisch: 35, stammtisch: 25 } },
  tisch: { set: 'sitzplatz', models: { tisch: 55, 'tisch-holz': 45 } },
  stuhl: { set: 'sitzplatz', models: { stuhl: 55, 'stuhl-holz': 45 } },
  'auto-kompakt': { each: true, models: { 'auto-kompakt': 60, 'auto-alt': 40 } },
  'auto-kombi': { each: true, models: { 'auto-kombi': 42, 'auto-van': 30, 'auto-limousine': 28 } },
  'auto-transporter': { each: true, models: { 'auto-transporter': 55, 'auto-kasten': 45 } },
};

/** Zäune gleicher Höhe und Art, je Grundstück oder Grenze einer */
const FENCES: Record<string, Record<string, number>> = {
  latten: { latten: 36, lattenspitz: 24, lattendunkel: 22, lattenquerhell: 18 },
  lattengrau: { lattengrau: 60, lattenquer: 40 },
  stab: { stab: 45, stabzier: 35, stabzierhell: 20 },
  jaeger: { jaeger: 70, lattenquer: 30 },
  mauerniedrig: { mauerniedrig: 62, mauernatur: 38 },
  sicht: { sicht: 60, sichtplatte: 40 },
};

export function varyFence(style: string, seed: string): string {
  const styles = FENCES[style];
  return styles ? new Random(`zaunart ${seed}`).weighted(styles) : style;
}

const CUSHIONS = ['#9aa57c', '#b9ab8c', '#a65f4a', '#5f7f96', '#8d8f8c', '#c9a94e', '#7c4a50'];
const BICYCLES = ['#2b2f33', '#7a2430', '#5f8087', '#33507a', '#b9bdbb', '#47614c'];
/** Restmüll; Papier, Bio und Garten bekommen ihre Farbe beim Aufstellen. */
const BINS = ['#4a4d4f', '#36393b', '#5a5d5e'];
const TOYS = ['#c2372c', '#2b62a8', '#3f8a3f', '#d9a51e', '#d46a24'];
const CANVAS = ['#cdbb94', '#e0d8c4', '#a8493a', '#5c7a5e', '#5b6f86', '#8d8a82'];

/** Farbe der einfärbbaren Teile. Ohne Eintrag bleibt das Modell, wie es gebaut ist. */
export const PALETTES: Record<string, readonly string[]> = {
  trampolin: ['#2d7d46', '#2b5fa0', '#3a3f42', '#3f8fb5', '#8aa23a'],
  'trampolin-klein': ['#2b5fa0', '#2d7d46', '#d46a24', '#6b4f8c'],
  'trampolin-offen': ['#3d6f9c', '#4b7d55', '#6f7476'],
  'trampolin-boden': ['#4a4f50', '#3c6b45', '#3f6f92'],
  'schaukel-metall': ['#3c6f45', '#a83a2e', '#32639a', '#c9a227'],
  'schaukel-nest': ['#5a5f61', '#3c6f45', '#32639a'],
  spielturm: ['#3f7a48', '#a8402f', '#31619a', '#c98a2a'],
  'sandkasten-stamm': ['#3b6fa0', '#4a7a4c', '#8f9a94'],
  planschbecken: ['#4aa3cf', '#d95f7a', '#e0b13a', '#58ab72'],
  'rutsche-welle': TOYS,
  traktor: ['#2f6a35', '#9a2a20', '#2f6a35', '#3b6a94', '#a33a22'],
  'grill-gas': ['#2a2d2f', '#b4b8b8', '#7c241d'],
  'hochbeet-metall': ['#8f9a94', '#4b5452', '#7c8a78', '#8b6a52'],
  'stuhl-holz': CUSHIONS,
  'gartenbank-guss': ['#a5794c', '#7d6248', '#6f8272', '#a19a8c'],
  schirm: CANVAS,
  'schirm-zu': CANVAS,
  'briefkasten-weiss': ['#e2e2dc', '#4a4f52', '#7a2a24', '#3d5a46', '#d8c26a'],
  tonne: BINS,
  'tonne-farbig': BINS,
  'tonne-voll': BINS,
  'tonne-gross': BINS,
  siloballen: ['#dfe3dc', '#dfe3dc', '#a9c49a', '#2b2d2e'],
  'waeschespinne-zu': ['#5d7a66', '#8a9296', '#4e6683'],
  'holzstapel-plane': ['#3f6b45', '#3c638f', '#7d8285', '#6b5a44'],
  'fahrrad-stadt': BICYCLES,
  'fahrrad-tief': BICYCLES,
  'fahrrad-berg': ['#26292c', '#b03a28', '#3c6fa5', '#7f9a2e', '#c4c8c8'],
  'fahrrad-kind': ['#c23f6b', '#3f86c2', '#d2542a', '#4f9a5b'],
  'kuebel-stamm': ['#a9674a', '#8f9490', '#d6d2c6', '#45606f'],
  biertisch: ['#b87a3c', '#a86a34', '#9c8a70'],
  pool: ['#5f8fb0', '#8f8a80', '#4a7fa8', '#7d9aa0'],
  'pool-blass': ['#5f8fb0'],
  'schirm-gross': ['#ddd6c2', '#e4dfd0', '#cbb896'],
  pavillon: ['#8c8f90', '#a9a18f', '#7f8a83'],
  sonnensegel: ['#d9c9ab'],
  pritschenlaster: ['#7d8a82'],
  pritschenhaenger: ['#7d8a82'],
  kleinlaster: ['#8f9698', '#7d95a5'],
  kofferlaster: ['#e2e2dc'],
  radlader: ['#d9a62b', '#d07a2a'],
  stahltank: ['#8296a3'],
  grosskasten: ['#e0e0da', '#8fa3ad', '#6f7577'],
  geraetehaus: ['#7d8486', '#8d9a8c'],
  hoflader: ['#5f7685', '#c9a227', '#a8432f'],
};

/** Gibt einem Gegenstand ohne Farbe eine aus seiner Palette. Gleicher `seed` heißt gleiche Farbe. */
export function paint(item: Item, seed: string): Item {
  const palette = PALETTES[item.model];
  return palette && !item.color ? { ...item, color: new Random(`farbe ${seed}`).pick(palette) } : item;
}

/** Tauscht die Bauart je Hof und färbt sie ein. */
export function vary(item: Item, yard: string): Item {
  const choice = VARIANTS[item.model];
  const seed = `${yard} ${choice?.set ?? item.model}${choice?.each ? ` ${item.x} ${item.z}` : ''}`;
  return paint(choice ? { ...item, model: new Random(`bauart ${seed}`).weighted(choice.models) } : item, seed);
}
