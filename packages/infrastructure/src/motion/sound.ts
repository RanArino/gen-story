// Synthesises a motion's sound effects on the same clock as its pictures. No recordings, no music.
import { motionSize, type Motion, type MotionSound } from "@gen-story/domain";

const SR = 48_000;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => {
  const c = clamp(x);
  return c * c * (3 - 2 * c);
};
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
type Envelope = (x: number) => number;
type Partial_ = readonly [ratio: number, level: number, decay: number];
const GLASS: Partial_[] = [
  [1, 1, 1],
  [2.76, 0.42, 1.7],
  [5.4, 0.16, 2.8],
];
const BELL: Partial_[] = [
  [0.5, 0.55, 0.6],
  [1, 1, 1],
  [1.19, 0.5, 1.2],
  [2, 0.42, 1.8],
  [2.74, 0.25, 2.4],
];
const SHAPES: Record<MotionSound["shape"], Envelope> = {
  hit: (x) => smooth(x * 14) * (1 - x) ** 1.6,
  swell: (x) => Math.sin(Math.PI * x) ** 1.3,
  fade: (x) => Math.sin(Math.PI * Math.sqrt(x)) * (1 - x),
  steady: (x) => smooth(x * 5) * smooth((1 - x) * 5),
};

export type SoundEvent = {
  sound: MotionSound;
  start: number;
  seconds: number;
  pan: number;
  pitch: number;
};

/** What of a motion can be heard. */
export type SoundScore = Pick<
  Motion,
  "format" | "seconds" | "params" | "sounds"
>;

/** Expands cues, repeats and per-point sounds into single events on the motion's own clock. */
export function soundEvents(motion: SoundScore): SoundEvent[] {
  const { width } = motionSize(motion.format);
  const param = new Map(motion.params.map((p) => [p.name, p]));
  const random = seeded(41);
  return motion.sounds.flatMap((sound) => {
    const at = (param.get(sound.at)?.values[0]?.[0] ?? 0) + sound.offset;
    const named = sound.each === null ? null : param.get(sound.each);
    // The sound of something this photo does not have, such as a river.
    if (named?.kind === "areas" && !named.values.length) return [];
    const source = named?.kind === "areas" ? null : named;
    const count = source ? source.values.length : sound.repeat;
    return Array.from({ length: count }, (_, i): SoundEvent => {
      const x = count > 1 ? i / (count - 1) : 0;
      const loose =
        (random() - 0.5) *
        sound.scatter *
        (sound.over / Math.max(1, count)) *
        4;
      let start = at + sound.over * x + (count > 1 ? loose : 0);
      let seconds = sound.seconds;
      let pan = sound.pan + (sound.panTo - sound.pan) * x;
      const row = source?.values[i];
      if (source && row) {
        const isPath = source.kind === "paths";
        pan = clamp((row[isPath ? 3 : 0]! / width) * 1.6 - 0.8, -0.9, 0.9);
        if (isPath) {
          start = at + row[1]!;
          seconds = row[2]!;
        }
      }
      const { notes } = sound;
      return {
        sound,
        start: Math.max(0, start),
        seconds,
        pan,
        pitch: notes.length
          ? hz(
              notes[
                Math.min(
                  notes.length - 1,
                  Math.floor((i / count) * notes.length),
                )
              ]!,
            )
          : sound.pitch,
      };
    }).filter((e) => e.start < motion.seconds);
  });
}

function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** A motion and how long it takes, which may be longer or shorter than it was written. */
export type SoundScene = { motion: SoundScore; seconds: number };

/** Every sound of the film. A sound may ring on into the next scene. */
export function filmSoundEvents(scenes: readonly SoundScene[]): SoundEvent[] {
  let from = 0;
  return scenes.flatMap(({ motion, seconds }) => {
    const start = from;
    from += seconds;
    return soundEvents(motion).map((e) => ({
      ...e,
      start: start + (e.start * seconds) / motion.seconds,
    }));
  });
}

/** 24-bit stereo WAV of the whole film, before loudness is matched. */
export function synthesizeMotionSound(scenes: readonly SoundScene[]): Buffer {
  const N = Math.round(SR * scenes.reduce((sum, s) => sum + s.seconds, 0));
  const random = seeded(77);
  const dry = [new Float32Array(N), new Float32Array(N)];
  const send = [new Float32Array(N), new Float32Array(N)];
  const put = (i: number, v: number, pan: number, echo: number) => {
    if (i < 0 || i >= N) return;
    const l = v * Math.cos((pan + 1) * 0.785);
    const r = v * Math.sin((pan + 1) * 0.785);
    dry[0]![i]! += l;
    dry[1]![i]! += r;
    send[0]![i]! += l * echo;
    send[1]![i]! += r * echo;
  };
  const bandPass = (frequency: number, q: number) => {
    const w = (2 * Math.PI * clamp(frequency, 20, 20_000)) / SR;
    const a = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    const n = 1 + a;
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    return (x: number) => {
      const y = (a * x - a * x2 + 2 * c * y1 - (1 - a) * y2) / n;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      return y;
    };
  };
  const noise = (
    t: number,
    seconds: number,
    frequency: number,
    q: number,
    gain: number,
    envelope: Envelope,
    o: {
      to?: number;
      pan?: number;
      echo?: number;
      rough?: number;
      rate?: number;
    } = {},
  ) => {
    const n = Math.round(seconds * SR);
    const first = Math.round(t * SR);
    const A = bandPass(frequency, q);
    const B = bandPass(o.to || frequency, q);
    const every = Math.max(1, Math.round(SR / (o.rate || 90)));
    let [level, goal] = [1, 1];
    for (let i = 0; i < n; i++) {
      if (o.rough && i % every === 0) goal = 1 - o.rough * random();
      level += (goal - level) * 0.03;
      const x = i / n;
      const w = random() * 2 - 1;
      const v = A(w) * (1 - x) + B(w) * x;
      put(
        first + i,
        v * gain * envelope(x) * level * Math.sqrt(q) * 2,
        o.pan ?? 0,
        o.echo ?? 0.15,
      );
    }
  };
  const tone = (
    t: number,
    frequency: number,
    seconds: number,
    gain: number,
    o: {
      pan: number;
      echo: number;
      parts?: readonly Partial_[];
      attack?: number;
      to?: number;
    },
  ) => {
    const n = Math.min(N, Math.round(seconds * SR));
    const first = Math.round(t * SR);
    const attack = Math.max(0.001, o.attack ?? 0.004);
    for (const [ratio, level, decay] of o.parts ?? ([[1, 1, 1]] as const)) {
      let phase = random() * 6;
      for (let i = 0; i < n; i++) {
        const s = i / SR;
        const f = o.to ? frequency + (o.to - frequency) * (i / n) : frequency;
        phase += (2 * Math.PI * f * ratio) / SR;
        put(
          first + i,
          Math.sin(phase) *
            level *
            gain *
            Math.min(1, s / attack) *
            Math.exp((-s * 5 * decay) / seconds) *
            smooth((n - i) / (0.05 * SR)),
          o.pan,
          o.echo,
        );
      }
    }
  };

  for (const { sound: s, start: t, seconds: d, pan, pitch } of filmSoundEvents(
    scenes,
  )) {
    const g = s.gain;
    const place = { pan, echo: s.echo };
    const shaped = SHAPES[s.shape];
    const rough = { ...place, rough: s.rough, rate: s.rate };
    switch (s.voice) {
      case "noise":
        noise(t, d, pitch || 900, 0.8, g, shaped, { ...rough, to: s.pitchTo });
        break;
      case "tone":
        tone(t, pitch || 220, d, g, {
          ...place,
          attack: s.attack,
          to: s.pitchTo,
          parts: [
            [1, 1, 0.6],
            [2, 0.2, 0.9],
          ],
        });
        break;
      case "glass":
      case "bell":
        tone(t, pitch || (s.voice === "glass" ? 1800 : 128), d, g, {
          ...place,
          attack: s.attack,
          parts: s.voice === "glass" ? GLASS : BELL,
        });
        break;
      case "pluck": {
        const f = pitch || 294;
        const string = new Float32Array(Math.max(2, Math.round(SR / f)));
        let v = 0;
        for (let i = 0; i < string.length; i++) {
          v += 0.5 * (random() * 2 - 1 - v);
          string[i] = v;
        }
        const n = Math.round(d * SR);
        const loss = 0.001 ** (1 / (d * f));
        for (let i = 0, k = 0; i < n; i++) {
          const j = (k + 1) % string.length;
          const now = string[k]!;
          string[k] = loss * 0.5 * (now + string[j]!);
          k = j;
          put(
            Math.round(t * SR) + i,
            now * g * 1.6 * smooth((n - i) / 4000),
            pan,
            s.echo,
          );
        }
        break;
      }
      case "brush": {
        const f = pitch || 1700;
        const o = { ...place, rough: 0.75, rate: 150 };
        noise(
          t,
          d,
          f * 1.25,
          0.8,
          g * 1.9,
          (x) => smooth(x * 8) * (1 - x) ** 0.7,
          { ...o, to: f * 0.75 },
        );
        noise(
          t,
          d,
          420,
          1,
          g * 0.66,
          (x) => smooth(x * 14) * (1 - x) ** 1.4,
          place,
        );
        break;
      }
      case "rub": {
        const strokes = Math.max(1, Math.round(d / 0.135));
        for (let i = 0; i < strokes; i++)
          noise(
            t + i * 0.135,
            0.15,
            (pitch || 1900) + (i % 2) * 750,
            0.8,
            g * (i % 2 ? 0.75 : 1),
            SHAPES.swell,
            {
              rough: 0.55,
              rate: 180,
              pan: Math.sin(i * 0.9) * 0.45,
              echo: s.echo,
            },
          );
        break;
      }
      case "press":
        tone(t, pitch || 175, 0.16, g, {
          ...place,
          parts: [
            [1, 1, 1],
            [2.4, 0.4, 1.6],
          ],
        });
        noise(t, 0.05, 1500, 0.8, g, (x) => 1 - x, place);
        break;
      case "step":
        noise(t, 0.1, pitch || 240, 1, g * 1.3, (x) => Math.exp(-x * 7), place);
        noise(t + 0.012, 0.14, 2300, 0.7, g * 0.5, (x) => Math.exp(-x * 5), {
          ...place,
          rough: 0.9,
          rate: 220,
        });
        break;
      case "drop": {
        const f = pitch || 700;
        let phase = 0;
        for (let i = 0; i < SR * 0.35; i++) {
          const x = i / SR;
          phase += (2 * Math.PI * f * (1 + 1.1 * (1 - Math.exp(-x * 26)))) / SR;
          put(
            Math.round(t * SR) + i,
            Math.sin(phase) * g * Math.min(1, x * 600) * Math.exp(-x * 17),
            pan,
            s.echo,
          );
        }
        noise(t, 0.03, 3200, 0.8, g * 0.3, (x) => 1 - x, place);
        break;
      }
      case "wind":
        noise(
          t,
          d,
          pitch || 420,
          0.6,
          g,
          (x) => shaped(x) * (0.7 + 0.3 * Math.sin(x * d * 1.7)),
          place,
        );
        noise(
          t,
          d,
          4200,
          0.6,
          g * 0.5,
          (x) => shaped(x) * (0.55 + 0.45 * Math.sin(x * d * 2.6 + 1)),
          {
            pan: -pan,
            echo: s.echo,
            rough: 0.7,
            rate: 45,
          },
        );
        break;
      case "water":
        noise(t, d, pitch || 1100, 0.5, g, shaped, {
          ...place,
          rough: 0.6,
          rate: 35,
        });
        noise(t, d, 380, 0.7, g * 0.6, shaped, {
          ...place,
          rough: 0.5,
          rate: 9,
        });
        break;
      case "bird":
      case "cicada": {
        const bird = s.voice === "bird";
        const f = pitch || (bird ? 3800 : 3950);
        const n = Math.round((bird ? 0.1 : d) * SR);
        for (let k = 0; k < (bird ? 3 : 1); k++) {
          let phase = 0;
          for (let i = 0; i < n; i++) {
            const x = i / n;
            const bend = bird
              ? 1 + 0.16 * Math.sin(x * 5 + k) - 0.1 * x
              : 1 - 0.09 * x;
            phase += (2 * Math.PI * f * bend) / SR;
            const level = bird
              ? Math.sin(Math.PI * x)
              : (0.5 + 0.5 * Math.sin((2 * Math.PI * (11 - 4 * x) * i) / SR)) **
                  2 *
                smooth(x * 6) *
                (1 - x) ** 0.8;
            put(
              Math.round((t + k * 0.15) * SR) + i,
              Math.sin(phase) * g * level,
              pan,
              s.echo,
            );
          }
        }
        break;
      }
    }
  }

  // A small feedback-delay room shared by every sound.
  const lengths = [1433, 1801, 2251, 2749, 3203, 3821, 4337, 5003];
  const lines = lengths.map((n) => new Float32Array(n));
  const head = lengths.map(() => 0);
  const low = lengths.map(() => 0);
  const mix = [new Float32Array(N), new Float32Array(N)];
  const filter = [
    { y: 0, x: 0 },
    { y: 0, x: 0 },
  ];
  let peak = 1e-6;
  for (let i = 0; i < N; i++) {
    const o = lines.map((line, k) => line[head[k]!]!);
    const sum = o.reduce((a, b) => a + b, 0) / 4;
    const room = [o[0]! - o[2]! + o[4]! - o[6]!, o[1]! - o[3]! + o[5]! - o[7]!];
    for (let k = 0; k < 8; k++) {
      const v = (o[k]! - sum) * 10 ** ((-3 * lengths[k]!) / (2.3 * SR));
      low[k]! += 0.55 * (v - low[k]!);
      lines[k]![head[k]!] = low[k]! + send[k % 2]![i]! * 0.5;
      head[k] = (head[k]! + 1) % lengths[k]!;
    }
    for (const c of [0, 1] as const) {
      const x = dry[c]![i]! + room[c]! * 0.275;
      const f = filter[c]!;
      f.y = 0.9965 * (f.y + x - f.x);
      f.x = x;
      mix[c]![i] = f.y * smooth((N - i) / SR) * Math.min(1, i / 400);
      peak = Math.max(peak, Math.abs(mix[c]![i]!));
    }
  }
  const gain = 0.7 / peak;
  const out = Buffer.alloc(44 + N * 6);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + N * 6, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(SR, 24);
  out.writeUInt32LE(SR * 6, 28);
  out.writeUInt16LE(6, 32);
  out.writeUInt16LE(24, 34);
  out.write("data", 36);
  out.writeUInt32LE(N * 6, 40);
  for (let i = 0; i < N; i++)
    for (const c of [0, 1] as const)
      out.writeIntLE(
        Math.round(mix[c]![i]! * gain * 8_388_607),
        44 + i * 6 + c * 3,
        3,
      );
  return out;
}
