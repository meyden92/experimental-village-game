import type { CarBody } from '../traffic/car-model.ts';
import type { Car } from '../traffic/drive.ts';
import type { TrafficSystem } from '../traffic/index.ts';
import type { AudioEngine } from './engine.ts';
import { FIRING, horn, motor, windNoise } from './synth.ts';

/** So viele Autos sind zugleich zu hören, und so weit (m). */
const VOICES = 3;
const REACH = 160;
/** Entfernung (m) voller Lautstärke, Lautstärke des Motors im Leerlauf und unter Last, der Reifen bei 50 km/h */
const NEAR = 2.5;
const GAIN = { idle: 0.16, load: 0.3, tyres: 0.42, wet: 0.5, horn: 0.5 };
/** Drehzahl in Zündungen je Sekunde: Leerlauf, Schalten, nach dem Schalten; und das Tempo (m/s) am Ende jedes Gangs */
const SPIN = { idle: 27, shift: 84, after: 46 };
const GEARS = [4.2, 8, 12.5, 18.5, 30];
const SOUND = 343;

/** Zündungen je Sekunde bei diesem Tempo */
export function firing(speed: number): number {
  const gear = Math.max(0, GEARS.findIndex((top) => speed < top));
  const [from, to] = [gear ? GEARS[gear - 1]! : 0, GEARS[gear]!];
  const share = (speed - from) / (to - from);
  return gear ? SPIN.after + (SPIN.shift - SPIN.after) * share : Math.max(SPIN.idle, SPIN.shift * share);
}

/** Motor und Reifen eines Autos: Die Klänge laufen immer, nur wem sie gehören, wechselt. */
class CarVoice {
  car: Car | null = null;
  private readonly motor: AudioBufferSourceNode;
  private readonly tyres: AudioBufferSourceNode;
  private readonly motorGain: GainNode;
  private readonly tyreGain: GainNode;
  private readonly air: BiquadFilterNode;
  private readonly panner: PannerNode;
  private readonly context: AudioContext;
  private spin = SPIN.idle;
  private far = 0;

  constructor(engine: AudioEngine, motorSound: AudioBuffer, tyreSound: AudioBuffer) {
    const { context } = engine;
    this.context = context;
    const loop = (buffer: AudioBuffer) => new AudioBufferSourceNode(context, { buffer, loop: true });
    [this.motor, this.tyres] = [loop(motorSound), loop(tyreSound)];
    [this.motorGain, this.tyreGain] = [new GainNode(context, { gain: 0 }), new GainNode(context, { gain: 0 })];
    this.air = new BiquadFilterNode(context, { type: 'lowpass', frequency: 8000, Q: 0.3 });
    this.panner = new PannerNode(context, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: NEAR, rolloffFactor: 1.15 });
    this.motor.connect(this.motorGain).connect(this.air);
    this.tyres.connect(new BiquadFilterNode(context, { type: 'bandpass', frequency: 900, Q: 0.45 })).connect(this.tyreGain).connect(this.air);
    this.air.connect(this.panner).connect(engine.bus('ambience'));
    // Versetzt, sonst liefen zwei Autos im Gleichtakt.
    this.motor.start(0, Math.random() * motorSound.duration);
    this.tyres.start(0, Math.random() * tyreSound.duration);
  }

  /** `far`: Entfernung zum Ohr, `wet`: 0 trocken bis 1 nass */
  update(dt: number, car: Car, body: CarBody, far: number, wet: number): void {
    const now = this.context.currentTime;
    const fresh = this.car !== car;
    this.car = car;
    const speed = Math.max(car.speed, 0);
    const wanted = firing(speed);
    this.spin += (wanted - this.spin) * (fresh ? 1 : 1 - Math.exp(-7 * dt));
    // Tonhöhe beim Vorbeifahren
    const closing = fresh || dt <= 0 ? 0 : Math.max(-40, Math.min(40, (this.far - far) / dt));
    this.far = far;
    const doppler = SOUND / (SOUND - closing);
    const load = Math.max(0, Math.min(1, 0.25 + car.accel / 2)) * Math.min(1, speed / 2 + (car.accel > 0.2 ? 0.5 : 0));
    const edge = Math.max(0, Math.min(1, (REACH - far) / 40));
    const set = (param: AudioParam, value: number, time = 0.08) => param.setTargetAtTime(value, now, time);
    set(this.motor.playbackRate, (this.spin / FIRING) * (0.8 + 0.2 * body.kind.voice) * doppler);
    set(this.motorGain.gain, (GAIN.idle + GAIN.load * load) * (2 - body.kind.voice) * edge, 0.15);
    set(this.tyres.playbackRate, (0.6 + speed / 28) * doppler);
    set(this.tyreGain.gain, GAIN.tyres * (1 + wet * GAIN.wet) * Math.min(speed / 13.9, 1.6) ** 1.6 * edge, 0.15);
    // Luft und Häuser schlucken die Höhen.
    set(this.air.frequency, Math.max(700, 9000 / (1 + far / 22)));
    const { x, y, z } = body.center;
    const { panner } = this;
    [panner.positionX, panner.positionY, panner.positionZ].forEach((param, i) => (param.value = [x, y, z][i]!));
  }

  mute(): void {
    if (!this.car) return;
    this.car = null;
    for (const { gain } of [this.motorGain, this.tyreGain]) gain.setTargetAtTime(0, this.context.currentTime, 0.12);
  }

  dispose(): void {
    for (const source of [this.motor, this.tyres]) source.stop();
    this.panner.disconnect();
  }
}

/** Was von den Autos zu hören ist */
export class CarSounds {
  private readonly traffic: TrafficSystem;
  private readonly voices: CarVoice[];
  private readonly horn: AudioBuffer;

  constructor(engine: AudioEngine, traffic: TrafficSystem) {
    this.traffic = traffic;
    const { sampleRate } = engine.context;
    const buffer = (data: Float32Array<ArrayBuffer>) => {
      const result = new AudioBuffer({ length: data.length, sampleRate });
      result.copyToChannel(data, 0);
      return result;
    };
    const tyres = buffer(windNoise(41, sampleRate, 5));
    this.voices = Array.from({ length: VOICES }, (_, i) => new CarVoice(engine, buffer(motor(i, sampleRate, 2.5, i / VOICES)), tyres));
    this.horn = buffer(horn(sampleRate, 0.32));
    traffic.onHonk = ({ car, body }) => {
      if (!engine.running) return;
      const { x, y, z } = body.center;
      const honk = (delay: number) => engine.play(this.horn, { bus: 'ambience', gain: GAIN.horn, rate: 0.94 + (car.id % 5) * 0.03, at: { x, y, z }, reach: 4, delay });
      honk(0);
      if (car.honks > 1) honk(0.45);
    };
  }

  update(dt: number, ear: { x: number; y: number; z: number }, wet: number): void {
    const far = ({ x, y, z }: { x: number; y: number; z: number }) => Math.hypot(x - ear.x, y - ear.y, z - ear.z);
    const near = this.traffic.near.filter(({ body }) => far(body.center) < REACH).slice(0, VOICES);
    // Wer schon klingt, behält seine Stimme.
    const idle = this.voices.filter(({ car }) => !near.some((each) => each.car === car));
    for (const { car, body } of near) (this.voices.find((voice) => voice.car === car) ?? idle.pop()!).update(dt, car, body, far(body.center), wet);
    for (const voice of idle) voice.mute();
  }

  dispose(): void {
    this.traffic.onHonk = () => {};
    for (const voice of this.voices) voice.dispose();
  }
}
