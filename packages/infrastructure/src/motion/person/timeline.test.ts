import { expect, it } from "vitest";
import type { PagePlace } from "@gen-story/domain";
import { pageScore } from "./sounds.js";
import {
  PAGE,
  pageLayout,
  pageMoment,
  pageTimes,
  type Box,
  type PersonPage,
} from "./timeline.js";

const place: Pick<PagePlace, "figure" | "light" | "areas"> = {
  figure: { horizon: 0.5, scale: 1, from: null, to: [0.3, 0.95], ahead: null },
  light: {
    tint: [1, 1, 1],
    side: 0,
    rim: null,
    night: false,
    shadow: { lean: 0, strength: 0.4 },
  },
  areas: { leaves: [], water: [], sky: [], lamps: [] },
};
const page = (change: Partial<PersonPage> = {}): PersonPage => ({
  story: {
    action: "stand",
    words: ["一二三四五六七八九", "一二三", "一二三四五"],
    closeUp: null,
  },
  ...{ place, aspect: 3 / 4, near: null, index: 1 },
  ...change,
});
const near = (change: Partial<PersonPage> = {}) =>
  page({
    near: { aspect: 0.48, speaks: true, mouth: 0.2 },
    ...change,
    story: {
      action: "lookAside",
      words: ["一二三四五六七八九", "一二三", "一二三四五"],
      closeUp: { says: ["一二三四五六七八九", "一二三"], endsOn: "calm" },
    },
  });
const overlap = (a: Box, b: Box) =>
  Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left) > 1 &&
  Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top) > 1;
const walking = (
  action: "walkAway" | "walkAwayAndStop",
  words = ["一二三"],
  ahead: number | null = 0.55,
) =>
  page({
    story: { action, words, closeUp: null },
    place: {
      ...place,
      figure: {
        horizon: 0.52,
        scale: 1.02,
        from: [0.8, 1.42],
        to: [0.8, 0.8],
        ahead,
      },
    },
    aspect: 1,
  });

it.each([
  ["portrait", 3 / 4],
  ["tall", 9 / 16],
  ["square", 1],
  ["landscape", 4 / 3],
  ["wide", 16 / 9],
])(
  "keeps the %s drawing whole and its words free of everything else",
  (_, aspect) => {
    for (const index of [0, 1])
      for (const make of [page, near]) {
        const layout = pageLayout(make({ aspect, index }));
        const { panel, words, inset, closeUp } = layout;
        expect(panel.width / panel.height).toBeCloseTo(aspect, 3);
        const others = [panel, inset, closeUp?.box, closeUp?.balloon];
        for (const box of [...others, words])
          if (box) {
            expect(box.left).toBeGreaterThanOrEqual(0);
            expect(box.top).toBeGreaterThanOrEqual(0);
            expect(box.left + box.width).toBeLessThanOrEqual(PAGE.width);
            expect(box.top + box.height).toBeLessThanOrEqual(PAGE.height);
          }
        for (const box of others)
          if (box) expect(overlap(words!, box)).toBe(false);
        expect(words!.size).toBeGreaterThanOrEqual(30);
        if (closeUp) expect(overlap(closeUp.box, closeUp.balloon)).toBe(false);
      }
  },
);

it("raises the balloon above the head of the person", () => {
  const made = near({ aspect: 3 / 4 });
  const { panel, closeUp } = pageLayout(made);
  const { balloon } = closeUp!;
  // Feet at 0.95 and 0.45 of the panel tall, so the head is in its middle.
  expect(balloon.top + balloon.height).toBeLessThan(
    panel.top + 0.5 * panel.height,
  );
});

it("gives time to read, and counts whole frames", () => {
  const short = pageTimes(
    page({ story: { action: "stand", words: ["一"], closeUp: null } }),
  );
  const long = pageTimes(page());
  expect(long.seconds).toBeGreaterThan(short.seconds);
  expect(long.seconds).toBeGreaterThan(17 / 6);
  for (const { seconds } of [short, long, pageTimes(near())])
    expect(seconds * 30).toBeCloseTo(Math.round(seconds * 30), 6);
});

it("walks with steps that are heard when a foot lands", () => {
  const stops = walking("walkAwayAndStop");
  const { walk, seconds } = pageTimes(stops);
  expect(walk!.to).toBeLessThan(seconds - 0.5);
  // Nobody moves before the walk begins or after it ends.
  const at = (t: number) => pageMoment(stops, t).person!;
  expect(at(walk!.to + 0.1).y).toBeCloseTo(at(seconds).y, 6);
  expect(at(walk!.from + 0.6).y).toBeGreaterThan(at(walk!.to).y);
  expect(at(seconds).poses.at(-1)!.name).toBe("stand");
  const steps = pageScore(stops).sounds.filter((s) => s.voice === "step");
  expect(steps).toHaveLength(walk!.steps);
});

it("shows someone who walks on from the beginning to the end of the page", () => {
  const on = walking("walkAway", ["一二三四五六七八九", "一二三四五六七八九"]);
  const { walk, seconds } = pageTimes(on);
  expect(walk!.steps).toBeGreaterThan(walk!.measured);
  expect(walk!.from).toBeLessThan(1);
  expect(seconds - walk!.to).toBeLessThan(1 / 30);
  const at = (t: number) => pageMoment(on, t).person!;
  // Beyond the measured end, but as fast as before and never standing.
  const { height } = pageLayout(on).panel;
  expect(at(seconds - 0.05).y).toBeLessThan(0.8 * height);
  const names = Array.from(
    { length: 60 },
    (_, i) => at(2 + i / 30).poses.at(-1)!.name,
  );
  expect(new Set(names)).toEqual(new Set(["walkA", "walkB", "stand"]));
  // Without free ground ahead they stop where it ends, and rest there.
  const blocked = pageTimes(walking("walkAway", on.story.words, null));
  expect(blocked.walk!.steps).toBe(blocked.walk!.measured);
  expect(blocked.walk!.to).toBeLessThan(blocked.seconds - 0.8);
});

it("opens the mouth only while words appear, and rests afterwards", () => {
  const made = near();
  const { closeUp, seconds } = pageTimes(made);
  const at = (t: number) => pageMoment(made, t).closeUp!;
  expect(at(closeUp!.says).speaks).toBe(0);
  const spoken = Array.from({ length: 30 }, (_, i) =>
    at(closeUp!.says + 0.2 + i / 30),
  ).map((m) => m.speaks);
  expect(Math.max(...spoken)).toBe(1);
  expect(Math.min(...spoken)).toBe(0);
  expect(at(seconds)).toMatchObject({ speaks: 0, rests: 1, shown: 1 });
  const silent = near({ near: { aspect: 0.48, speaks: false, mouth: 0.2 } });
  expect(pageMoment(silent, closeUp!.said - 0.3).closeUp!.speaks).toBe(0);
});
