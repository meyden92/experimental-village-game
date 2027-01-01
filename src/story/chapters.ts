/** Kapitel, Aufgaben und Gedanken der Katze. Orte der Fundstücke stehen in data/unfug.json, Szenen in scenes.ts. */
import { EXTRAS } from '../props/loose.ts';
import type { VitalsEvent } from '../cat/vitals.ts';
import { HOME } from '../home/index.ts';
import { NEST } from '../hunt/index.ts';
import type { Chapter, Goal, Job, StoryEvent, Task } from './tale.ts';

const goalOf = (id: string, label: string): Goal => {
  const extra = EXTRAS.find((e) => e.id === id);
  if (!extra) throw new Error(`data/unfug.json kennt "${id}" nicht`);
  return { x: extra.x, z: extra.z, label, y: (extra.y ?? 0) + 0.3 };
};
const found = (id: string) => (event: StoryEvent) => event.type === 'find' && event.id === id;
const arrived = (id: string) => (event: StoryEvent) => event.type === 'arrive' && event.task === id;

/** Fundstück an einem Wahrzeichen */
const loot = (id: string, text: string, label: string, end: string): Task => ({ id: `hol-${id}`, text, find: id, counts: found(id), goal: goalOf(id, label), end });

/** Stamm des Maibaums */
export const MAYPOLE = { x: -71.4, z: -130 };

export const CHAPTERS: readonly Chapter[] = [
  {
    id: 'napf', number: 1, title: 'Der leere Napf',
    tasks: [
      {
        id: 'klauen', text: 'Klau dir etwas vom gedeckten Gartentisch', before: 'anfang', goal: { x: HOME.table[0], z: HOME.table[1], label: 'Gartentisch', y: 1 },
        counts: (e) => e.type === 'grab', start: 'Irgendwo riecht es nach Wurst.', end: 'Meins.',
      },
      {
        id: 'fressen', text: 'Friss deine Beute', counts: (e) => e.type === 'eat',
        end: 'Geklaut schmeckt es am besten.',
      },
      {
        id: 'umwerfen', text: 'Wirf drei Dinge um', count: 3, goal: { x: HOME.pots[0], z: HOME.pots[1], label: 'Töpfe', y: 0.6 },
        counts: (e) => e.type === 'topple', start: 'Satt. Und jetzt? Da drüben stehen Töpfe. Die stehen mir zu gerade.',
        each: ['Ups.', 'Der stand schon schief.'], end: 'Das war der Wind.', after: 'feder',
      },
      {
        id: 'feder', text: 'Schnupper an der Feder bei deinem Napf', goal: goalOf('feder-1', 'Feder'), find: 'feder-1', counts: found('feder-1'),
        start: 'Moment. Mein Glöckchen ist weg.', end: 'Schwarz, weiß, schillert blau. Eine Elster.',
      },
      {
        id: 'spur', text: 'Folge der Spur der Elster', goal: goalOf('feder-2', 'Spur'), find: 'feder-2', counts: found('feder-2'), end: 'Noch eine. Sie ist hier entlang geflogen.',
      },
      {
        id: 'loeffel', text: 'Sieh nach, was da glänzt', goal: goalOf('loeffel-1', 'Glitzern'), find: 'loeffel-1', counts: found('loeffel-1'),
        end: 'Ein Löffel. Sie nimmt alles, was glänzt. Und verliert die Hälfte.', after: 'dorf',
      },
    ],
  },
  {
    id: 'beute', number: 2, title: 'Alles, was glänzt', free: true,
    tasks: [
      loot('schluessel', 'Such am Maibaum', 'Maibaum', 'Ein Schlüssel. Jemand steht jetzt vor seiner Tür.'),
      loot('murmel', 'Such an der Schule', 'Schule', 'Eine Murmel. Rollt gut. Behalte ich.'),
      loot('kronkorken', 'Such am Sportplatz', 'Sportplatz', 'Ein Kronkorken. Riecht nach Samstag.'),
      loot('muenze', 'Such an der Christuskirche', 'Christuskirche', 'Eine Münze. Kann man nicht fressen.'),
      loot('ring', 'Such am Rathaus', 'Rathaus', 'Ein Ring. Da sucht bestimmt einer.'),
      loot('silberloeffel', 'Such an St. Ludwig', 'St. Ludwig', 'Noch ein Löffel. Das Glöckchen fehlt immer noch.'),
    ],
  },
  {
    id: 'nest', number: 3, title: 'Das Nest',
    tasks: [
      {
        id: 'maibaum', text: 'Klettere auf den Maibaum, bis zum Nest', before: 'nest', goal: { ...MAYPOLE, label: 'Maibaum', y: 2 },
        within: { reach: 2.2, above: 9.6 }, counts: arrived('maibaum'),
        start: 'Der höchste Kratzbaum im Dorf.', after: 'gloeckchen',
      },
      {
        id: 'heim', text: 'Bring das Glöckchen nach Hause', goal: { ...NEST, label: 'Napf', y: 0.3 }, within: { reach: 1.6 }, counts: arrived('heim'),
        start: 'Runter geht es schneller.', after: 'ende',
      },
    ],
  },
];

const GNOMES = ['gartenzwerg'];
const DISHES = ['tasse', 'teller', 'krug', 'bierflasche'];

/** Nebenbei, überall im Dorf. Im Bild steht immer die, die am weitesten ist. */
export const JOBS: readonly Job[] = [
  { id: 'maeuse', text: 'Bring drei Mäuse heim', count: 3, counts: (e) => e.type === 'mouse', end: 'Drei Mäuse. Bitte, gern geschehen.' },
  { id: 'geschirr', text: 'Schubs zehn Dinge von Tischen', count: 10, counts: (e) => e.type === 'topple' && !!e.high, end: 'Ein Tisch ist erst schön, wenn er leer ist.' },
  { id: 'scherben', text: 'Zerbrich zehn Blumentöpfe', count: 10, counts: (e) => e.type === 'break' && !DISHES.includes(e.model), end: 'Zehn Töpfe. Die Erde ist jetzt auch viel lockerer.' },
  { id: 'buffet', text: 'Friss dich durch acht Gärten', count: 8, counts: (e) => e.type === 'eat', end: 'Acht Portionen. Der Napf kann mir gestohlen bleiben.' },
  { id: 'zwerge', text: 'Wirf fünf Gartenzwerge um', count: 5, counts: (e) => e.type === 'topple' && GNOMES.includes(e.model), end: 'Sie haben mich immer so angeschaut.' },
  { id: 'tore', text: 'Schieß drei Tore', count: 3, counts: (e) => e.type === 'goal', end: 'Drei zu null für mich.' },
  { id: 'aussicht', text: 'Schlaf an drei Plätzen mit Aussicht', count: 3, counts: (e) => e.type === 'rest' && e.cosy === 'high', end: 'Von oben ist das ganze Dorf meins.' },
  { id: 'sonne', text: 'Finde fünf Lieblingsplätze', count: 5, counts: (e) => e.type === 'rest', end: 'Fünf Plätze. Montag bis Freitag.' },
  { id: 'revier', text: 'Markiere zwanzig Pfosten und Bäume', count: 20, counts: (e) => e.type === 'mark', end: 'Riecht nach mir. Riecht gut.' },
  { id: 'jagd', text: 'Bring zehn weitere Mäuse heim', count: 13, counts: (e) => e.type === 'mouse', end: 'Dreizehn Mäuse. Ich sollte Miete verlangen.' },
];

/** Gedanken zu Ausdauer und Hunger */
export const BODY: Readonly<Record<VitalsEvent, string>> = {
  tired: 'Puh. Erst mal verschnaufen.',
  hungry: 'Mein Magen knurrt. Im Gras rascheln Mäuse, und auf manchem Gartentisch liegt Wurst.',
  starving: 'Ohne etwas im Bauch komme ich nicht mehr zu Kräften.',
};

/** Gedanken ohne Aufgabe: beim ersten Mal, wenn etwas umfällt */
export const REMARKS: Readonly<Record<string, readonly string[]>> = {
  gartenzwerg: ['Umgefallen ist er. Einfach so.', 'Schau mich nicht so an.'],
  katzenfigur: ['Es kann nur eine geben.'],
  zinkeimer: ['Laut. Sehr gut.'], giesskanne: ['Laut. Sehr gut.'],
  bierflasche: ['Leer war sie eh gleich.'], tasse: ['Lieblingstasse? Jetzt nicht mehr.'],
  krug: ['Prost.'], teller: ['Muss nicht mehr gespült werden.'],
  hocker: ['Da saß ja keiner.'], korb: ['Zu klein zum Reinlegen. Also weg.'],
  fussball: ['Der gehört jetzt mir.'], eimer: ['Der war im Weg.'], gummistiefel: ['Riecht nach Hund.'],
};
