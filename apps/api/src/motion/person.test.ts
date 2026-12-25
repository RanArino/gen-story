import { afterEach, describe, expect, it, vi } from "vitest";
import { page, personStudio, story } from "./person-studio.fixture";

vi.setConfig({ testTimeout: 30_000 });
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));
const fixture = async () => {
  const made = await personStudio();
  cleanups.push(made.close);
  return made;
};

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
