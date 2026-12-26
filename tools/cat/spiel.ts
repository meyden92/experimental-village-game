import type { Intent } from '../../src/cat/motion.ts';
import type { Rest } from '../../src/cat/model/animator.ts';
import { WATERLINE } from '../../src/cat/model/paddle.ts';
import type { Ground } from '../../src/world/terrain.ts';

/** Ein See von z = 2 bis z = 5 mit flachen Ufern, Wasserspiegel auf 0 */
const bed = (z: number) => Math.max(-1, 0.1 - 0.3 * Math.max(0, Math.min(z - 1.5, 5.5 - z)));
export const lake: Ground = { heightAt: (_x, z) => Math.max(bed(z), -WATERLINE), swimsAt: (_x, z) => bed(z) < -WATERLINE };

/** Eine Kurve wie von einem Spieler: geradeaus bis Sekunde 1, dann nacheinander in die Richtungen `turns` (Grad), jeweils `hold` Sekunden lang. */
export function curve(turns: number[], hold: number, how: 'walk' | 'run' | 'sneak'): (dt: number) => Intent {
  let t = 0;
  return (dt) => {
    t += dt;
    const angle = t < 1 ? 0 : (turns[Math.min(turns.length - 1, Math.floor((t - 1) / hold))]! * Math.PI) / 180;
    return { x: Math.sin(angle), z: Math.cos(angle), run: how === 'run', sneak: how === 'sneak', jump: false };
  };
}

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
