import { afterEach, describe, expect, it, vi } from "vitest";
import { pageTimes } from "@gen-story/infrastructure/motion";
import { plain } from "./motion-project.fixture";
import {
  measured,
  nearSheet,
  page,
  personStudio,
  poseSheet,
  story,
} from "./person-studio.fixture";

vi.setConfig({ testTimeout: 30_000 });
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));
const studio = async () => {
  const made = await personStudio();
  cleanups.push(made.close);
  return made;
};
const none = { needed: 0, max: 0 };

describe("drawing the person", () => {
  it("shows them before anything else is drawn, and says how many images each step makes", async () => {
    const f = await studio();
    const planned = await f.until("planned");
    expect(planned.person!.images).toMatchObject({
      cast: { needed: 2, max: 3 },
      film: { needed: 3, max: 5 },
    });
    await f.service.approve("project", planned.id, {});
    const { person, imagesMade } = await f.settled(planned.id, "cast");
    expect(f.drawn()).toEqual(["sheet", "poses"]);
    expect(imagesMade).toBe(2);
    expect(person!.images).toMatchObject({
      cast: none,
      film: { needed: 3, max: 5 },
    });
    const { walkA } = person!.cast!.poses!;
    expect(walkA).toMatchObject({ tall: 199, width: 108 });
    expect(walkA.url).toMatch(/^\/files\/.*pose-walkA/);
    // Nothing is kept for other films before the creator accepts the person.
    expect(await f.characters.list()).toEqual([]);
  });

  it("draws a faulty row of poses once more, and then asks before it draws again", async () => {
    const f = await studio();
    const { id } = await f.until("planned");
    f.drawings.poses = [
      await poseSheet([200, 200, 200, 200]),
      await poseSheet([200, 200, 200, 200, 120]),
    ];
    await f.service.approve("project", id, {});
    const failed = await f.settled(id, "failed The poses cannot be used.");
    expect(f.draw.mock.calls[2]![0]).toContain("4 separate figures");
    expect(failed.error).toMatch(/same scale/);
    expect(failed.person!.images.cast).toEqual({ needed: 1, max: 2 });
    await f.service.retry("project", id);
    await f.settled(id, "cast");
    expect(f.drawn()).toEqual(["sheet", "poses", "poses", "poses"]);
  });

  it("leaves a doubt of the AI to the creator when no image is left", async () => {
    const f = await studio();
    const { id } = await f.until("planned");
    const seen = { soles: ["left", "right"], eyeVisible: false };
    const doubt = {
      ...{ ...seen, faults: ["The bag changes sides."] },
      remarks: "かばんの向きが変わります。",
    };
    f.queue.poses = [doubt, doubt];
    await f.service.approve("project", id, {});
    const { remarks } = await f.settled(id, "cast");
    expect(f.drawn()).toEqual(["sheet", "poses", "poses"]);
    expect(f.draw.mock.calls[2]![0]).toContain("The bag changes sides.");
    expect(remarks).toBe("かばんの向きが変わります。");
  });

  it("draws the poses again only for what can be seen to be wrong", async () => {
    const f = await studio();
    const { id } = await f.until("planned");
    const seen = { soles: ["left", "left"], eyeVisible: true };
    f.queue.poses = [{ ...seen, faults: [], remarks: "" }];
    await f.service.approve("project", id, {});
    await f.settled(id, "cast");
    expect(f.drawn()).toEqual(["sheet", "poses", "poses"]);
    const { calls } = f.draw.mock;
    expect(calls[2]![0]).toContain("a different foot is lifted");
    expect(calls[2]![0]).toContain("No eye may be visible");
  });

  it("changes the person with the creator's words and keeps the old one until then", async () => {
    const f = await studio();
    const before = await f.until("cast");
    const { id } = before;
    f.queue.recast = [
      { ...story, figure: "a tall adult in a red coat", said: "赤い上着に。" },
    ];
    f.drawings.poses = [new Error("Codex image generation timed out.")];
    await f.service.revise("project", id, "上着を赤く");
    const kept = await f.settled(id, "cast Codex image generation timed out.");
    expect(kept.person!.cast).toEqual(before.person!.cast);
    // The new sheet is paid for, so only the poses are missing.
    expect(kept.person!.pending).toMatchObject({ reply: "赤い上着に。" });
    expect(kept.person!.images.cast).toEqual({ needed: 1, max: 2 });

    await f.service.approve("project", id, {});
    const { person } = await f.settled(id, "cast");
    expect(person!.pending).toBeNull();
    expect(person!.cast!.sheetUrl).not.toBe(before.person!.cast!.sheetUrl);
    expect(person!.talk.slice(-2)).toEqual([
      { by: "creator", text: "上着を赤く" },
      { by: "ai", text: "赤い上着に。" },
    ]);
    expect(f.draw.mock.calls.at(-1)![0]).toContain("a red coat");
    expect(f.drawn().slice(2)).toEqual(["sheet", "poses", "poses"]);
  });

  it("is saved when accepted and costs nothing in the next film of the same style", async () => {
    const f = await studio();
    await f.until("ready");
    const [saved] = await f.characters.list();
    expect(saved).toMatchObject({ who: story.who, figure: story.figure });
    const made = f.draw.mock.calls.length;

    const { id } = await f.create(saved!.slug);
    const planned = await f.settled(id, "planned");
    expect(f.asked("story").at(-1)!.prompt).toContain(story.figure);
    expect(planned.person!.images.cast).toEqual(none);
    expect(planned.person!.cast!.poses).not.toBeNull();
    const [first, second] = planned.plan!.drawings;
    await f.service.approve("project", id, {
      [first!.name]: first!.existing[0]!.id,
      [second!.name]: second!.existing[0]!.id,
    });
    await f.settled(id, "ready");
    expect(f.drawn().slice(made)).toEqual(["near"]);
    expect(await f.characters.list()).toHaveLength(1);
  });

  it("follows the technique of an existing drawing", async () => {
    const f = await studio();
    const { id, plan } = await f.until("planned");
    // An illustration from another part of the app can be used in any shape.
    const { existing } = plan!.drawings[0]!;
    expect(existing).toEqual([
      { id: "earlier", imageUrl: "/files/data/uploads/earlier.jpg" },
    ]);
    await f.service.approve("project", id, { photo1: "earlier" });
    const { person } = await f.settled(id, "cast");
    expect(person!.story!.look).toBe("水彩");
    expect(f.draw.mock.calls[0]![0]).toContain("watercolour");
    expect(f.draw.mock.calls[0]![1]).toHaveLength(1);
    expect(person!.images.film).toEqual({ needed: 2, max: 4 });
  });
});

describe("the film", () => {
  it("is measured, looked at, understood by someone new, and rendered page by page", async () => {
    const f = await studio();
    const cast = await f.until("cast");
    const { id } = cast;
    // All pages are measured at once; only the first one has somebody walking.
    const sideways = {
      ...measured,
      figure: { ...measured.figure, toward: [900, 950] },
    };
    f.queue.measure = [sideways, sideways, sideways];
    f.queue.review = [
      {
        remarks: "少し暗い。",
        pages: [
          {
            page: 1,
            fault: "too small",
            measured: {
              ...measured,
              figure: { ...measured.figure, feet: [400, 1000] },
            },
          },
        ],
      },
    ];
    f.queue.same = [
      {
        same: false,
        story: {
          ...story,
          pages: story.pages.map((p, i) => (i ? p : { ...p, words: ["待つ"] })),
        },
      },
    ];
    f.queue.tells = [{ tells: "散歩の話。" }];
    await f.service.approve("project", id, {});
    const ready = await f.settled(id, "ready");
    expect(f.drawn().slice(2)).toEqual(["place", "place", "near"]);
    expect(ready).toMatchObject({ imagesMade: 5, remarks: "少し暗い。" });
    expect(ready.videoUrl).toBeTruthy();
    // A walk nobody could walk is sent back in words.
    const again = f
      .asked("measure")
      .find((q) => /cannot be used/.test(q.prompt));
    expect(again!.prompt).toMatch(/degrees sideways/);
    // Nobody tells the viewer what the film is meant to say.
    for (const q of f.asked("tells").slice(1))
      expect(q.prompt).not.toContain(story.message);
    expect(ready.person).toMatchObject({
      seenAs: "待っていた人に気づく話。",
      story: { pages: [{ words: ["待つ"] }, {}, {}] },
    });
    // Every page begins on the last frame of the page before.
    const shots = f.renderer.clip.mock.calls.map(([shot]) => shot);
    expect(shots.map((s) => s.before !== null)).toEqual([false, true, true]);
    expect(shots[1]!.page.place.figure!.to[1]).toBeCloseTo(1, 1);
    expect(shots[2]!.near!.panels).toHaveLength(3);
    // The expression is hidden in this film, so the mouth is seen alone.
    expect(shots[2]!.page.near).toMatchObject({ alone: true });
    // The viewer sees where a walk begins, the feet, and where it ends.
    const { hops } = pageTimes(shots[0]!.page);
    const [first, feet, last] = f.renderer.stills.mock.calls
      .filter(([s, times]) => s.page.index === 0 && times.length === 3)
      .at(-1)![1] as [number, number, number];
    expect(first).toBeLessThan(hops[0]!.from);
    expect(feet).toBeGreaterThan(hops[0]!.from);
    expect(feet).toBeLessThan(hops[0]!.to);
    expect(last).toBeGreaterThan(hops[0]!.to);
    expect(f.join.mock.calls[0]![0].map((c) => `${Buffer.from(c)}`)).toEqual([
      "clip 1",
      "clip 2",
      "clip 3",
    ]);
  });

  it("draws the near picture another way when an eye shows, and stops with the reason", async () => {
    const f = await studio();
    const { id } = await f.until("cast");
    const eye = {
      ...{ impression: "odd", eyeVisible: true, damaged: false },
      ...{ samePerson: true, use: false, reason: "Half an iris shows." },
      remarks: "目が見えます。",
    };
    f.queue.nearCheck = [eye, eye];
    f.drawings.near = [
      await nearSheet(),
      await nearSheet(),
      await nearSheet([4, 4, 4]),
    ];
    await f.service.approve("project", id, {});
    const failed = await f.settled(id, "failed The near picture");
    expect(f.drawn().filter((d) => d === "near")).toHaveLength(3);
    expect(f.asked("near")[1]!.prompt).toContain("Half an iris shows.");
    expect(failed.error).toMatch(/mouth is the same/);
    expect(failed.person!.images).toMatchObject({
      cast: none,
      film: { needed: 1, max: 3 },
    });
    // The places are kept, so continuing draws only the near picture.
    await f.service.retry("project", id);
    await f.settled(id, "ready");
    expect(f.drawn().filter((d) => d === "place")).toHaveLength(2);
  });

  it("keeps an image that arrives after a stop", async () => {
    const f = await studio();
    const { id } = await f.until("cast");
    f.draw.mockImplementationOnce(async () => {
      f.service.cancel("project", id);
      return plain("#334455");
    });
    await f.service.approve("project", id, {});
    const stopped = await f.settled(id, "failed Stopped.");
    expect(stopped.imagesMade).toBe(3);
    expect(stopped.person!.images.film).toEqual({ needed: 2, max: 4 });
    await f.service.retry("project", id);
    expect((await f.settled(id, "ready")).imagesMade).toBe(5);
  });
});

describe("a change after watching", () => {
  it("renders only what changed and needs no image for words", async () => {
    const f = await studio();
    const { id, videoUrl } = await f.until("ready");
    f.renderer.clip.mockClear();
    f.draw.mockClear();
    const measures = f.asked("measure").length;
    f.queue.changed = [
      {
        ...{ ...story, said: "二枚目の言葉を変えました。", question: null },
        pages: story.pages.map((p, i) =>
          i === 1 ? { ...p, words: ["静かだ。"] } : p,
        ),
        places: [],
      },
    ];
    await f.service.revise("project", id, "二枚目を静かに");
    const ready = await f.settled(id, "ready");
    expect(f.draw).not.toHaveBeenCalled();
    expect(ready.videoUrl).not.toBe(videoUrl);
    expect(ready.person!.story!.pages[1]!.words).toEqual(["静かだ。"]);
    expect(ready.person!.talk.at(-1)!.text).toBe("二枚目の言葉を変えました。");
    // No place changed, and the first page is still the same clip.
    expect(f.asked("measure")).toHaveLength(measures);
    expect(f.renderer.clip.mock.calls.map(([s]) => s.page.index)).toEqual([
      1, 2,
    ]);
  });

  it("measures a page again when only its picture should change", async () => {
    const f = await studio();
    const { id } = await f.until("ready");
    const measures = f.asked("measure").length;
    f.queue.changed = [
      {
        ...{ ...story, said: "手前に。", question: null },
        places: [{ page: 1, wish: "The person stands nearer." }],
      },
    ];
    await f.service.revise("project", id, "もっと手前に");
    await f.settled(id, "ready");
    const asked = f.asked("measure").slice(measures);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.prompt).toContain("The person stands nearer.");
    expect(asked[0]!.prompt).toContain('"feet":[300,900]');
  });

  it("asks before a change draws anything, and can be dropped", async () => {
    const f = await studio();
    const { id, videoUrl } = await f.until("ready");
    f.draw.mockClear();
    const otherPage = {
      ...{ ...story, said: "近くの絵を一枚目へ。", question: null },
      pages: [
        page({ closeUp: { says: ["いた。"], endsOn: "open, in surprise" } }),
        page({ photo: 1 }),
        page(),
      ],
      places: [],
    };
    const count = async () =>
      JSON.stringify(f.repository.list("project")).match(/near-\d-/g)!.length;
    f.queue.changed = [otherPage, otherPage];
    await f.service.revise("project", id, "最初に近くを");
    const waiting = await f.settled(id, "ready");
    expect(waiting.person!.pending!.reply).toBe("近くの絵を一枚目へ。");
    expect(waiting.person!.images).toMatchObject({
      cast: none,
      film: { needed: 1, max: 3 },
    });
    expect([f.draw.mock.calls.length, waiting.videoUrl]).toEqual([0, videoUrl]);
    await f.service.decline("project", id);
    const dropped = await f.settled(id, "ready");
    expect(dropped.person!.pending).toBeNull();
    expect(dropped.person!.story!.pages[2]!.says).toEqual(["いたんだね。"]);

    await f.service.revise("project", id, "最初に近くを");
    await f.settled(id, "ready");
    await f.service.approve("project", id, {});
    const ready = await f.settled(id, "ready");
    expect(f.drawn()).toEqual(["near"]);
    expect(ready.person!.story!.pages[0]!.says).toEqual(["いた。"]);
    expect(await count()).toBe(3);
  });

  it("keeps the old film and what was drawn when a change fails", async () => {
    const f = await studio();
    const { id, videoUrl } = await f.until("ready");
    f.queue.changed = [
      {
        ...story,
        technique: "ink",
        said: "墨で。",
        question: null,
        places: [],
      },
    ];
    await f.service.revise("project", id, "墨の絵に");
    const waiting = await f.settled(id, "ready");
    expect(waiting.person!.images).toMatchObject({
      cast: { needed: 1, max: 2 },
      film: { needed: 3, max: 5 },
    });
    f.renderer.clip.mockRejectedValueOnce(new Error("no space left"));
    await f.service.approve("project", id, {});
    const kept = await f.settled(id, "ready no space left");
    expect(kept.videoUrl).toBe(videoUrl);
    expect(kept.person!.story!.look).toBe(story.look);
    // Everything is drawn; going on costs nothing.
    expect(kept.person!.images).toMatchObject({ cast: none, film: none });
    const made = f.draw.mock.calls.length;
    await f.service.approve("project", id, {});
    const ready = await f.settled(id, "ready");
    expect(ready.person!.pending).toBeNull();
    expect(f.draw.mock.calls).toHaveLength(made);
    expect(ready.videoUrl).not.toBe(videoUrl);
  });

  it("only answers when nothing has to change", async () => {
    const f = await studio();
    const { id, videoUrl } = await f.until("ready");
    f.queue.changed = [
      { ...story, said: "どの場面ですか。", question: null, places: [] },
    ];
    await f.service.revise("project", id, "なんとなく違う");
    const ready = await f.settled(id, "ready");
    expect(ready.videoUrl).toBe(videoUrl);
    expect(ready.person!.pending).toBeNull();
    expect(ready.person!.talk.at(-1)!.text).toBe("どの場面ですか。");
  });
});
