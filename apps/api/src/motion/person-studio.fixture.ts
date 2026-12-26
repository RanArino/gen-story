import { eachPose, type Story, type StoryPage } from "@gen-story/domain";
import {
  CharacterLibrary,
  MotionLibrary,
} from "@gen-story/infrastructure/motion";
import sharp from "sharp";
import { expect, vi } from "vitest";
import type { MotionAgent, MotionQuestion } from "./agent";
import { motionProject, plain } from "./motion-project.fixture";
import type { PersonRenderer } from "./person-run";
import { SqliteMotionPieceRepository } from "./repository";
import { MotionService, type DrawImage } from "./service";

export const page = (change: Partial<StoryPage> = {}): StoryPage => ({
  photo: 0,
  action: "stand",
  words: ["橋の上で"],
  closeUp: null,
  adds: "ひとりでいる",
  ...change,
});
export const story: Story = {
  title: "先を歩く人",
  message: "ひとりだと思っていた人が、待たれていたと知る。",
  change: "もうひとりではない。",
  look: "色えんぴつ",
  who: "三十歳くらいの人",
  technique: "coloured pencil",
  figure: "a slim adult in a navy jacket",
  pages: [
    page({ action: "walkAwayAndStop" }),
    page({ photo: 1, action: "lookUp", words: ["だれもいない。"] }),
    page({ closeUp: { says: ["いたんだね。"], endsOn: "a small smile" } }),
  ],
};

type Box = [x: number, y: number, width: number, height: number, fill: string];
const picture = (width: number, height: number, boxes: Box[], paper?: string) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${paper ? `<rect width="100%" height="100%" fill="${paper}"/>` : ""}${boxes.map(([x, y, w, h, fill]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`).join("")}</svg>`,
    ),
  )
    .png()
    .toBuffer();
/** Figures in a row on a transparent sheet, each with a head on a body. */
export const poseSheet = (heights = [200, 200, 200, 200, 200], wide = 60) =>
  picture(
    600,
    260,
    heights.flatMap((h, i): Box[] => [
      [i * 120 + 45, 230 - h, 30, 40, "#402010"],
      [i * 120 + 60 - wide / 2, 270 - h, wide, h - 40, "#203050"],
    ]),
  );
/** Three equal panels whose mouths differ. */
export const nearSheet = (mouths = [4, 26, 10], shift = 0) =>
  picture(
    900,
    600,
    mouths.flatMap((height, i): Box[] => {
      const left = i * (300 + shift);
      return [
        [left + 60, 40, 180, 330, "#d8a070"],
        [left + 30, 370, 240, 230, "#203050"],
        [left + 120, 280, 70, height, "#701010"],
      ];
    }),
    "#90a0b0",
  );

export const measured = {
  horizon: 500,
  figure: {
    why: "path",
    feet: [300, 900],
    head: 500,
    toward: [300, 1300] as number[] | null,
    ahead: null as number[] | null,
  },
  light: {
    ...{ tint: [1, 1, 1], side: 0.2, rim: null, night: false },
    ...{ shadowLean: 0.5, shadowStrength: 0.4 },
  },
  ...{ leaves: [[0, 0, 200, 0, 200, 200]], water: [], sky: [], lamps: [] },
};

/** Tells the questions apart by the fields of the answer they ask for. */
function kindOf({ schema }: MotionQuestion) {
  const has = (...keys: string[]) =>
    keys.every((key) => key in (schema.properties as object));
  if (has("same")) return "same";
  if (has("tells")) return "tells";
  if (has("said", "places")) return "changed";
  if (has("said", "pages")) return "revised";
  if (has("said")) return "recast";
  if (has("soles")) return "poses";
  if (has("speaks")) return "near";
  if (has("eyeVisible")) return "nearCheck";
  if (has("horizon")) return "measure";
  if (has("remarks")) return "review";
  return has("pages") ? "story" : "technique";
}

export async function personStudio() {
  const { deps, db, root, close } = await motionProject();
  const { who, figure, look, technique } = story;
  const usual: Record<string, unknown> = {
    story: { ...story, slug: "the-one-ahead", question: "最後は笑いますか。" },
    revised: { ...story, said: "最後を変えました。", question: null },
    changed: { ...story, said: "変えました。", question: null, places: [] },
    recast: { who, figure, look, technique, said: "描き直します。" },
    tells: { tells: "待っていた人に気づく話。" },
    same: { same: true, story: null },
    technique: { look: "水彩", technique: "watercolour" },
    poses: {
      ...{ soles: ["right", "left"], eyeVisible: false },
      ...{ faults: [], remarks: "" },
    },
    near: { way: "frame-below-eyes", speaks: true, prompt: "very near" },
    nearCheck: {
      ...{ impression: "calm", eyeVisible: false, damaged: false },
      ...{ samePerson: true, use: true, reason: "good" },
      remarks: "",
    },
    measure: measured,
    review: { remarks: "", pages: [] },
  };
  /** Answers that come before the usual one. */
  const queue: Record<string, unknown[]> = {};
  const asked = (kind: string) =>
    ask.mock.calls.map(([q]) => q).filter((q) => kindOf(q) === kind);
  const ask = vi.fn<MotionAgent["ask"]>(async (question) => {
    question.signal?.throwIfAborted();
    const kind = kindOf(question);
    const value = queue[kind]?.shift() ?? usual[kind];
    if (value instanceof Error) throw value;
    return { value: structuredClone(value), model: "stub" };
  });

  const drawnAs = (prompt: string) =>
    /five times in one row/.test(prompt)
      ? "poses"
      : /character model sheet/.test(prompt)
        ? "sheet"
        : /Draw the place empty/.test(prompt)
          ? "place"
          : "near";
  const drawings: Record<string, (Buffer | Error)[]> = {};
  const draw = vi.fn<DrawImage>(async (prompt) => {
    const kind = drawnAs(prompt);
    const next = drawings[kind]?.shift();
    if (next instanceof Error) throw next;
    if (next) return next;
    if (kind === "poses") return poseSheet();
    return kind === "near" ? nearSheet() : plain("#445566");
  });
  const drawn = () => draw.mock.calls.map(([prompt]) => drawnAs(prompt));

  const frame = await plain("#eeeeee", 1080, 1440);
  let made = 0;
  const renderer = {
    stills: vi.fn<PersonRenderer["stills"]>(async (_, times) =>
      times.map(() => frame),
    ),
    clip: vi.fn<PersonRenderer["clip"]>(async () => ({
      video: Buffer.from(`clip ${++made}`),
      last: await plain(`rgb(${made * 9 + 100},90,90)`, 1080, 1440),
    })),
  };
  const join = vi.fn<PersonRenderer["join"]>(async (clips) =>
    Buffer.from(clips.map((c) => `${Buffer.from(c)}`).join("+")),
  );
  const repository = new SqliteMotionPieceRepository(db);
  const characters = new CharacterLibrary(`${root}/people`);
  const service = new MotionService(
    ...([deps, repository, new MotionLibrary(root), characters] as const),
    ...([{ ask }, draw, () => true] as const),
    { stills: vi.fn(), clip: vi.fn(), join, person: renderer },
  );
  const settled = (id: string, state: string) =>
    vi.waitFor(
      async () => {
        const piece = (await service.studio("project")).pieces.find(
          (p) => p.id === id,
        )!;
        expect(piece.progress).toBeNull();
        // A state alone means that nothing went wrong.
        const told = `${piece.state} ${piece.error ?? ""}`.trim();
        expect(told.slice(0, state.includes(" ") ? state.length : 200)).toBe(
          state,
        );
        return piece;
      },
      { timeout: 15_000, interval: 25 },
    );
  const create = (character: string | null = null) =>
    service.createWithPerson("project", {
      ...{ photoIds: ["a", "b"], line: "待っていた" },
      ...{ expression: "hide", character },
    });
  /** A film up to a state, with everything going well. */
  const until = async (state: "planned" | "cast" | "ready") => {
    const { id } = await create();
    let piece = await settled(id, "planned");
    if (state === "planned") return piece;
    await service.approve("project", id, {});
    piece = await settled(id, "cast");
    if (state === "cast") return piece;
    await service.approve("project", id, {});
    return settled(id, "ready");
  };
  return {
    ...{ service, repository, characters, deps, close, eachPose },
    ...{ ask, asked, queue, draw, drawn, drawings, renderer, join },
    ...{ settled, create, until },
  };
}
