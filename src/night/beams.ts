import * as THREE from 'three/webgpu';
import { If, Loop, smoothstep, vec3 } from 'three/tsl';
import { shared, sharedList } from '../core/shared.ts';

type V3 = THREE.Node<'vec3'>;

/** Abblendlicht: Lichtstärke wie bei den Laternen, Farbe zwischen Halogen und LED */
const LIGHT = { power: 230, color: [1, 0.88, 0.7] as const, bounce: 0.02 };
/** Weite (m), halbe Breite des Kegels als Tangens, Neigung der Hell-Dunkel-Grenze */
const CONE = { reach: 58, wide: 0.42, tilt: 0.012, edge: 0.03, /** steil nach unten strahlt er weniger, sonst wäre es vor der Stoßstange zu hell */ steep: 5.5 };
/** So weit (m) neben der Fahrtrichtung endet das Licht. Dahinter stehen Häuser, durch die es sonst schiene. */
const ASIDE = { from: 6.5, to: 12 };

/** Scheinwerfer der nächsten Autos, je Auto ein Kegel. Ohne Karten: Schatten darin gibt es nicht. */
export class Beams {
  static readonly most = 4;
  private readonly at = Array.from({ length: Beams.most }, () => new THREE.Vector4());
  private readonly to = Array.from({ length: Beams.most }, () => new THREE.Vector4());
  private readonly count = shared(0, 'int');

  /** `share`: 0 aus bis 1 ganz an; `pitch`: Neigung des Autos, positiv nach oben */
  set(list: readonly { x: number; y: number; z: number; yaw: number; pitch: number; share: number }[]): void {
    this.count.value = Math.min(list.length, Beams.most);
    list.slice(0, Beams.most).forEach(({ x, y, z, yaw, pitch, share }, i) => {
      this.at[i]!.set(x, y, z, LIGHT.power * share);
      this.to[i]!.set(Math.sin(yaw), Math.cos(yaw), pitch, 0);
    });
  }

  /** Nur innerhalb einer `Fn` */
  shine(add: (toLamp: V3, light: V3, bounce: V3) => void, position: V3): void {
    const [spots, ways] = [sharedList(this.at, 'vec4'), sharedList(this.to, 'vec4')];
    Loop(this.count, ({ i }: { i: THREE.Node<'int'> }) => {
      const lamp = (spots.element(i) as unknown as THREE.Node<'vec4'>).toVar();
      const to = (ways.element(i) as unknown as THREE.Node<'vec4'>).toVar();
      const way = position.sub(lamp.xyz).toVar();
      const ahead = way.x.mul(to.x).add(way.z.mul(to.y)).toVar();
      const beside = way.x.mul(to.y).sub(way.z.mul(to.x)).abs().toVar();
      If(ahead.greaterThan(0.05).and(ahead.lessThan(CONE.reach)).and(beside.lessThan(ASIDE.to)), () => {
        // Neigung gegen die Achse des Autos, positiv nach unten
        const down = way.y.negate().div(ahead).add(to.z).sub(CONE.tilt).toVar();
        const spread = beside.div(ahead).div(CONE.wide).pow(2).negate().exp();
        const shape = smoothstep(-CONE.edge, CONE.edge * 0.4, down).mul(0.985).add(0.015).div(down.max(0).mul(CONE.steep).pow(2).add(1));
        const edge = smoothstep(CONE.reach, CONE.reach * 0.55, ahead).mul(smoothstep(ASIDE.to, ASIDE.from, beside));
        const squared = way.dot(way).toVar();
        const light = vec3(...LIGHT.color).mul(lamp.w.mul(spread).mul(shape).mul(edge).div(squared.add(5))).toVar();
        add(way.negate().div(squared.sqrt()), light, light.mul(LIGHT.bounce));
      });
    });
  }
}
