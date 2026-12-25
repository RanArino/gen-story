import type { Story, StoryPage } from "@gen-story/domain";
import { MotionLibrary } from "@gen-story/infrastructure/motion";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MotionAgent, MotionQuestion } from "./agent";
import { motionProject, plain } from "./motion-project.fixture";
import { SqliteMotionPieceRepository } from "./repository";
import { MotionService, type DrawImage } from "./service";

vi.setConfig({ testTimeout: 30_000 });
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

const page = (change: Partial<StoryPage> = {}): StoryPage => ({
  photo: 0,
  action: "stand",
  words: ["橋の上で"],
  closeUp: null,
  adds: "ひとりでいる",
  ...change,
});
const story: Story = {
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

async function fixture() {
  const { deps, db, root, close } = await motionProject();
  cleanups.push(close);
  const queue: Record<string, unknown[]> = {};
  /** Answers by the first field of the schema that tells the questions apart. */
  const usual: Record<string, unknown> = {
    story: { ...story, slug: "the-one-ahead", question: "最後は笑いますか。" },
    revised: { ...story, said: "最後を変えました。", question: null },
    tells: { tells: "待っていた人に気づく話。" },
    same: { same: true, story: null },
  };
  const kindOf = ({ schema }: MotionQuestion) => {
    const has = (key: string) => key in (schema.properties as object);
    return has("same")
      ? "same"
      : has("tells")
        ? "tells"
        : has("said")
          ? "revised"
          : "story";
  };
  const asked = (kind: string) =>
    ask.mock.calls.map(([q]) => q).filter((q) => kindOf(q) === kind);
  const ask = vi.fn<MotionAgent["ask"]>(async (question) => {
    const kind = kindOf(question);
    const value = queue[kind]?.shift() ?? usual[kind];
    if (value instanceof Error) throw value;
    return { value: structuredClone(value), model: "stub" };
  });
  const draw = vi.fn<DrawImage>(async () => plain("#445566"));
  const repository = new SqliteMotionPieceRepository(db);
  const service = new MotionService(
    deps,
    repository,
    new MotionLibrary(root),
    { ask },
    draw,
    () => true,
  );
  const settled = (id: string, state: string) =>
    vi.waitFor(
      async () => {
        const piece = (await service.studio("project")).pieces.find(
          (p) => p.id === id,
        )!;
        expect(piece.progress).toBeNull();
        expect(`${piece.state} ${piece.error ?? ""}`).toContain(state);
        return piece;
      },
      { timeout: 15_000, interval: 25 },
    );
  const create = () =>
    service.createWithPerson("project", {
      photoIds: ["a", "b"],
      line: "待っていた",
      expression: "hide",
    });
  return { service, repository, draw, asked, queue, settled, create };
}

describe("the story of a film with a person", () => {
  it("is agreed in words and tried on someone who does not know the message", async () => {
    const f = await fixture();
    const { id } = await f.create();
    const piece = await f.settled(id, "planned");
    expect(piece).toMatchObject({
      mode: "person",
      person: {
        expression: "hide",
        heardAs: "待っていた人に気づく話。",
        talk: [{ by: "ai", text: "最後は笑いますか。" }],
        story: {
          message: story.message,
          pages: [
            { photoId: "a", says: null },
            { photoId: "b" },
            { photoId: "a", says: ["いたんだね。"] },
          ],
        },
      },
    });
    const [reader] = f.asked("tells");
    expect(reader!.prompt).toContain("いたんだね。");
    for (const secret of [story.message, story.title, story.change])
      expect(reader!.prompt).not.toContain(secret);
    expect(f.asked("story")[0]!.prompt).toContain("待っていた");
    expect(f.draw).not.toHaveBeenCalled();
  });

  it("is sent back with concrete faults, and corrected when it is misunderstood", async () => {
    const f = await fixture();
    f.queue.story = [
      {
        ...story,
        slug: "x",
        question: null,
        pages: [
          page({ words: ["とても長くて入りきらない言葉"] }),
          page({ closeUp: { says: ["あ"], endsOn: "calm" } }),
          page({ closeUp: { says: ["あ"], endsOn: "calm" } }),
        ],
      },
    ];
    f.queue.tells = [{ tells: "散歩の話。" }];
    const clearer = {
      ...story,
      pages: story.pages.map((p) => ({ ...p, words: ["待っていた。"] })),
    };
    f.queue.same = [{ same: false, story: clearer }];
    const { id } = await f.create();
    const { person } = await f.settled(id, "planned");
    const again = f.asked("story")[1]!.prompt;
    expect(again).toMatch(/Photo 1 is not used/);
    expect(again).toMatch(/Only one page/);
    expect(again).toMatch(/9 fit in a line/);
    expect(f.asked("same")[0]!.prompt).toContain("散歩の話。");
    // The corrected text is read again by someone who does not know it.
    expect(f.asked("tells")).toHaveLength(2);
    expect(person!.story!.pages[0]!.words).toEqual(["待っていた。"]);
    expect(person!.heardAs).toBe("待っていた人に気づく話。");
  });

  it("changes with the creator's answer and stays when an answer fails", async () => {
    const f = await fixture();
    const { id } = await f.create();
    await f.settled(id, "planned");
    f.queue.revised = [new Error("no answer")];
    await f.service.revise("project", id, "会えないままにして");
    const kept = await f.settled(id, "planned no answer");
    expect(kept.person!.story!.message).toBe(story.message);
    expect(kept.person!.talk).toHaveLength(1);

    f.queue.revised = [
      {
        ...story,
        message: "会えなかった。",
        said: "会えないままにしました。",
        question: null,
      },
    ];
    await f.service.revise("project", id, "会えないままにして");
    const { person } = await f.settled(id, "planned");
    expect(f.asked("revised").at(-1)!.prompt).toContain("会えないままにして");
    expect(person!.story!.message).toBe("会えなかった。");
    expect(person!.talk.slice(1)).toEqual([
      { by: "creator", text: "会えないままにして" },
      { by: "ai", text: "会えないままにしました。" },
    ]);
    expect(f.draw).not.toHaveBeenCalled();
  });

  it("reads a film from before people could appear as a film of places", async () => {
    const f = await fixture();
    const { id } = await f.create();
    await f.settled(id, "planned");
    const { mode, person, ...older } = f.repository.find("project", id)!;
    expect([mode, person?.expression]).toEqual(["person", "hide"]);
    f.repository.save(older as never);
    expect(f.repository.find("project", id)).toMatchObject({
      mode: "place",
      person: null,
    });
  });
});
