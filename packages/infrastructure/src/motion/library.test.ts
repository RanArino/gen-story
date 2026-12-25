import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { motionProblems } from "@gen-story/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionLibrary, photosNeeded } from "./library.js";
import {
  filmSoundEvents,
  soundEvents,
  synthesizeMotionSound,
} from "./sound.js";

let root: string;
beforeEach(() => (root = mkdtempSync(join(tmpdir(), "motions-"))));
afterEach(() => rmSync(root, { recursive: true, force: true }));
const extra = { parent: null, savedAt: "2026-12-25T00:00:00.000Z" };

describe("the shipped motions", () => {
  it("are complete, audible and carry no picture of the owner", async () => {
    const motions = await new MotionLibrary(root).list();
    expect(motions.map((m) => [m.slug, photosNeeded(m.motion)])).toEqual([
      ["ink-eyes-open", 2],
      ["watercolor-long-day", 3],
      ["watercolor-relay", 1],
      ["woodblock-night-lights", 1],
    ]);
    for (const { motion, guide, hasPreview } of motions) {
      expect(motionProblems(motion)).toEqual([]);
      expect(soundEvents(motion).length).toBeGreaterThan(5);
      expect(guide).toContain("How to place it on new photos");
      expect(hasPreview).toBe(false);
    }
  });
  it("sound the same every time", async () => {
    const { motion } = (await new MotionLibrary(root).get("ink-eyes-open"))!;
    const scene = { motion, seconds: motion.seconds };
    const first = synthesizeMotionSound([scene]);
    expect(first.equals(synthesizeMotionSound([scene]))).toBe(true);
  }, 30_000);
});

describe("the sound of a film", () => {
  it("follows each scene and leaves out what the photo does not have", async () => {
    const { motion } = (await new MotionLibrary(root).get("watercolor-relay"))!;
    const river = (m: typeof motion) =>
      filmSoundEvents([{ motion: m, seconds: m.seconds }]).filter(
        (e) => e.sound.each === "river",
      );
    expect(river(motion)).toEqual([]);
    const withRiver = {
      ...motion,
      params: motion.params.map((p) =>
        p.name === "river" ? { ...p, values: [[0, 0, 9, 0, 9, 9]] } : p,
      ),
    };
    expect(river(withRiver)).toHaveLength(1);
    // The second scene is twice as slow: its sounds stay with its pictures.
    const one = soundEvents(motion);
    const two = filmSoundEvents([
      { motion, seconds: motion.seconds },
      { motion, seconds: motion.seconds * 2 },
    ]);
    expect(two[one.length]!.start).toBeCloseTo(
      motion.seconds + one[0]!.start * 2,
    );
  });
});

describe("MotionLibrary", () => {
  it("returns a saved motion unchanged, with its preview and parent", async () => {
    const library = new MotionLibrary(root);
    const { motion } = (await library.get("ink-eyes-open"))!;
    const slug = await library.save(
      "Ink Eyes!",
      motion,
      { ...extra, parent: "ink-eyes-open" },
      { video: Buffer.from("film") },
    );
    const saved = await library.get(slug);
    expect(saved).toMatchObject({
      slug: "ink-eyes",
      builtIn: false,
      parent: "ink-eyes-open",
      hasPreview: true,
      motion,
    });
    expect(saved!.motion).toEqual(motion);
    expect(await library.file(slug, "preview.mp4")).toBe(
      join(root, slug, "preview.mp4"),
    );
  });
  it("never overwrites an existing motion, shipped ones included", async () => {
    const library = new MotionLibrary(root);
    const { motion } = (await library.get("ink-eyes-open"))!;
    expect([
      await library.save("ink-eyes-open", motion, extra, {}),
      await library.save("ink-eyes-open", motion, extra, {}),
    ]).toEqual(["ink-eyes-open-2", "ink-eyes-open-3"]);
  });
  it("keeps working when one folder was broken by hand", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mkdirSync(join(root, "broken"));
    writeFileSync(join(root, "broken", "motion.json"), "{");
    expect(await new MotionLibrary(root).list()).toHaveLength(4);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
  it("refuses names that leave its folder", async () => {
    await expect(new MotionLibrary(root).get("../secret")).rejects.toThrow();
    expect(existsSync(join(root, "../secret"))).toBe(false);
  });
});
