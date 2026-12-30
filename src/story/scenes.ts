/** Kurze Kameraszenen. Punkte sind Weltmeter mit der Höhe über dem Boden, oder relativ zur Katze: seitlich, hoch, voraus. */
import { EXTRAS } from '../props/loose.ts';
import { MAYPOLE } from './chapters.ts';

export type Point = readonly [x: number, height: number, z: number];

export interface Pose {
  eye: Point;
  look: Point;
  fov?: number;
}

export interface Shot {
  seconds: number;
  from: Pose;
  to?: Pose;
  /** Alle Punkte gelten relativ zur Katze. */
  cat?: boolean;
  /** Schwenkt vom letzten Bild herüber, statt zu schneiden */
  glide?: boolean;
  /** Gedanke der Katze, `at` Sekunden nach Beginn */
  text?: string;
  at?: number;
}

export interface SceneScript {
  id: string;
  /** Titel des Kapitels, steht im ersten Bild */
  title?: { number: number; text: string };
  shots: readonly Shot[];
}

const spot = (id: string, height = 0): Point => {
  const extra = EXTRAS.find((e) => e.id === id)!;
  return [extra.x, (extra.y ?? 0) + height, extra.z];
};
const near = ([x, h, z]: Point, dx: number, dh: number, dz: number): Point => [x + dx, h + dh, z + dz];
const BOWL = spot('napf', 0.03);
const TABLE = spot('krug-1', 0.05);
const FEATHER = spot('feder-1');
const SPOON = spot('loeffel-1');
const NEST: Point = spot('nest', 0.1);

export const SCENES: readonly SceneScript[] = [
  {
    id: 'anfang', title: { number: 1, text: 'Der leere Napf' },
    shots: [
      { seconds: 6.5, from: { eye: [-568, 18, -557], look: [-590, 3, -514], fov: 46 }, to: { eye: [-586.5, 4.5, -525], look: [-593, 0.9, -506], fov: 42 } },
      { seconds: 3.6, from: { eye: near(BOWL, 0.75, 0.42, -0.75), look: BOWL, fov: 34 }, to: { eye: near(BOWL, 0.42, 0.34, -0.5), look: BOWL, fov: 34 }, text: 'Leer. Schon wieder.', at: 0.5 },
      { seconds: 3, cat: true, from: { eye: [0.42, 0.24, 0.72], look: [0, 0.23, 0.12], fov: 32 }, to: { eye: [0.34, 0.24, 0.74], look: [0, 0.255, 0.12], fov: 30 }, text: 'Dann eben Selbstbedienung.', at: 0.3 },
      { seconds: 3.4, from: { eye: near(TABLE, -2.4, 0.9, -1.9), look: TABLE, fov: 40 }, to: { eye: near(TABLE, -1.4, 0.5, -1.15), look: TABLE, fov: 36 } },
    ],
  },
  {
    id: 'feder',
    shots: [
      { seconds: 2.6, cat: true, from: { eye: [-0.46, 0.24, 0.8], look: [0, 0.255, 0.12], fov: 32 }, to: { eye: [-0.4, 0.25, 0.75], look: [0, 0.26, 0.12], fov: 30 }, text: 'Es klingelt gar nicht. Wo ist mein Glöckchen?', at: 0.2 },
      { seconds: 4, from: { eye: near(FEATHER, -2.1, 1.5, -2.3), look: near(FEATHER, 0, 0.2, 0), fov: 40 }, to: { eye: near(FEATHER, -0.45, 0.4, -0.6), look: near(FEATHER, 0, 0.02, 0), fov: 34 }, text: 'Da liegt etwas auf der Terrasse.', at: 0.8 },
    ],
  },
  {
    id: 'dorf',
    shots: [
      { seconds: 2.4, from: { eye: near(SPOON, 0.5, 0.35, -0.6), look: near(SPOON, 0, 0.1, 0), fov: 34 }, to: { eye: near(SPOON, 0.9, 1.4, -1.4), look: near(SPOON, 0, 0.5, 4), fov: 40 } },
      { seconds: 6.5, glide: true, from: { eye: [-588, 9, -526], look: [-560, 9, -480], fov: 48 }, to: { eye: [-584, 30, -530], look: [-430, 12, -340], fov: 52 }, text: 'Irgendwo da draußen ist mein Glöckchen. Und lauter Zeug, das glänzt.', at: 1.2 },
    ],
  },
  {
    id: 'nest', title: { number: 3, text: 'Das Nest' },
    shots: [
      { seconds: 2.8, cat: true, from: { eye: [0.46, 0.2, 0.8], look: [0, 0.26, 0.12], fov: 32 }, to: { eye: [0.4, 0.17, 0.75], look: [0, 0.27, 0.12], fov: 30 }, text: 'Sechs Sachen, kein Glöckchen. Wo wohnt so ein Vogel?', at: 0.2 },
      { seconds: 4.2, from: { eye: [MAYPOLE.x + 6, 0.5, MAYPOLE.z - 6], look: [MAYPOLE.x, 3, MAYPOLE.z], fov: 46 }, to: { eye: [MAYPOLE.x + 6, 0.7, MAYPOLE.z - 6], look: near(NEST, 0, 0, 0), fov: 40 }, text: 'Natürlich. Ganz oben.', at: 1.6 },
    ],
  },
  {
    id: 'gloeckchen',
    shots: [
      { seconds: 3.6, from: { eye: near(NEST, 1.5, 1.1, -1.3), look: NEST, fov: 38 }, to: { eye: near(NEST, 0.7, 0.75, -0.65), look: NEST, fov: 34 }, text: 'Da bist du ja.', at: 1 },
      { seconds: 5, from: { eye: [MAYPOLE.x + 7, 15, MAYPOLE.z - 7], look: [MAYPOLE.x, 11, MAYPOLE.z], fov: 46 }, to: { eye: [MAYPOLE.x + 14, 24, MAYPOLE.z - 14], look: [MAYPOLE.x - 4, 9, MAYPOLE.z + 4], fov: 50 }, text: 'Schöne Aussicht hat sie. Das muss man ihr lassen.', at: 0.8 },
    ],
  },
  {
    id: 'ende',
    shots: [
      { seconds: 4, from: { eye: near(BOWL, 1.5, 0.5, -1.1), look: near(BOWL, -0.2, 0.08, 0), fov: 38 }, to: { eye: near(BOWL, 0.95, 0.38, -0.8), look: near(BOWL, -0.2, 0.05, 0), fov: 36 }, text: 'Alles wieder da. Und ein paar Sachen mehr.', at: 0.6 },
      { seconds: 3, cat: true, from: { eye: [0.42, 0.24, 0.7], look: [0, 0.23, 0.12], fov: 32 }, to: { eye: [0.36, 0.25, 0.72], look: [0, 0.255, 0.12], fov: 30 }, text: 'Der Napf ist immer noch leer.', at: 0.5 },
      { seconds: 6, from: { eye: [-586, 4, -524], look: [-592.5, 1.2, -506], fov: 44 }, to: { eye: [-569, 26, -555], look: [-593, 3, -505], fov: 48 } },
    ],
  },
];
