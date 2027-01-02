import * as THREE from 'three/webgpu';

const { Vector3 } = THREE;
const { clamp, lerp, smoothstep } = THREE.MathUtils;

/**
 * Eigene Pfoten für den Blick aus den Augen der Katze. Das Bein des Modells sieht von hinten oben aus wie ein Arm mit Hand: schmales Gelenk,
 * breiter Unterarm, glatter Handrücken. Hier stehen stattdessen eine runde Pfote mit eng anliegenden Zehen und ein gleichmäßig dickes Bein.
 *
 * Meter in Ruhehaltung, linkes Bein (x positiv). Die Pfote hat eigene Achsen: zur Seite, nach oben, nach vorn, vom Handgelenk aus.
 */
const PAW = {
  /** So weit zeigt die Pfote in Ruhe nach unten, rad. Liegt das Bein im Bild schräg, ist sie damit flach und das Gelenk nicht geknickt. */
  rest: 1.05,
  leg: 0.0205,
  body: { up: 0.004, ahead: 0.022, half: [0.033, 0.0205, 0.0285] as const },
  /** Zehen: zur Seite, vorn, Halbmesser. `back` ziehen sie sich über den Rücken der Pfote nach hinten. */
  toes: [[-0.0247, 0.0385, 0.0125], [-0.0089, 0.0515, 0.0138], [0.0089, 0.0515, 0.0138], [0.0247, 0.0385, 0.0125]] as const,
  toeUp: 0.001,
  back: 0.014,
  blend: { leg: 0.02, toes: 0.0008, body: 0.006 },
  /** Ballen, auf dem sie steht */
  sole: [0.038, 0.0125] as const,
  /** Von hier aus strahlen die Ringe der vorderen Hälfte */
  heart: [0, 0.001, 0.034] as const,
  fur: { leg: 0.0065, paw: 0.0042, toes: 0.0018 },
  /** So weit über dem Handgelenk beginnt das Fell der Pfote. Darunter bliebe beim Blick nach unten ein Fleck in Beinfarbe stehen. */
  sock: 0.018,
  rings: { leg: 12, paw: 9, front: 33 },
  around: 60,
};

/**
 * Wo Bein und Pfote im Fellbild liegen, links und rechts. So trägt die Pfote Farbe, Muster und weiße Socken der eigenen Katze.
 * `leg`: Mitte des Beins 6 cm über dem Boden, Weg je Meter Höhe und je rad um das Bein. `paw`: ebenso, 2 cm über dem Boden.
 */
const COAT = {
  1: { leg: { at: [0.946, 0.675], high: [-1.375, 0], round: [0, -0.028] }, paw: { at: [0.948, 0.859], high: [1.45, 0], round: [0, 0.0255] } },
  [-1]: { leg: { at: [0.804, 0.913], high: [1.35, 0], round: [0, -0.028] }, paw: { at: [0.8165, 0.0555], high: [0, -1.3], round: [-0.033, 0] } },
} as const;

export interface LegJoints { arm: THREE.Vector3; forearm: THREE.Vector3; hand: THREE.Vector3 }
/** Freie Punkte und Knochen eines Beins */
export interface PawSlots { side: 1 | -1; points: readonly number[]; bones: { arm: number; forearm: number; hand: number } }

export const PAW_REST = PAW.rest;
/** Vom Handgelenk zum Ballen in Ruhehaltung */
export const soleFrom = (): THREE.Vector3 => new Vector3(0, -PAW.sole[1], PAW.sole[0]).applyAxisAngle(new Vector3(1, 0, 0), PAW.rest);

const soft = (a: number, b: number, k: number): number => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
};

function shapeOf({ arm, forearm, hand }: LegJoints) {
  const [cos, sin] = [Math.cos(PAW.rest), Math.sin(PAW.rest)];
  const line = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => {
    d.subVectors(b, a);
    const t = clamp(e.subVectors(p, a).dot(d) / d.lengthSq(), 0, 1);
    return e.addScaledVector(d, -t).length();
  };
  /** Abstand zur Oberfläche, innen negativ */
  const distance = (p: THREE.Vector3): number => {
    const leg = soft(line(p, arm, forearm), line(p, forearm, hand), 0.02) - PAW.leg;
    const [y, z] = [p.y - hand.y, p.z - hand.z];
    const [u, v, f] = [p.x - hand.x, y * cos + z * sin, z * cos - y * sin];
    const [a, b, c] = PAW.body.half;
    const [ru, rv, rf] = [u / a, (v - PAW.body.up) / b, (f - PAW.body.ahead) / c];
    const inner = Math.hypot(ru, rv, rf);
    const body = (inner * (inner - 1)) / Math.max(1e-3, Math.hypot(ru / a, rv / b, rf / c));
    let toes = 1;
    for (const [aside, ahead, radius] of PAW.toes) {
      const along = f - clamp(f, ahead - PAW.back, ahead);
      toes = soft(toes, Math.hypot(u - aside, v - PAW.toeUp, along) - radius, PAW.blend.toes);
    }
    return soft(leg, soft(body, toes, PAW.blend.body), PAW.blend.leg);
  };
  return { distance, toLeg: (u: number, v: number, f: number) => new Vector3(hand.x + u, hand.y + v * cos - f * sin, hand.z + v * sin + f * cos) };
}

/**
 * Baut beide Pfoten in `geometry`. Sie belegen die Nummern der ursprünglichen Beinpunkte: An der Nummer erkennt shapes.ts einen Punkt wieder,
 * und die der Beine verschiebt es nie.
 */
export function buildPaws(geometry: THREE.BufferGeometry, joints: LegJoints, slots: readonly PawSlots[]): void {
  const fresh = (name: string) => {
    const copy = geometry.getAttribute(name).clone() as THREE.BufferAttribute;
    geometry.setAttribute(name, copy);
    return copy;
  };
  const [position, normal, tangent, uv, fur, skinIndex, skinWeight] = ['position', 'normal', 'tangent', 'uv', 'furLength', 'skinIndex', 'skinWeight'].map(fresh) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute];
  const { distance, toLeg } = shapeOf(joints);
  const { arm, forearm, hand } = joints;
  const { rings, around } = PAW;
  const heart = toLeg(...PAW.heart);
  const ahead = toLeg(0, 0, 1).sub(hand);
  const side = new Vector3(1, 0, 0);
  const down = new Vector3().subVectors(hand, forearm).normalize();

  /** Ring: Mitte, Richtung des Beins an dieser Stelle, Öffnung zur Spitze hin (0 quer, 1 ganz nach vorn), Weg vom Handgelenk */
  const list: { middle: THREE.Vector3; axis: THREE.Vector3; open: number; way: number; paw: boolean }[] = [];
  const legs = forearm.distanceTo(hand);
  const top = new Vector3().lerpVectors(arm, forearm, 0.25);
  const total = top.distanceTo(forearm) + legs;
  for (let i = 0; i < rings.leg; i++) {
    const way = lerp(-total, -PAW.sock, i / (rings.leg - 1));
    const upper = smoothstep(-way, legs - 0.03, legs + 0.03);
    const middle = -way > legs ? new Vector3().lerpVectors(forearm, top, (-way - legs) / (total - legs)) : new Vector3().lerpVectors(hand, forearm, -way / legs);
    list.push({ middle, axis: down.clone().lerp(new Vector3().subVectors(forearm, arm).normalize(), upper).normalize(), open: 0, way, paw: false });
  }
  // Der letzte Ring des Beins noch einmal, dort wechselt das Fellbild.
  list.push({ ...list.at(-1)!, paw: true });
  const from = list.at(-1)!;
  for (let i = 1; i <= rings.paw; i++) {
    const t = i / rings.paw;
    list.push({ middle: new Vector3().lerpVectors(from.middle, heart, t), axis: down.clone().lerp(ahead, smoothstep(t, 0, 0.8)).normalize(), open: 0, way: lerp(-PAW.sock, 0.034, t), paw: true });
  }
  for (let i = 1; i <= rings.front; i++) {
    const open = i / rings.front;
    list.push({ middle: heart, axis: ahead, open, way: 0.034 + open * 0.036, paw: true });
  }

  const stride = around + 1;
  const faces: number[] = [];
  const [ray, up, p, n, comb] = Array.from({ length: 5 }, () => new Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const E = 1.5e-4;
  const points: { p: THREE.Vector3; n: THREE.Vector3; comb: THREE.Vector3; turn: number; way: number; paw: boolean }[] = [];
  for (const { middle, axis, open, way, paw } of list) {
    up.crossVectors(axis, side).normalize();
    if (up.y * 0.4 + up.z < 0) up.negate();
    for (let k = 0; k <= around; k++) {
      // Oben liegen die Punkte dichter, dort sieht man die Spalten der Zehen.
      const even = (k / around) * 2 - 1;
      const turn = Math.PI * (0.62 * even + 0.38 * even ** 3);
      const tip = (open * Math.PI) / 2;
      ray.copy(up).multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn)).multiplyScalar(Math.cos(tip)).addScaledVector(axis, Math.sin(tip));
      let far = 0.004;
      for (let step = 0; step < 24; step++) {
        const gap = distance(p.copy(middle).addScaledVector(ray, far));
        far += -gap * 0.9;
        if (Math.abs(gap) < 2e-5) break;
      }
      p.copy(middle).addScaledVector(ray, far);
      const here = distance(p);
      n.set(distance(w.copy(p).setX(p.x + E)) - here, distance(w.copy(p).setY(p.y + E)) - here, distance(w.copy(p).setZ(p.z + E)) - here).normalize();
      // Das Fell liegt vom Bein zu den Zehen.
      comb.copy(axis).addScaledVector(n, -axis.dot(n));
      if (comb.lengthSq() < 0.02) comb.addScaledVector(up, -0.3).addScaledVector(n, -comb.dot(n));
      points.push({ p: p.clone(), n: n.clone(), comb: comb.normalize().clone(), turn, way, paw });
    }
  }
  for (const { side: own, points: free, bones } of slots) {
    if (free.length < points.length) throw new Error(`Pfoten brauchen ${points.length} Punkte, das Bein hat ${free.length}`);
    points.forEach(({ p, n, comb, turn, way, paw }, k) => {
      const i = free[k]!;
      position.setXYZ(i, p.x * own, p.y, p.z);
      normal.setXYZ(i, n.x * own, n.y, n.z);
      tangent.setXYZW(i, comb.x * own, comb.y, comb.z, 1);
      const { at, high, round } = paw ? COAT[own].paw : COAT[own].leg;
      const height = paw ? lerp(0.0105, -0.014, clamp((way + PAW.sock) / (0.07 + PAW.sock), 0, 1)) : Math.abs(((-way + 0.03) % 0.1) - 0.05);
      // Seitlich an der Pfote beginnt im Fellbild die nackte Sohle.
      const sweep = paw ? clamp(turn * 0.55, -1.1, 1.1) : clamp(turn, -2.5, 2.5);
      uv.setXY(i, at[0] + high[0] * height + round[0] * sweep, at[1] + high[1] * height + round[1] * sweep);
      const long = lerp(lerp(PAW.fur.leg, PAW.fur.paw, smoothstep(way, -0.03, 0.02)), PAW.fur.toes, smoothstep(way, 0.025, 0.045));
      fur.setXY(i, long, long);
      const wrist = smoothstep(way, -0.024, 0.012);
      const elbow = smoothstep(-way, legs - 0.02, legs + 0.02);
      skinIndex.setXYZW(i, bones.hand, bones.forearm, bones.arm, 0);
      skinWeight.setXYZW(i, wrist, (1 - wrist) * (1 - elbow), (1 - wrist) * elbow, 0);
    });
    for (let r = 0; r + 1 < list.length; r++) {
      if (!list[r]!.paw && list[r + 1]!.paw) continue;
      for (let k = 0; k < around; k++) {
        const [a, b, c, f] = [r * stride + k, r * stride + k + 1, (r + 1) * stride + k, (r + 1) * stride + k + 1].map((at) => free[at]!) as [number, number, number, number];
        if (own > 0) faces.push(a, c, b, b, c, f);
        else faces.push(a, b, c, b, f, c);
      }
    }
  }
  geometry.setIndex(faces);
}
const [d, e, w] = [new Vector3(), new Vector3(), new Vector3()];
