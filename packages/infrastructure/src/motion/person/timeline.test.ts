import { expect, it } from "vitest";
import { fitWalk, type PagePlace } from "@gen-story/domain";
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
    near: { aspect: 0.48, mouth: [0.55, 0.18, 0.8, 0.22], alone: false },
    ...change,
    story: {
      action: "lookAside",
      words: ["一二三四五六七八九", "一二三", "一二三四五"],
      closeUp: { says: ["一二三四五六七八九", "一二三"], endsOn: "calm" },
    },
  });
const alone = (change: Partial<PersonPage> = {}) =>
  near({
    near: { aspect: 0.48, mouth: [0.55, 0.18, 0.8, 0.22], alone: true },
    ...change,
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
      for (const make of [page, near, alone]) {
        const layout = pageLayout(make({ aspect, index }));
        const { panel, words, inset, closeUp } = layout;
        expect(panel.width / panel.height).toBeCloseTo(aspect, 3);
        const { box: seen, balloon, picture } = closeUp ?? {};
        const others = [panel, inset, seen, balloon];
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
        if (make === near) expect(overlap(seen!, balloon!)).toBe(false);
        if (make !== alone) continue;
        // The mouth fills the whole panel, and the balloon leaves it free.
        expect(seen).toEqual(panel);
        expect(picture!.left).toBeLessThanOrEqual(panel.left);
        expect(picture!.top).toBeLessThanOrEqual(panel.top);
        const right = (b: Box) => b.left + b.width;
        const bottom = (b: Box) => b.top + b.height;
        expect(right(picture!)).toBeGreaterThanOrEqual(right(panel) - 1e-6);
        expect(bottom(picture!)).toBeGreaterThanOrEqual(bottom(panel) - 1e-6);
        const mouth: Box = {
          left: picture!.left + 0.55 * picture!.width,
          top: picture!.top + 0.18 * picture!.height,
          ...{ width: 0.25 * picture!.width, height: 0.04 * picture!.height },
        };
        expect(overlap(mouth, balloon!)).toBe(false);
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
  for (const { seconds } of [
    short,
    long,
    pageTimes(near()),
    pageTimes(alone()),
  ])
    expect(seconds * 30).toBeCloseTo(Math.round(seconds * 30), 6);
});

it("shows the steps on the feet, and then the person farther on", () => {
  const stops = walking("walkAwayAndStop");
  const { hops, seconds } = pageTimes(stops);
  expect(hops).toHaveLength(1);
  const [{ from, to, steps }] = hops as [(typeof hops)[0]];
  const at = (t: number) => pageMoment(stops, t);
  expect(at(from - 0.1).feet).toBeNull();
  expect(at(to).feet).toBeNull();
  // Both cuts lie in a flash of light, and nothing else does.
  for (const cut of [from, to]) expect(at(cut).flash).toBeGreaterThan(0.9);
  for (const still of [0.6, (from + to) / 2, seconds])
    expect(at(still).flash).toBeLessThan(0.05);
  const spots = new Set<number>();
  const feet = new Set<string>();
  for (let t = 0; t < seconds; t += 1 / 30) {
    const { person, feet: near } = at(t);
    // The whole person only stands.
    expect(person!.poses).toEqual([{ name: "stand", alpha: 1 }]);
    spots.add(person!.y);
    if (!near) continue;
    feet.add(near.pose);
    // The ground is part of the drawing, below the horizon.
    const { left, top, width, height } = near.ground;
    expect(Math.min(left, 1 - left - width)).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThan(0.52);
    expect(top + height).toBeLessThanOrEqual(1);
  }
  expect(spots.size).toBe(2);
  expect(feet).toEqual(new Set(["walkA", "walkB", "stand"]));
  expect(at(seconds).person!.y).toBeLessThan(at(0).person!.y);
  const heard = pageScore(stops).sounds.filter((s) => s.voice === "step");
  expect(heard).toHaveLength(steps);
  for (const { offset } of heard) {
    expect(offset).toBeGreaterThan(from);
    expect(offset).toBeLessThan(to);
  }
});

it("shows no hand beside the feet, whatever the shape of the drawing", () => {
  for (const aspect of [9 / 16, 3 / 4, 1, 16 / 9]) {
    const made = { ...walking("walkAwayAndStop"), aspect };
    made.place = {
      ...made.place,
      figure: { ...place.figure!, from: [0.3, 1.5], to: [0.3, 0.95] },
    };
    const figure = made.place.figure!;
    figure.from = fitWalk({ ...figure, from: [0.3, 1.5], aspect });
    const { feet } = pageMoment(made, pageTimes(made).hops[0]!.from + 0.1);
    expect(feet!.y / feet!.tall).toBeLessThanOrEqual(0.38);
  }
});

it("goes on twice when someone does not stop, if the ground is free", () => {
  const words = ["一二三四五六七八九", "一二三四五六七八九"];
  const on = pageTimes(walking("walkAway", words));
  expect(on.hops).toHaveLength(2);
  expect(on.spots).toHaveLength(3);
  expect(on.spots[2]![1]).toBeLessThan(0.8);
  // At most two flashes in a second, and time to look at the person in between.
  expect(on.hops[1]!.from - on.hops[0]!.to).toBeGreaterThan(1);
  expect(on.seconds - on.hops[1]!.to).toBeGreaterThan(1);
  for (const { from, to } of on.hops) expect(to - from).toBeGreaterThan(0.5);
  const blocked = pageTimes(walking("walkAway", words, null));
  expect(blocked.hops).toHaveLength(1);
  expect(blocked.spots.at(-1)![1]).toBeCloseTo(0.8);
});

it("shows the mouth alone between two flashes, and then the person again", () => {
  const made = alone();
  const { closeUp, seconds, turns } = pageTimes(made);
  const at = (t: number) => pageMoment(made, t);
  expect(closeUp!.at).toBeGreaterThan(turns!);
  expect(at(closeUp!.at - 0.1).closeUp!.shown).toBe(0);
  expect(at(closeUp!.says).closeUp!.shown).toBe(1);
  expect(at(closeUp!.ends + 0.2).closeUp).toMatchObject({ rests: 1, shown: 1 });
  for (const cut of [closeUp!.at, closeUp!.until!])
    expect(at(cut).flash).toBeGreaterThan(0.9);
  expect(at(seconds).closeUp!.shown).toBe(0);
  expect(at(seconds).person!.poses.at(-1)!.name).toBe("lookAside");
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
  const silent = near({ near: { aspect: 0.48, mouth: null, alone: false } });
  expect(pageMoment(silent, closeUp!.said - 0.3).closeUp!.speaks).toBe(0);
});
