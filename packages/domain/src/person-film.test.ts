import { describe, expect, it } from "vitest";
import { storyProblems, type Story, type StoryPage } from "./person-film";

const page = (change: Partial<StoryPage> = {}): StoryPage => ({
  photo: 0,
  action: "stand",
  words: ["橋の上で"],
  closeUp: null,
  adds: "ひとりでいる",
  ...change,
});
const story = (pages: StoryPage[], change: Partial<Story> = {}): Story => ({
  title: "題",
  message: "待つ人がいた。",
  change: "ひとりではなくなる。",
  look: "色えんぴつ",
  who: "三十歳くらいの人",
  technique: "coloured pencil",
  figure: "a slim adult",
  pages,
  ...change,
});

describe("storyProblems", () => {
  it("accepts a story whose pages use every photo", () => {
    expect(
      storyProblems(
        story([
          page(),
          page({ photo: 1, action: "walkAway", words: [] }),
          page({ closeUp: { says: ["ここにいた"], endsOn: "a small smile" } }),
        ]),
        2,
      ),
    ).toEqual([]);
  });

  it("names each fault in words the author can act on", () => {
    const closeUp = { says: ["あ"], endsOn: "calm" };
    const said = (pages: StoryPage[], photos = 1, change = {}) =>
      storyProblems(story(pages, change), photos).join(" ");
    expect(said([page(), page()])).toMatch(/2 given, 3 to 5/);
    expect(said([page(), page(), page()], 2)).toMatch(/Photo 1 is not used/);
    expect(said([page(), page(), page({ photo: 4 })])).toMatch(
      /photo 4, which does not exist/,
    );
    expect(said([page(), page({ closeUp }), page({ closeUp })])).toMatch(
      /Only one page/,
    );
    expect(
      said([page(), page(), page({ words: ["一二三四五六七八九十"] })]),
    ).toMatch(/10 characters, 9 fit/);
    expect(
      said([
        page(),
        page(),
        page({ closeUp: { says: ["あ", "い", "う"], endsOn: "calm" } }),
      ]),
    ).toMatch(/3 lines given, 2 fit/);
    expect(said([page(), page(), page()], 1, { message: " " })).toMatch(
      /"message" is empty/,
    );
    const nobody = page({ action: "absent" });
    expect(said([nobody, nobody, nobody])).toMatch(/appears on no page/);
  });
});
