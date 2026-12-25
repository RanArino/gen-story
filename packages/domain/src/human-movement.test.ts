import { describe, expect, it } from "vitest";
import {
  fitWalk,
  gait,
  personHeight,
  planWalk,
  STEP_SECONDS,
  SMALLEST_PERSON,
  stagesOf,
  stepsBeyond,
  walkerAt,
  type Walk,
} from "./human-movement";

// The first walk of the trial film: six calm steps up a lane.
const lane: Walk = {
  ...{ horizon: 0.52, scale: 1.02, aspect: 1 },
  ...{ from: [0.8, 1.42], to: [0.8, 0.8] },
};
const problems = (walk: Walk) => {
  const plan = planWalk(walk);
  return "problems" in plan ? plan.problems.join(" ") : "";
};

describe("planWalk", () => {
  it("turns a path into whole steps", () => {
    const from = fitWalk(lane);
    const plan = planWalk({ ...lane, from });
    if ("problems" in plan) throw new Error(plan.problems.join(" "));
    expect(plan.steps).toBeGreaterThan(3);
  });

  it("refuses what nobody does, and says why", () => {
    expect(problems({ ...lane, from: [0.1, 0.82] })).toMatch(
      /degrees sideways/,
    );
    expect(problems({ ...lane, from: [0.8, 0.86] })).toMatch(
      /of the body height/,
    );
    expect(problems({ ...lane, to: [0.8, 0.5] })).toMatch(/below the horizon/);
    // Backwards: towards us, but still seen from behind.
    expect(problems({ ...lane, from: lane.to, to: [0.8, 1.42] })).toMatch(
      /degrees sideways/,
    );
  });
});

describe("fitWalk", () => {
  it("keeps the end and the direction, and only moves the start", () => {
    for (const aspect of [0.75, 1, 1.33])
      for (const y of [0.84, 0.95, 1.2, 1.6, 2.5]) {
        const rough: Walk = { ...lane, aspect, from: [0.8, y] };
        const walk = { ...rough, from: fitWalk(rough) };
        expect(problems(walk)).toBe("");
        const end = walkerAt(walk, 1);
        expect(end[0]).toBeCloseTo(0.8);
        expect(end[1]).toBeCloseTo(0.8);
      }
  });

  it("turns a path that leads a little too far to the side", () => {
    const start = (x: number): Walk => {
      const rough: Walk = { ...lane, from: [x, 1.42], to: [0.5, 0.8] };
      return { ...rough, from: fitWalk(rough) };
    };
    expect(problems(start(0.5))).toBe("");
    expect(problems({ ...lane, from: [-0.6, 1.42], to: [0.5, 0.8] })).toMatch(
      /sideways/,
    );
    expect(problems(start(-0.6))).toBe("");
    expect(problems(start(-1.5))).toMatch(/sideways/);
  });
});

describe("stepsBeyond", () => {
  it("goes on in the same line until the person is too small or outside", () => {
    const steps = 6;
    const free = { ...lane, ahead: 0.53 };
    const more = stepsBeyond(free, steps, 4);
    expect(more).toBe(4);
    const all = stepsBeyond(free, steps, 1000);
    const height = (n: number) =>
      personHeight(walkerAt(lane, (steps + n) / steps)[1], lane);
    expect(height(all)).toBeGreaterThanOrEqual(SMALLEST_PERSON);
    expect(height(all + 1)).toBeLessThan(SMALLEST_PERSON);
    const aside: Walk = { ...lane, from: [0.5, 1.42], to: [0.94, 0.8] };
    expect(stepsBeyond({ ...aside, ahead: 0.5 }, 2, 9)).toBe(0);
    // Nobody walks on into a hedge or water.
    expect(stepsBeyond({ ...lane, ahead: null }, steps, 4)).toBe(0);
    const near = stepsBeyond({ ...lane, ahead: 0.75 }, steps, 9);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(9);
  });
});

describe("stagesOf", () => {
  const steps = 6;
  const free = { ...lane, ahead: 0.53 };
  const heights = (spots: [number, number][]) =>
    spots.map(([, y]) => personHeight(y, lane));

  it("begins where the whole person is seen and ends where the walk leads", () => {
    const { spots, seen } = stagesOf(free, steps, false);
    expect(spots).toHaveLength(2);
    expect(spots[0]![1]).toBeLessThanOrEqual(1);
    expect(spots[1]).toEqual(lane.to.map((v) => expect.closeTo(v, 6)));
    expect(seen).toEqual([3]);
    // A walk whose end is below the picture still goes on by at least two steps.
    const near: Walk = { ...lane, from: [0.8, 2], to: [0.8, 1.2] };
    const below = stagesOf({ ...near, ahead: null }, steps, false);
    expect(below.seen).toEqual([2]);
    expect(below.spots[0]).toEqual(walkerAt(near, 4 / 6));
  });

  it("goes on twice when someone does not stop, as far as the ground is free", () => {
    const { spots, seen } = stagesOf(free, steps, true);
    expect(seen).toEqual([3, 2]);
    const [first, second, third] = heights(spots) as [number, number, number];
    expect(second).toBeLessThan(first);
    expect(third).toBeLessThan(second);
    expect(spots[2]![1]).toBeLessThan(lane.to[1]);
    expect(spots[2]![1]).toBeGreaterThanOrEqual(free.ahead);
    const blocked = stagesOf({ ...lane, ahead: null }, steps, true);
    expect(blocked.spots).toHaveLength(2);
    expect(blocked.spots[1]![1]).toBeCloseTo(lane.to[1]);
  });
});

describe("gait", () => {
  it("puts one foot before the other and never goes back", () => {
    const steps = 3;
    let last = -1;
    const poses: string[] = [];
    for (let t = 0; t < steps * STEP_SECONDS; t += 1 / 30) {
      const { pose, gone, sway } = gait(t, steps);
      expect(gone).toBeGreaterThanOrEqual(last);
      expect(Math.abs(sway)).toBeLessThanOrEqual(1);
      if (poses.at(-1) !== pose) poses.push(pose);
      last = gone;
    }
    expect(poses).toEqual([
      ...["walkA", "stand", "walkB", "stand"],
      ...["walkA", "stand"],
    ]);
    expect(gait(steps * STEP_SECONDS, steps).gone).toBe(steps);
  });
});
