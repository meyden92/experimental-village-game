/** Die Sammlung: alles, was die Elster im Dorf verloren hat. Wo es liegt, steht in data/unfug.json. */
export interface Find {
  id: string;
  name: string;
  /** Hinweis in der Sammlung, solange es fehlt */
  place: string;
  thought: string;
}

export const FINDS: readonly Find[] = [
  { id: 'loeffel-1', name: 'Kaffeelöffel', place: 'In der Nähe deines Napfs', thought: '' },
  { id: 'schluessel', name: 'Haustürschlüssel', place: 'Maibaum', thought: '' },
  { id: 'murmel', name: 'Murmel', place: 'Schule', thought: '' },
  { id: 'kronkorken', name: 'Kronkorken', place: 'Sportplatz', thought: '' },
  { id: 'muenze', name: 'Münze', place: 'Christuskirche', thought: '' },
  { id: 'ring', name: 'Ring', place: 'Rathaus', thought: '' },
  { id: 'silberloeffel', name: 'Silberlöffel', place: 'St. Ludwig', thought: '' },
  { id: 'gloeckchen', name: 'Mein Glöckchen', place: 'Ganz oben', thought: '' },
  { id: 'kronkorken-wirt', name: 'Kronkorken vom Wirtsgarten', place: 'Klosterwirtschaft', thought: 'Hier fällt abends mehr runter als nur Kronkorken.' },
  { id: 'muenze-laden', name: 'Wechselgeld', place: 'Edeka Stelzer', thought: 'Zu wenig für Thunfisch.' },
  { id: 'schluessel-tank', name: 'Autoschlüssel', place: 'Tankstelle Seitle', thought: 'Der kommt heute nicht mehr weit.' },
  { id: 'murmel-norma', name: 'Grüne Murmel', place: 'Norma', thought: 'Aus einem Einkaufswagen gekullert.' },
  { id: 'ring-moosalm', name: 'Schlüsselring', place: 'Gasthaus Moosalm', thought: 'Passt mir nicht. Nehme ich trotzdem.' },
  { id: 'kronkorken-hoerl', name: 'Kronkorken vom Kistenstapel', place: 'Getränkemarkt Hörl', thought: 'Davon liegen hier tausend. Dieser glänzt am schönsten.' },
  { id: 'muenze-bank', name: 'Glückspfennig', place: 'Raiffeisenbank', thought: 'Vor der Bank gefunden. Kein Diebstahl.' },
  { id: 'loeffel-lederer', name: 'Eislöffel', place: 'Edeka Lederer', thought: 'Riecht nach Vanille.' },
  { id: 'schluessel-saat', name: 'Alter Schlüssel', place: 'Saatgutreinigungsanlage', thought: 'Zu groß für jede Tür, die ich kenne.' },
  { id: 'muenze-moos', name: 'Altes Zehnerl', place: 'Hofstetter Hof im Haus im Moos', thought: 'Älter als jede Katze hier.' },
  { id: 'loeffel-moos', name: 'Holzstubenlöffel', place: 'Biergarten im Haus im Moos', thought: 'Bis hierher ist sie geflogen? Respekt.' },
  { id: 'murmel-storch', name: 'Himmelblaue Murmel', place: 'Unter dem Storchennest', thought: 'Der Storch hat nichts gesehen, sagt er.' },
];

/** Zählt nicht zur Sammlung, das sind nur Spuren. */
export const isLoot = (id: string): boolean => FINDS.some((find) => find.id === id);
