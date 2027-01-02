import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, attribute, atan, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, diffuseColor, float, int, mix, normalWorldGeometry, positionGeometry, positionPrevious, positionWorld,
  screenSize, sin, smoothstep, time, uvec4, varying, vec3, vec4,
} from 'three/tsl';
import { quietList, shared } from '../core/shared.ts';
import type { App, System } from '../core/app.ts';
import { lightOnly } from '../sky/light-only.ts';
import { glowing } from '../sky/night-sky.ts';
import { headOf, LAMP_KINDS, SHADE, type DoorFile, type LampFile, type LampKind } from './lamp-format.ts';
import { CELL, CELLS, chooseLamps, DOOR_REACH, LAMP_ON, LAMP_REACH, lampHash, lampPower, NONE, type Lamp } from './lamp-grid.ts';
import { LampShadows } from './lamp-shadow.ts';
import { Beams } from './beams.ts';
import { LEVEL } from './level.ts';

/**
 * Straßenlaternen: ein einziges Licht für alle, das je Bildpunkt nur die wenigen nächsten Laternen durchgeht,
 * dazu die leuchtenden Köpfe mit ihrem Lichthof bis in die Ferne.
 */

const FOLDER = `${import.meta.env.BASE_URL}night/`;

/** Lichtstärke im Verhältnis zur Nacht und Farbe: LED warmweiß, alte Natriumdampflampe, Pilzleuchte */
const KINDS: Record<LampKind, { light: number; color: readonly [number, number, number]; /** halbe Größe der leuchtenden Fläche in m */ panel: readonly [number, number, number]; drop: number; round: boolean }> = {
  laterne: { light: 36, color: [1, 0.76, 0.47], panel: [0.075, 0.006, 0.18], drop: 0.002, round: false },
  'laterne-alt': { light: 36, color: [1, 0.52, 0.17], panel: [0.102, 0.034, 0.252], drop: 0.03, round: false },
  'laterne-pilz': { light: 17, color: [1, 0.8, 0.54], panel: [0.13, 0.12, 0.13], drop: 0, round: true },
};
/** Lampen neben Haustüren: Lichtstärke, Farbe wie ihr Glas in windows.ts */
const DOOR = { light: 4.2, color: [1, 0.7, 0.38] } as const;
/** Mehr Laternen, als es gibt: trennt Zeile und Kachel in einer Zahl. */
const ROWS = 1024;
/** Streulicht von Fassaden und Straße, Anteil an der Lichtstärke */
const BOUNCE = 0.05;
const HEAD = { light: 26, /** Kern in m und kleinste Größe in Bildpunkten */ core: 0.13, pixels: 1.1, halo: 0.0125, size: 1.9 };

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** Abstrahlung nach Richtung: `down` ist der Kosinus gegen das Lot. Straßenlaternen strahlen breit, aber nicht nach oben. */
const spreadOf = (down: F, round: F): F => {
  const street = smoothstep(0.03, 0.42, down).mul(down.oneMinus().mul(0.9).add(0.75));
  const mushroom = smoothstep(-0.35, 0.25, down).mul(0.95).mul(smoothstep(1, 0.8, down).mul(0.6).add(0.4));
  return mix(street, mushroom, round);
};

class LampLight extends THREE.Light {
  readonly field: LampField;

  constructor(field: LampField) {
    super(0xffffff, 1);
    this.field = field;
    this.name = 'Laternen';
  }
}

class LampLightNode extends THREE.AnalyticLightNode<LampLight> {
  static get type(): string {
    return 'LampLightNode';
  }

  setup(builder: THREE.NodeBuilder): undefined {
    const { field } = this.light!;
    field.shine((toLamp, light, bounce) => {
      const context = (builder as unknown as { context: { reflectedLight: { directDiffuse: V3 } } }).context;
      const lightDirection = cameraViewMatrix.mul(vec4(toLamp, 0)).xyz.normalize();
      (builder as unknown as { lightsNode: THREE.LightsNode }).lightsNode.setupDirectLight(builder, this, { lightDirection, lightColor: light } as never);
      context.reflectedLight.directDiffuse.addAssign(diffuseColor.rgb.mul(bounce));
    });
    return undefined;
  }
}
LampLight.registerNode(LampLightNode as never);

/** Laternen als Uniforms, für das Licht auf Flächen und für Regen und Schnee darin. */
export class LampField {
  /** Zwei Einträge je Laterne: Ort und Lichtstärke; Farbe und Zeile + 1 + ROWS · (Kachel + 1), bei Pilzleuchten negativ.
   *  Lampen an Haustüren haben dort 0 und statt der Farbe die Richtung von der Wand weg. */
  private readonly data = Array.from({ length: (LEVEL.lamps + LEVEL.doors) * 2 }, () => new THREE.Vector4());
  private readonly cells = Array.from({ length: (CELLS * CELLS * LEVEL.perCell) / 16 }, () => new THREE.Vector4());
  private readonly dataNode = quietList(this.data, 'vec4');
  private readonly cellNode = quietList(this.cells, 'uvec4');
  private readonly origin = shared(new THREE.Vector2());
  /** 0, solange keine Laterne brennt: Dann kostet das Licht nur einen Vergleich. */
  readonly on = shared(0);
  readonly shadows: LampShadows;
  /** Scheinwerfer fahrender Autos */
  readonly beams = new Beams();
  private readonly lamps: readonly Lamp[];
  private readonly light: readonly number[];
  private chosen: number[] = [];
  private readonly at = new THREE.Vector2(Infinity, 0);

  constructor(lamps: readonly Lamp[], light: readonly number[], shade: THREE.DataTexture) {
    if (shade.image.height >= ROWS) throw new Error('Zu viele Laternen für ROWS');
    this.lamps = lamps;
    this.light = light;
    this.shadows = new LampShadows(shade);
  }

  update(x: number, z: number, dark: number, seconds: number): void {
    this.on.value = dark > LAMP_ON.from ? 1 : 0;
    if (!this.on.value) return;
    if (Math.hypot(x - this.at.x, z - this.at.y) > CELL / 2) this.choose(x, z);
    this.chosen.forEach((index, slot) => {
      const { row, door } = this.lamps[index]!;
      this.data[slot * 2]!.w = this.light[index]! * (door ? THREE.MathUtils.smoothstep(dark, 0.35, 0.5) : lampPower(dark, row, seconds));
    });
  }

  /** Die nächsten Lampen, die gerade Licht geben, mit ihrer Stärke; Haustüren zuletzt */
  *burning(): Generator<{ lamp: Lamp; power: number }> {
    if (!this.on.value) return;
    for (const [slot, index] of this.chosen.entries()) {
      const power = this.data[slot * 2]!.w;
      if (power > 0) yield { lamp: this.lamps[index]!, power };
    }
  }

  private choose(x: number, z: number): void {
    this.at.set(x, z);
    const { chosen, origin, cells } = chooseLamps(this.lamps, x, z, LEVEL.lamps, LEVEL.perCell, LEVEL.doors);
    this.chosen = chosen;
    const tiles = this.shadows.assign(chosen.map((index) => this.lamps[index]!).filter(({ door }) => !door));
    this.origin.value.set(...origin);
    chosen.forEach((index, slot) => {
      const { position, color, row, door } = this.lamps[index]!;
      this.data[slot * 2]!.set(...position, 0);
      if (door) {
        this.data[slot * 2 + 1]!.set(door[0], 0, door[1], 0);
        return;
      }
      const round = this.light[index] === KINDS['laterne-pilz'].light;
      this.data[slot * 2 + 1]!.set(...color, (row + 1 + ROWS * (tiles[slot]! + 1)) * (round ? -1 : 1));
    });
    const packed = new Uint32Array(cells.buffer);
    this.cells.forEach((v, i) => v.set(packed[i * 4]!, packed[i * 4 + 1]!, packed[i * 4 + 2]!, packed[i * 4 + 3]!));
  }

  /** Geht die Laternen an `position` durch. `add` bekommt Richtung zur Lampe, ihr Licht und das Streulicht. `exact`: mit weichem Schattenrand, nur im Fragment-Shader */
  shine(add: (toLamp: V3, light: V3, bounce: V3) => void, position: V3 = positionWorld, exact = true): void {
    const words = LEVEL.perCell / 4;
    Fn(() => {
      If(this.on.greaterThan(0), () => {
        this.beams.shine(add, position);
        const cell = position.xz.sub(this.origin).div(CELL).floor().toVar();
        If(cell.x.greaterThanEqual(0).and(cell.y.greaterThanEqual(0)).and(cell.x.lessThan(CELLS)).and(cell.y.lessThan(CELLS)), () => {
          const first = int(cell.y.mul(CELLS).add(cell.x)).mul(words).toVar();
          Loop(LEVEL.perCell, ({ i }: { i: THREE.Node<'int'> }) => {
            const word = first.add(i.shiftRight(int(2)));
            const packed = uvec4(this.cellNode.element(word.shiftRight(int(2))) as never) as unknown as { element(at: THREE.Node): THREE.Node<'uint'> };
            const slot = packed.element(word.bitAnd(int(3))).shiftRight(i.bitAnd(int(3)).mul(8).toUint()).bitAnd(255).toInt().toVar();
            If(slot.lessThan(NONE), () => {
              const lamp = (this.dataNode.element(slot.mul(2)) as unknown as THREE.Node<'vec4'>).toVar();
              const kind = (this.dataNode.element(slot.mul(2).add(1)) as unknown as THREE.Node<'vec4'>).toVar();
              const way = lamp.xyz.sub(position).toVar();
              const squared = way.dot(way).toVar();
              const isDoor = kind.w.equal(0).toVar();
              If(isDoor.and(squared.lessThan(DOOR_REACH ** 2)).and(lamp.w.greaterThan(0)), () => {
                const toLamp = way.div(squared.sqrt()).toVar();
                const edge = squared.div(DOOR_REACH ** 2);
                // Nur vor der Wand und kaum nach oben, sonst schiene die Lampe durchs Haus und durchs Vordach.
                const light = vec3(...DOOR.color).mul(lamp.w).mul(edge.mul(edge).oneMinus().pow(2)).div(squared.add(0.12)).mul(smoothstep(-1.6, -0.3, way.y)).mul(smoothstep(-0.05, 0.1, toLamp.dot(kind.xyz).negate().add(float(0.17).div(squared.sqrt())))).toVar();
                // Streulicht kommt von Boden und Wand und reicht nicht auf das Vordach über der Lampe.
                const bounce = vec3(...DOOR.color).mul(lamp.w).mul(edge.oneMinus().max(0).pow(2)).div(squared.add(2)).mul(smoothstep(-0.25, 0.1, way.y)).mul(BOUNCE);
                add(toLamp, light, bounce);
              });
              If(isDoor.not().and(squared.lessThan(LAMP_REACH ** 2)).and(lamp.w.greaterThan(0)), () => {
                const toLamp = way.div(squared.sqrt()).toVar();
                const round = kind.w.lessThan(0).select(float(1), float(0));
                const edge = squared.div(LAMP_REACH ** 2);
                const falloff = lamp.w.mul(edge.mul(edge).oneMinus().pow(2)).div(squared.add(0.6)).toVar();
                const code = int(kind.w.abs()).toVar();
                const open = this.openTo(position, lamp.xyz, code.mod(ROWS).sub(1), code.div(ROWS).sub(1), exact).toVar();
                add(toLamp, kind.rgb.mul(falloff.mul(spreadOf(toLamp.y, round)).mul(open)), kind.rgb.mul(falloff.mul(open.mul(0.8).add(0.2)).mul(BOUNCE)));
              });
            });
          });
        });
      });
    }, 'void')();
  }

  /** 1, wo kein Haus zwischen Punkt und Laterne steht. Der Rand des Schattens ist weich. */
  private openTo(position: V3, lamp: V3, row: THREE.Node<'int'>, tile: THREE.Node<'int'>, exact: boolean): F {
    const { bins, distance, height } = SHADE;
    const way = position.sub(lamp).toVar();
    const flat = way.xz.length().max(0.01).toVar();
    const turn = atan(way.z, way.x).div(2 * Math.PI).add(0.5).mul(bins).sub(0.5).toVar();
    const left = turn.floor().toVar();
    const openAt = (bin: F): F => {
      const wall = this.shadows.wall(int(bin.add(bins).mod(bins)), row).toVar();
      const away = wall.x.mul(distance).toVar();
      // Höhe des Lichtstrahls über der Wand; die Höhe der Laterne über dem Boden steckt in beiden.
      const over = way.y.mul(away.div(flat)).add(this.headHeight).sub(wall.y.mul(height));
      return wall.x.greaterThan(254.5).or(flat.lessThan(away.add(0.9))).select(float(1), smoothstep(-0.3, 0.3, over));
    };
    const lit = mix(openAt(left), openAt(left.add(1)), smoothstep(0.2, 0.8, turn.sub(left))).toVar();
    // Wo die Karte der Laterne hinreicht, kennt sie auch Bäume, Zäune und die Katze.
    If(tile.greaterThanEqual(0).and(lit.greaterThan(0)), () => {
      // Die Karte blickt senkrecht nach unten, dort sind Wände nur Striche. Ein Stück vor der Wand fällt kein Zackenmuster an.
      lit.mulAssign(this.shadows.open((exact ? way.add(normalWorldGeometry.mul(this.shadows.clear)) : way) as unknown as V3, tile, exact));
    });
    return lit;
  }

  /** Höhe der Lampe über ihrem Fuß; die Bauarten liegen dicht genug beieinander. */
  private readonly headHeight = 6.2;
}

export class LampSystem implements System {
  readonly field: LampField;
  /** 0 am Tag bis 1 in der Nacht, setzt der Tageslauf */
  dark = 0;
  /** Trübung der Luft: Halbwertsweite in m und wie groß die Lichthöfe sind */
  readonly haze = { half: 900, glow: 0 };
  private readonly app: App;
  private readonly light: LampLight;
  private readonly heads: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>;
  private readonly halos: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>;
  private readonly shade: THREE.DataTexture;
  private readonly darkness = shared(0);
  private readonly thinning = shared(0);
  private readonly fog = shared(0);
  private seconds = 0;

  static async create(app: App): Promise<LampSystem> {
    const get = async (name: string) => {
      const response = await fetch(`${FOLDER}${name}`);
      if (!response.ok) throw new Error(`night/${name}: ${response.status}`);
      return response;
    };
    const [file, { doors }, shade] = await Promise.all([get('lamps.json').then((r) => r.json() as Promise<LampFile>), get('doors.json').then((r) => r.json() as Promise<DoorFile>), get('lamps.bin').then((r) => r.arrayBuffer())]);
    return new LampSystem(app, file, doors, new Uint8Array(shade));
  }

  private constructor(app: App, { lamps }: LampFile, doors: DoorFile['doors'], shade: Uint8Array<ArrayBuffer>) {
    this.app = app;
    const kinds = lamps.map(([kind]) => KINDS[LAMP_KINDS[kind]!]);
    const list = lamps.map((row, i): Lamp => ({ position: headOf(row), color: kinds[i]!.color, row: i }));
    this.shade = new THREE.DataTexture(shade, SHADE.bins, lamps.length, THREE.RGFormat, THREE.UnsignedByteType);
    this.shade.name = 'Häuser um Laternen';
    this.shade.needsUpdate = true;
    const atDoors = doors.map(([x, y, z, yaw]): Lamp => {
      const angle = THREE.MathUtils.degToRad(yaw);
      return { position: [x, y, z], color: DOOR.color, row: 0, door: [Math.sin(angle), Math.cos(angle)] };
    });
    this.field = new LampField([...list, ...atDoors], [...kinds.map(({ light }) => light), ...doors.map(() => DOOR.light)], this.shade);
    this.light = new LampLight(this.field);

    const at = new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(({ position, row }, i) => [position[0], position[1] - kinds[i]!.drop, position[2], lampHash(row)])), 4);
    const tone = new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(({ color }, i) => [...color, kinds[i]!.round ? 1 : 0])), 4);
    const size = new THREE.InstancedBufferAttribute(new Float32Array(lamps.flatMap(([, , , , yaw], i) => [...kinds[i]!.panel, (yaw * Math.PI) / 180])), 4);
    this.heads = lampMesh(new THREE.BoxGeometry(2, 2, 2), { lampAt: at, lampTone: tone, lampSize: size }, this.headMaterial(), 'Laternenköpfe');
    this.halos = lampMesh(new THREE.PlaneGeometry(2, 2), { lampAt: at, lampTone: tone }, this.haloMaterial(), 'Lichthöfe');
    this.halos.renderOrder = 1100;
    app.scene.add(this.light, this.heads, this.halos);
  }

  update(dt: number): void {
    this.seconds += dt;
    this.darkness.value = this.dark;
    this.thinning.value = -Math.LN2 / this.haze.half;
    this.fog.value = this.haze.glow;
    const { x, z } = this.app.camera.position;
    this.field.update(x, z, this.dark, this.seconds);
    this.heads.visible = this.halos.visible = this.field.on.value > 0;
  }

  /** Karten und Shader der Laternen entstehen beim Laden, damit das Bild in der Dämmerung nicht stockt. */
  warmUp(): void {
    const { x, z } = this.app.camera.position;
    this.field.update(x, z, 1, 0);
    this.field.on.value = 0;
    this.field.shadows.warmUp();
  }

  dispose(): void {
    this.app.scene.remove(this.light, this.heads, this.halos);
    for (const mesh of [this.heads, this.halos]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.shade.dispose();
    this.field.shadows.dispose();
    this.light.dispose();
  }

  /** Wie lampPower, im Shader */
  private readonly power = (hash: F): F => {
    const p = this.darkness.sub(LAMP_ON.from).sub(hash.mul(LAMP_ON.spread)).div(LAMP_ON.warm).clamp(0, 1);
    const beat = sin(time.mul(31).add(hash.mul(900))).mul(sin(time.mul(17.3).add(hash.mul(1700))));
    return p.mul(beat.greaterThan(p.mul(1.4).sub(0.7)).and(p.lessThan(1)).select(float(0.25), float(1)));
  };

  private headMaterial(): THREE.NodeMaterial {
    const material = new THREE.MeshBasicNodeMaterial({ fog: false });
    material.name = 'Laternenköpfe';
    material.lights = false;
    const at = attribute<'vec4'>('lampAt', 'vec4');
    const size = attribute<'vec4'>('lampSize', 'vec4');
    material.positionNode = Fn(() => {
      const [c, s] = [size.w.cos(), size.w.sin()];
      const p = positionGeometry.mul(size.xyz);
      const place = vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s))).add(at.xyz).toVar();
      positionPrevious.assign(place);
      return place;
    })();
    const tone = attribute<'vec4'>('lampTone', 'vec4').rgb;
    material.colorNode = vec4(varying(mix(tone, vec3(1), 0.25).mul(this.power(at.w)).mul(HEAD.light)), 1);
    return material;
  }

  private haloMaterial(): THREE.NodeMaterial {
    const material = glowing('Lichthöfe');
    material.mrtNode = lightOnly();
    const at = attribute<'vec4'>('lampAt', 'vec4');
    const tone = attribute<'vec4'>('lampTone', 'vec4');
    const way = at.xyz.sub(cameraPosition);
    const distance = way.length();
    const pixel = distance.mul(2).div((cameraProjectionMatrix as unknown as { element(i: number): THREE.Node<'vec4'> }).element(1).y.mul(screenSize.y));
    /** Kern in m, in der Ferne auf einem ganzen Bildpunkt gehalten und dafür schwächer */
    const core = pixel.mul(HEAD.pixels).max(HEAD.core);
    const halo = this.fog.mul(6).add(HEAD.size).max(core.mul(4));
    material.positionNode = Fn(() => {
      const toLamp = way.div(distance).toVar();
      const right = vec3(0, 1, 0).cross(toLamp).normalize().negate();
      const up = right.cross(toLamp);
      // Ein Stück vor dem Kopf, sonst schnitte ihn die eigene Leuchte ab.
      const place = at.xyz.sub(toLamp.mul(distance.mul(0.02).clamp(0.3, 3))).add(right.mul(positionGeometry.x.mul(halo))).add(up.mul(positionGeometry.y.mul(halo))).toVar();
      positionPrevious.assign(place);
      return place;
    })();
    const down = way.y.div(distance);
    const facing = mix(smoothstep(-0.04, 0.2, down).mul(0.85).add(0.15), float(1), tone.w);
    const clear = distance.mul(this.thinning).exp();
    const power = this.power(at.w);
    const dim = varying(vec4(vec3(tone.rgb).mul(power).mul(facing).mul(clear), HEAD.core));
    const sizes = varying(vec3(core, halo, distance));
    const r = varying(positionGeometry.xy).length().toVar();
    const metres = r.mul(sizes.y);
    const share = sizes.x.div(HEAD.core).pow(-2);
    // In der Nähe zeichnet der Leuchtkopf selbst, der Kern ist für die Ferne.
    const spot = metres.div(sizes.x).pow(2).mul(-1.6).exp().mul(share).mul(HEAD.light).mul(smoothstep(14, 40, sizes.z));
    const mist = this.fog.mul(9).add(1);
    const air = metres.add(0.16).reciprocal().sub(sizes.y.add(0.16).reciprocal()).max(0).mul(HEAD.halo).mul(mist);
    material.colorNode = vec4(dim.rgb.mul(spot.add(air)).mul(smoothstep(1, 0.75, r)), 1);
    return material;
  }
}

function lampMesh(shape: THREE.BufferGeometry, attributes: Record<string, THREE.InstancedBufferAttribute>, material: THREE.NodeMaterial, name: string) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = shape.index;
  geometry.setAttribute('position', shape.attributes.position!);
  geometry.setAttribute('normal', shape.attributes.normal!);
  for (const [key, attribute] of Object.entries(attributes)) geometry.setAttribute(key, attribute);
  geometry.instanceCount = Object.values(attributes)[0]!.count;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  return mesh;
}
