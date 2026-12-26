import { describe, expect, it } from "vitest";
import {
  applyPlacement,
  isMotionPieceBusy,
  motionCore,
  motionProblems,
  NO_ADJUST,
  REPEATABLE_PICTURES,
  sceneMotion,
  scenePlacementProblems,
  tempoOf,
  turnInBars,
  withBeat,
  type Motion,
  type MotionSound,
} from "./motion";

const sound = {
  voice: "brush",
  at: "start",
  offset: 0,
  seconds: 1,
  gain: 0.3,
  pan: 0,
  panTo: 0,
  pitch: 0,
  pitchTo: 0,
  notes: [],
  attack: 0.004,
  rough: 0,
  rate: 0,
  echo: 0,
  shape: "hit",
  each: null,
  repeat: 1,
  over: 0,
  scatter: 0,
} satisfies MotionSound;
const motion = (): Motion => ({
  version: 1,
  title: "t",
  feeling: "f",
  style: "s",
  motion: "m",
  sound: "s",
  format: "portrait",
  seconds: 12,
  pictures: [
    { name: "ink", source: "drawing", photo: 0, prompt: "ink" },
    { name: "real", source: "photo", photo: 0, prompt: null },
  ],
  params: [
    { name: "start", kind: "cue", picture: null, meaning: "", values: [[1]] },
    {
      name: "eye",
      kind: "point",
      picture: "ink",
      meaning: "the eye",
      values: [[10, 20]],
    },
    {
      name: "drops",
      kind: "points",
      picture: "ink",
      meaning: "where ink falls",
      values: [[1, 2]],
    },
  ],
  maps: [
    {
      name: "wet",
      kind: "wash",
      picture: "ink",
      seed: 1,
      brush: null,
      groups: null,
      drops: "drops",
      hold: 1,
      rough: 0.7,
      rows: null,
      radius: null,
      loops: null,
    },
  ],
  common: "",
  passes: [
    { name: "screen", from: null, to: null, glsl: "void main(){o=vec4(1.);}" },
  ],
  sounds: [{ ...sound }],
  howToPlace: "Find the eye.",
});

describe("motionProblems", () => {
  it("accepts a complete motion", () => {
    expect(motionProblems(motion(), 1)).toEqual([]);
  });
  it.each<[string, (m: Motion) => void, RegExp]>([
    ["a film without a photo", (m) => m.pictures.pop(), /source photo/],
    [
      "an unknown photo",
      (m) => (m.pictures[0]!.photo = 1),
      /photo 1, which does not exist/,
    ],
    ["an unknown cue", (m) => (m.sounds[0]!.at = "never"), /"never"/],
    [
      "a cue after the end",
      (m) => (m.params[0]!.values = [[13]]),
      /outside the film/,
    ],
    [
      "a point with three values",
      (m) => (m.params[1]!.values = [[1, 2, 3]]),
      /exactly one row of 2/,
    ],
    [
      "a value that is not a number",
      (m) => (m.params[1]!.values = [[NaN, 2]]),
      /usable number/,
    ],
    [
      "a wash without drops",
      (m) => (m.params[2]!.values = []),
      /at least one drop/,
    ],
    ["an extension", (m) => (m.common = "#extension x : enable"), /#extension/],
    [
      "a last pass that ends early",
      (m) => (m.passes[0]!.to = "start"),
      /last pass/,
    ],
    [
      "a name that is not an identifier",
      (m) => (m.params[1]!.name = "eye;"),
      /camelCase/,
    ],
  ])("rejects %s", (_name, change, message) => {
    const m = motion();
    change(m);
    expect(motionProblems(m, 1).join("\n")).toMatch(message);
  });
});

describe("applyPlacement", () => {
  it("changes only values and what the drawings show", () => {
    const base = motion();
    const placed = applyPlacement(
      base,
      { params: [{ name: "eye", values: [[300, 400]] }] },
      [
        { name: "ink", photo: 1, prompt: "a cat in ink" },
        { name: "real", photo: 1, prompt: "ignored" },
      ],
    );
    expect(motionCore(placed)).toEqual(motionCore(base));
    expect(placed.params.map((p) => p.values)).toEqual([
      [[1]],
      [[300, 400]],
      [[1, 2]],
    ]);
    expect(placed.pictures).toEqual([
      { name: "ink", source: "drawing", photo: 1, prompt: "a cat in ink" },
      { name: "real", source: "photo", photo: 1, prompt: null },
    ]);
    expect(base).toEqual(motion());
  });
  it("refuses params the motion does not have", () => {
    expect(() =>
      applyPlacement(
        motion(),
        { params: [{ name: "tail", values: [[1, 2]] }] },
        [],
      ),
    ).toThrow(/tail/);
  });
});

it("a piece waiting for the creator is not busy", () => {
  expect(
    (["planned", "ready", "failed", "composing"] as const).map(
      isMotionPieceBusy,
    ),
  ).toEqual([false, false, false, true]);
});

describe("a motion repeated for every photo", () => {
  const repeated = (): Motion => {
    const m = motion();
    return {
      ...m,
      seconds: 8,
      pictures: REPEATABLE_PICTURES.map((p) => ({
        ...p,
        photo: 0,
        prompt: p.source === "drawing" ? "ink" : null,
      })),
      params: [
        m.params[0]!,
        {
          ...{ name: "strength", kind: "number", picture: null },
          ...{ meaning: "", values: [[1]] },
        },
        { ...m.params[1]!, name: "focus", picture: "drawing" },
        { ...m.params[2]!, picture: "drawing" },
        {
          ...{ name: "leaves", kind: "areas", picture: "drawing", part: "葉" },
          ...{ meaning: "", values: [[0, 0, 9, 0, 9, 9]] },
        },
      ],
      maps: m.maps.map((map) => ({ ...map, picture: "drawing" })),
    };
  };
  const params = [
    { name: "focus", values: [[5, 6]] },
    { name: "drops", values: [[5, 6]] },
    { name: "leaves", values: [] },
  ];

  it("needs the parts a person can adjust", () => {
    expect(motionProblems(repeated())).toEqual([]);
    const without = (name: string) => {
      const m = repeated();
      m.params = m.params.filter((p) => p.name !== name);
      return motionProblems(m).join();
    };
    expect(without("focus")).toMatch(/"focus"/);
    expect(without("strength")).toMatch(/"strength"/);
    const m = repeated();
    m.params[3]!.part = "しずく";
    expect(motionProblems(m).join()).toMatch(/no map may start from it/);
  });

  it("lets a photo bring only its own measurements, and all of them", () => {
    expect(scenePlacementProblems(repeated(), params)).toEqual([]);
    expect(
      scenePlacementProblems(repeated(), [
        ...params.slice(0, 2),
        { name: "start", values: [[3]] },
      ]).join(),
    ).toMatch(/"start" is the same.*"leaves" is missing/);
  });

  it("applies the film's settings and the scene's own changes together", () => {
    const { motion: m, seconds } = sceneMotion(
      repeated(),
      { params, adjust: { ...NO_ADJUST, strength: 0.5, length: 1.5 } },
      { strength: 1.2, length: 0.5 },
    );
    expect(motionCore(m)).toEqual(motionCore(repeated()));
    expect(m.params[1]!.values[0]![0]).toBeCloseTo(0.6);
    expect(seconds).toBeCloseTo(6);
    const moved = sceneMotion(
      repeated(),
      {
        params: [...params.slice(0, 2), { name: "leaves", values: [[1]] }],
        adjust: { ...NO_ADJUST, focus: [7, 8], off: ["leaves"] },
      },
      { strength: 1, length: 1 },
    );
    expect(moved.motion.params[2]!.values).toEqual([[7, 8]]);
    expect(moved.motion.params[4]!.values).toEqual([]);
    const open = sceneMotion(
      repeated(),
      { params, strength: 1.5, adjust: { ...NO_ADJUST, strength: 0.5 } },
      { strength: 1, length: 1 },
    );
    expect(open.motion.params[1]!.values[0]![0]).toBeCloseTo(0.75);
  });
});

describe("a film that goes with a song", () => {
  it("gives every photo whole bars, near the length of the motion", () => {
    for (let bpm = 40; bpm <= 240; bpm++)
      for (const beats of [3, 4]) {
        const { bars, seconds } = turnInBars(8.4, { bpm, beats });
        expect(Math.log2(bars) % 1).toBe(0);
        expect(seconds).toBeCloseTo((bars * beats * 60) / bpm);
        expect(Math.abs(Math.log2(seconds / 8.4))).toBeLessThanOrEqual(0.5);
      }
  });
  it("does not mind a tempo that is counted twice as fast", () => {
    const [slow, fast] = [72.5, 145].map((bpm) =>
      turnInBars(8.4, { bpm, beats: 4 }),
    );
    expect(slow!.seconds).toBeCloseTo(fast!.seconds);
    expect([slow!.bars, fast!.bars]).toEqual([2, 4]);
  });
  it("tells the beat only to a motion that asks for it", () => {
    const beat = {
      ...{ name: "beat", kind: "number" as const, picture: null },
      ...{ meaning: "", values: [[1]] },
    };
    const asks = { ...motion(), params: [...motion().params, beat] };
    expect(withBeat(asks, 0.5).params.at(-1)!.values).toEqual([[0.5]]);
    expect(withBeat(motion(), 0.5)).toEqual(motion());
  });
  it("has no tempo when none was found", () => {
    const found = {
      ...{ title: "t", artist: "a", beats: 4, sources: [] },
      ...{ feeling: "f", course: "c", scenery: "s" },
    };
    const song = (bpm: number | null) => ({
      asked: "t",
      found: { ...found, bpm },
    });
    expect(tempoOf(song(96))).toEqual({ bpm: 96, beats: 4 });
    expect(tempoOf(song(null))).toBeNull();
    expect(tempoOf(null)).toBeNull();
  });
});
