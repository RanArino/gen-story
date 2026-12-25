// Saved motions are plain folders, so a person or a coding agent can read and edit them:
//   SKILL.md            when it fits and how to place it on new photos
//   motion.json         pictures, params, maps and sounds
//   shaders/*.glsl      the motion itself
//   preview.mp4/.jpg    the film it came from;  style.jpg  one of its drawings
import { existsSync } from "node:fs";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isRepeatable, motionProblems, type Motion } from "@gen-story/domain";

const BUILT_IN = fileURLToPath(
  new URL("../../assets/motions/", import.meta.url),
);
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export type SavedMotion = {
  slug: string;
  builtIn: boolean;
  motion: Motion;
  /** SKILL.md as it is on disk, including the owner's edits. */
  guide: string;
  /** The saved motion this one was developed from. */
  parent: string | null;
  savedAt: string | null;
  hasPreview: boolean;
};
type Files = { video?: Uint8Array; poster?: Uint8Array; style?: Uint8Array };

function guideFor(slug: string, m: Motion): string {
  const placed = m.params
    .filter((p) => p.picture !== null)
    .map(
      (p) => `- \`${p.name}\` (${p.kind}, on \`${p.picture}\`): ${p.meaning}`,
    );
  const cues = m.params
    .filter((p) => p.kind === "cue")
    .sort((a, b) => a.values[0]![0]! - b.values[0]![0]!)
    .map((p) => `- ${p.values[0]![0]} s \`${p.name}\`: ${p.meaning}`);
  return `---
name: ${slug}
description: ${JSON.stringify(
    [m.title, m.feeling, m.style, m.motion]
      .map((line) => line.replace(/[。.\s]+$/, ""))
      .join("。"),
  )}
---

# ${m.title}

- **Feeling:** ${m.feeling}
- **Style:** ${m.style}
- **Motion:** ${m.motion}
- **Sound:** ${m.sound}
- **Photos needed:** ${isRepeatable(m) ? "any number; the motion is repeated for each" : photosNeeded(m)}

## How to place it on new photos

${m.howToPlace.trim()}

## What never changes

${isRepeatable(m) ? "The shaders, the arrival maps, the times, the colours and the sound design, for every photo of a film" : "The shaders, the arrival maps and the sound design"}. Reuse changes parameter values and what the drawings show, nothing else.

## Measured on each new drawing

${placed.join("\n") || "Nothing."}

## Timeline

${cues.join("\n")}
`;
}

/** One sound, value row or picture per line, so two placements are easy to compare. */
function readableJson(value: unknown, indent = ""): string {
  const nested = (v: unknown) =>
    typeof v === "object" && v !== null && Object.values(v).some(isObject);
  const isObject = (v: unknown) => typeof v === "object" && v !== null;
  const line = JSON.stringify(value);
  const flat =
    line.length <= 160 ||
    !isObject(value) ||
    (Array.isArray(value)
      ? !value.some(isObject)
      : !Object.values(value as object).some(nested));
  if (flat) return line;
  const inner = `${indent}  `;
  const lines = Array.isArray(value)
    ? value.map((v) => inner + readableJson(v, inner))
    : Object.entries(value as object).map(
        ([k, v]) => `${inner}${JSON.stringify(k)}: ${readableJson(v, inner)}`,
      );
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  return `${open}\n${lines.join(",\n")}\n${indent}${close}`;
}

/** How many different photos a motion uses. */
export function photosNeeded(m: Motion): number {
  return Math.max(...m.pictures.map((p) => p.photo)) + 1;
}

async function readFolder(folder: string, slug: string, builtIn: boolean) {
  const read = (name: string) => readFile(join(folder, name), "utf8");
  const stored = JSON.parse(await read("motion.json")) as Motion & {
    parent?: string | null;
    savedAt?: string | null;
  };
  const { parent = null, savedAt = null, ...motion } = stored;
  motion.common = await read("shaders/common.glsl");
  for (const pass of motion.passes)
    pass.glsl = await read(`shaders/${pass.name}.glsl`);
  const problems = motionProblems(motion);
  if (problems.length) throw new Error(problems.join(" "));
  return {
    slug,
    builtIn,
    motion,
    guide: await read("SKILL.md"),
    parent,
    savedAt,
  };
}

export async function writeMotionFolder(
  folder: string,
  slug: string,
  motion: Motion,
  extra: { parent?: string | null; savedAt?: string | null } = {},
  files: Files = {},
): Promise<void> {
  await mkdir(join(folder, "shaders"), { recursive: true });
  const text = (name: string, body: string) =>
    writeFile(join(folder, name), body.endsWith("\n") ? body : `${body}\n`);
  const data = {
    ...motion,
    ...extra,
    common: "",
    passes: motion.passes.map((p) => ({ ...p, glsl: "" })),
  };
  await text("motion.json", readableJson(data));
  await text("SKILL.md", guideFor(slug, motion));
  await text("shaders/common.glsl", motion.common.trim());
  for (const pass of motion.passes)
    await text(`shaders/${pass.name}.glsl`, pass.glsl.trim());
  if (files.video) await writeFile(join(folder, "preview.mp4"), files.video);
  if (files.poster) await writeFile(join(folder, "preview.jpg"), files.poster);
  if (files.style) await writeFile(join(folder, "style.jpg"), files.style);
}

export class MotionLibrary {
  constructor(
    private readonly root: string,
    private readonly builtInRoot = BUILT_IN,
  ) {}

  private folder(slug: string) {
    if (!SLUG.test(slug)) throw new Error("Unknown saved motion.");
    return join(this.root, slug);
  }

  async list(): Promise<SavedMotion[]> {
    const names = async (root: string) =>
      existsSync(root)
        ? (await readdir(root, { withFileTypes: true }))
            .filter((e) => e.isDirectory() && SLUG.test(e.name))
            .map((e) => e.name)
        : [];
    const slugs = new Set([
      ...(await names(this.root)),
      ...(await names(this.builtInRoot)),
    ]);
    const found = await Promise.all(
      [...slugs].map((slug) =>
        this.get(slug).catch((error: unknown) => {
          // A hand-edited folder may be broken; the others must stay usable.
          console.warn(`[motion] "${slug}" cannot be read: ${String(error)}`);
          return null;
        }),
      ),
    );
    return found
      .filter((m): m is SavedMotion => m !== null)
      .sort(
        (a, b) =>
          (b.savedAt ?? "").localeCompare(a.savedAt ?? "") ||
          a.slug.localeCompare(b.slug),
      );
  }

  async get(slug: string): Promise<SavedMotion | null> {
    const own = this.folder(slug);
    const hasPreview = existsSync(join(own, "preview.mp4"));
    if (existsSync(join(own, "motion.json")))
      return { ...(await readFolder(own, slug, false)), hasPreview };
    const shipped = join(this.builtInRoot, slug);
    return existsSync(join(shipped, "motion.json"))
      ? { ...(await readFolder(shipped, slug, true)), hasPreview }
      : null;
  }

  /** Returns the final slug; an existing motion is never overwritten. */
  async save(
    wanted: string,
    motion: Motion,
    extra: { parent: string | null; savedAt: string },
    files: Files,
  ): Promise<string> {
    const base =
      wanted
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60)
        .replace(/-+$/, "") || "motion";
    let slug = base;
    for (
      let n = 2;
      existsSync(this.folder(slug)) || existsSync(join(this.builtInRoot, slug));
      n++
    )
      slug = `${base}-${n}`;
    const draft = join(this.root, `.saving-${process.pid}-${slug}`);
    try {
      await writeMotionFolder(draft, slug, motion, extra, files);
      await rename(draft, this.folder(slug));
    } finally {
      await rm(draft, { recursive: true, force: true });
    }
    return slug;
  }

  /** The finished film of a built-in motion becomes its preview, because none is shipped. */
  async addPreview(slug: string, files: Files): Promise<void> {
    const folder = this.folder(slug);
    await mkdir(folder, { recursive: true });
    if (files.video) await writeFile(join(folder, "preview.mp4"), files.video);
    if (files.poster)
      await writeFile(join(folder, "preview.jpg"), files.poster);
    if (files.style) await writeFile(join(folder, "style.jpg"), files.style);
  }

  /** Path of a preview file, or null. */
  async file(
    slug: string,
    name: "preview.mp4" | "preview.jpg" | "style.jpg",
  ): Promise<string | null> {
    const path = join(this.folder(slug), name);
    return (await stat(path).catch(() => null))?.isFile() ? path : null;
  }

  async remove(slug: string): Promise<void> {
    await rm(this.folder(slug), { recursive: true, force: true });
  }
}
