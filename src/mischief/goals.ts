/** Fußballtore im Dorf, wie sie in data/props/block-*.json stehen; tests/mischief.test.ts vergleicht. */
export interface GoalPost {
  x: number;
  z: number;
  /** Grad. Offen ist es in Richtung +z des gedrehten Modells. */
  yaw: number;
  scale: number;
  small: boolean;
}

const big = (x: number, z: number, yaw: number, scale = 1): GoalPost => ({ x, z, yaw, scale, small: false });
const small = (x: number, z: number, yaw: number, scale = 1): GoalPost => ({ x, z, yaw, scale, small: true });

export const GOALS: readonly GoalPost[] = [
  big(-561.3, 33.1, 135), big(-486.5, -41.4, 315), big(-543, 189.3, 8, 0.95), big(-398.6, 110.9, 225),
  small(-389.6, 83.7, 135), small(-354.3, 123.1, 315, 0.9), small(-456, 144.6, 135, 0.95), small(-809.4, -1197.6, 45, 0.55),
];

/** Halbe Breite, Höhe und Tiefe des Raums hinter der Linie (m) */
const ROOM = { big: [3.6, 2.4, 1.6], small: [2.4, 1.85, 1.1] } as const;

/** Liegt der Ball mit vollem Umfang hinter der Linie? */
export function inGoal(x: number, height: number, z: number, radius = 0.11): boolean {
  return GOALS.some((goal) => {
    const [dx, dz] = [x - goal.x, z - goal.z];
    const [wide, high, deep] = goal.small ? ROOM.small : ROOM.big;
    if (Math.abs(dx) > 5 || Math.abs(dz) > 5 || height > high * goal.scale) return false;
    const a = (goal.yaw * Math.PI) / 180;
    const across = dx * Math.cos(a) - dz * Math.sin(a);
    const ahead = dx * Math.sin(a) + dz * Math.cos(a);
    return Math.abs(across) < wide * goal.scale && ahead < -radius && ahead > -deep * goal.scale;
  });
}
