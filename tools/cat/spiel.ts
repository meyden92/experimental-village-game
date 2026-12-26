import type { Intent } from '../../src/cat/motion.ts';
import type { Rest } from '../../src/cat/model/animator.ts';

/** Vorführung wie von einem Spieler gesteuert: gehen, rennen, wenden, anhalten, springen, setzen, hinlegen. */
export function demo(hold: (rest: Rest | null) => void): (dt: number) => Intent {
  let t = 0;
  return (dt) => {
    t += dt;
    hold(t < 13 ? null : t < 16 ? 'sit' : t < 18 ? 'stand' : 'lie');
    const go = { x: 0, z: 0, run: false, sneak: false, jump: false };
    if (t > 0.5 && t < 3) return { ...go, z: 1 };
    if (t >= 3 && t < 5) return { ...go, z: 1, run: true };
    if (t >= 5 && t < 6.5) return { ...go, z: 1 };
    if (t >= 6.5 && t < 8.5) return { ...go, z: -1 };
    if (t >= 9.5 && t < 11.5) return { ...go, z: 1, jump: t >= 10.5 && t < 10.5 + dt };
    return go;
  };
}
