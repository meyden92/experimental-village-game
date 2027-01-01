import homes from '../../data/startplaetze.json' with { type: 'json' };

/** Das Zuhause der Katze: Hier beginnt ein neuer Spieler, hier steht der Napf, hierher kommen Mäuse und Fundstücke. */

type Spot = readonly [x: number, z: number];

/** Ein Startplatz aus data/startplaetze.json, gesucht von tools/home/plaetze.ts */
export interface Home {
  id: string;
  cat: Spot;
  bowl: Spot;
  /** Richtung (rad), in der die Sicht auf den Platz frei ist */
  view: number;
  /** Etwas zu fressen auf einem gedeckten Tisch, und von wo man es gut sieht */
  table: Spot;
  tableView: number;
  /** Ein Topf, in dessen Nähe noch mehr zum Umwerfen steht */
  pots: Spot;
  /** Zwei Federn und der Löffel */
  trail: readonly Spot[];
}

export const HOMES = homes as unknown as readonly Home[];

const KEY = 'karlshuld.zuhause';

/** Das gemerkte Zuhause, sonst ein zufälliges */
export function chooseHome(saved: string | null, random = Math.random): Home {
  return HOMES.find(({ id }) => id === saved) ?? HOMES[Math.floor(random() * HOMES.length)]!;
}

function ownHome(): Home {
  // Tests, Werkzeuge und Prüfbilder brauchen immer denselben Platz.
  if (typeof location === 'undefined' || new URLSearchParams(location.search).has('manual')) return HOMES[0]!;
  try {
    const home = chooseHome(localStorage.getItem(KEY));
    localStorage.setItem(KEY, home.id);
    return home;
  } catch {
    // Der Browser kann das Speichern verbieten, dann ist jedes Spiel woanders daheim.
    return chooseHome(null);
  }
}

export const HOME = ownHome();

/** Punkt neben einem anderen, `angle` wie ein Blickwinkel: 0 zeigt nach +z */
export const beside = ([x, z]: Spot, angle: number, distance: number): [number, number] => [x + Math.sin(angle) * distance, z + Math.cos(angle) * distance];

/** Die Katze schaut zum Napf. */
export const homeSpawn = ({ cat, bowl }: Home = HOME) => ({ x: cat[0], z: cat[1], lookAt: { x: bowl[0], z: bowl[1] } });
