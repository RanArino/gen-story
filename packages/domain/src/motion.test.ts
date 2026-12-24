import { describe, expect, it } from "vitest";
import {
  applyPlacement,
  isMotionPieceBusy,
  motionCore,
  motionProblems,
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
  sounds: [sound],
  howToPlace: "Find the eye.",
});

describe("motionProblems", () => {
  it("accepts a complete motion", () => {
    expect(motionProblems(motion(), 1)).toEqual([]);
  });
  it.each<[string, (m: Motion) => void, RegExp]>([
    ["a film without a photo", (m) => m.pictures.pop(), /real photos/],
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
