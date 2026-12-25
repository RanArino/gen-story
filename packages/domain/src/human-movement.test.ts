import { describe, expect, it } from "vitest";
import {
  fitWalk,
  gait,
  personHeight,
  planWalk,
  STEP_SECONDS,
  SMALLEST_PERSON,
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
  it("turns a path into whole steps with a fixed tempo", () => {
    const from = fitWalk(lane);
    const plan = planWalk({ ...lane, from });
    if ("problems" in plan) throw new Error(plan.problems.join(" "));
    expect(plan.steps).toBeGreaterThan(3);
    expect(plan.seconds).toBeCloseTo(plan.steps * STEP_SECONDS);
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

describe("gait", () => {
  it("never goes back, keeps a foot on the ground and shrinks with distance", () => {
    const steps = 6;
    let last = -1;
    for (let t = 0; t <= steps * STEP_SECONDS; t += 1 / 30) {
      const g = gait(t, steps);
      expect(g.progress).toBeGreaterThanOrEqual(last);
      expect(g.rise).toBeLessThanOrEqual(0.02);
      last = g.progress;
    }
    expect(gait(steps * STEP_SECONDS, steps).progress).toBe(1);
    const near = walkerAt(lane, 0.2);
    const far = walkerAt(lane, 0.8);
    expect(personHeight(near[1], lane)).toBeGreaterThan(
      personHeight(far[1], lane),
    );
  });
});
