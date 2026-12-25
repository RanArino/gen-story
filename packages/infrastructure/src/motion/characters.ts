// Saved people are plain folders, beside the saved motions:
//   character.json              who it is, in words
//   sheet.png                   the person from four sides
//   styles/<n>/set.json         one drawing technique, with the size of each pose
//   styles/<n>/<pose>.png       the transparent poses
import { existsSync } from "node:fs";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import {
  eachPose,
  POSES,
  type PoseName,
  type PoseShape,
} from "@gen-story/domain";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export type CharacterStyle = {
  /** In the creator's language, and for the draughtsman. */
  look: string;
  technique: string;
  poses: Record<PoseName, PoseShape>;
};
export type SavedCharacter = {
  slug: string;
  who: string;
  figure: string;
  savedAt: string;
  styles: (CharacterStyle & { id: string })[];
};
export type PoseBodies = Record<PoseName, Uint8Array>;
type Drawn = CharacterStyle & { bodies: PoseBodies };

const names = async (folder: string, wanted: RegExp) =>
  existsSync(folder)
    ? (await readdir(folder, { withFileTypes: true }))
        .filter((e) => e.isDirectory() && wanted.test(e.name))
        .map((e) => e.name)
    : [];
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export class CharacterLibrary {
  constructor(private readonly root: string) {}

  private folder(slug: string) {
    if (!SLUG.test(slug)) throw new Error("Unknown saved person.");
    return join(this.root, slug);
  }

  async list(): Promise<SavedCharacter[]> {
    const found = await Promise.all(
      (await names(this.root, SLUG)).map((slug) =>
        this.get(slug).catch((error: unknown) => {
          // A hand-edited folder may be broken; the others must stay usable.
          console.warn(`[motion] "${slug}" cannot be read: ${String(error)}`);
          return null;
        }),
      ),
    );
    return found
      .filter((c): c is SavedCharacter => c !== null)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  async get(slug: string): Promise<SavedCharacter | null> {
    const folder = this.folder(slug);
    if (!existsSync(join(folder, "character.json"))) return null;
    const read = async (path: string) =>
      JSON.parse(await readFile(join(folder, path), "utf8")) as unknown;
    const styles = await names(join(folder, "styles"), /^\d+$/);
    return {
      ...((await read("character.json")) as Omit<SavedCharacter, "styles">),
      slug,
      styles: await Promise.all(
        styles
          .sort((a, b) => Number(a) - Number(b))
          .map(async (id) => ({
            ...((await read(`styles/${id}/set.json`)) as CharacterStyle),
            id,
          })),
      ),
    };
  }

  sheet(slug: string): Promise<Buffer> {
    return readFile(join(this.folder(slug), "sheet.png"));
  }
  async poses(slug: string, style: string): Promise<PoseBodies> {
    if (!/^\d+$/.test(style)) throw new Error("Unknown drawing style.");
    const folder = join(this.folder(slug), "styles", style);
    const bodies = await Promise.all(
      POSES.map((name) => readFile(join(folder, `${name}.png`))),
    );
    return eachPose((_, i) => bodies[i]!);
  }

  private async writeStyle(folder: string, { bodies, ...style }: Drawn) {
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "set.json"), json(style));
    for (const name of POSES)
      await writeFile(join(folder, `${name}.png`), bodies[name]);
  }
  /** Written beside its place and then moved, so nobody sees half a folder. */
  private async place(folder: string, write: (draft: string) => Promise<void>) {
    const draft = join(this.root, `.saving-${process.pid}-${Date.now()}`);
    try {
      await write(draft);
      await mkdir(join(folder, ".."), { recursive: true });
      await rename(draft, folder);
    } finally {
      await rm(draft, { recursive: true, force: true });
    }
  }

  /** Returns the final slug; a saved person is never overwritten. */
  async save(
    wanted: string,
    person: Pick<SavedCharacter, "who" | "figure" | "savedAt">,
    sheet: Uint8Array,
    style: Drawn,
  ): Promise<string> {
    const base =
      wanted
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "person";
    let slug = base;
    for (let n = 2; existsSync(this.folder(slug)); n++) slug = `${base}-${n}`;
    await this.place(this.folder(slug), async (draft) => {
      await this.writeStyle(join(draft, "styles", "1"), style);
      await writeFile(join(draft, "sheet.png"), sheet);
      const { who, figure, savedAt } = person;
      await writeFile(
        join(draft, "character.json"),
        json({ who, figure, savedAt }),
      );
    });
    return slug;
  }

  /** The same person, drawn in another technique. */
  async addStyle(slug: string, style: Drawn): Promise<void> {
    const saved = await this.get(slug);
    if (!saved) throw new Error("The saved person is no longer available.");
    const id = Math.max(0, ...saved.styles.map((s) => Number(s.id))) + 1;
    await this.place(join(this.folder(slug), "styles", `${id}`), (draft) =>
      this.writeStyle(draft, style),
    );
  }
}
