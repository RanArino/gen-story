import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eachPose, type PoseShape } from "@gen-story/domain";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CharacterLibrary } from "./characters.js";

let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "characters-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const shape: PoseShape = { width: 300, height: 900, x: 150, y: 880, tall: 860 };
const drawn = (technique: string) => ({
  look: `look ${technique}`,
  technique,
  poses: eachPose(() => shape),
  bodies: eachPose((n) => Buffer.from(`${technique} ${n}`)),
});
const person = { who: "旅人", figure: "a traveller", savedAt: "2026-12-25" };

it("saves a person with every technique they were drawn in", async () => {
  const library = new CharacterLibrary(root);
  expect(await library.list()).toEqual([]);
  const slug = await library.save(
    "Quiet Traveller!",
    person,
    Buffer.from("sheet"),
    drawn("pencil"),
  );
  expect(slug).toBe("quiet-traveller");
  await library.addStyle(slug, drawn("ink"));
  const [saved] = await library.list();
  expect(saved).toMatchObject({ slug, ...person });
  expect(saved!.styles.map((s) => [s.id, s.technique])).toEqual([
    ["1", "pencil"],
    ["2", "ink"],
  ]);
  expect(saved!.styles[1]!.poses.walkA).toEqual(shape);
  expect(`${await library.sheet(slug)}`).toBe("sheet");
  expect(`${(await library.poses(slug, "2")).stand}`).toBe("ink stand");
});

it("never overwrites a person and never leaves its own folder", async () => {
  const library = new CharacterLibrary(root);
  const save = () =>
    library.save("a", person, Buffer.from("s"), drawn("pencil"));
  expect([await save(), await save()]).toEqual(["a", "a-2"]);
  expect((await readdir(root)).sort()).toEqual(["a", "a-2"]);
  expect(() => library.sheet("../a")).toThrow("Unknown saved person.");
  await expect(library.poses("a", "../1")).rejects.toThrow("Unknown drawing");
  // One broken folder does not hide the others.
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await writeFile(join(root, "a", "character.json"), "{");
  expect((await library.list()).map((c) => c.slug)).toEqual(["a-2"]);
  warn.mockRestore();
});
