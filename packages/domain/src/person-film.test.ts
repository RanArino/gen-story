import { describe, expect, it } from "vitest";
import {
  changedWork,
  missingImages,
  storyProblems,
  type PersonCast,
  type PersonWork,
  type Story,
  type StoryPage,
} from "./person-film";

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

describe("what a person film still needs", () => {
  const pages = [page(), page({ photo: 1 }), page()];
  const near = { says: ["あ"], endsOn: "calm" };
  const told = story([...pages.slice(0, 2), page({ closeUp: near })]);
  const poses = {} as NonNullable<PersonCast["poses"]>;
  const empty: PersonWork = {
    story: told,
    ...{ drawings: {}, cast: null, closeUp: null, places: null },
  };
  const done: PersonWork = {
    story: told,
    drawings: { photo1: "a.jpg", photo2: "b.jpg" },
    cast: { sheetKey: "s.png", poses },
    closeUp: {
      ...{ way: "shown", panels: ["n"], width: 1, height: 2 },
      ...{ mouth: null, checked: true },
    },
    places: [],
  };

  it("counts missing images and the spare ones", () => {
    expect(missingImages(empty, 2)).toEqual({
      cast: { needed: 2, max: 3 },
      film: { needed: 3, max: 5 },
    });
    expect(missingImages({ ...empty, story: story(pages) }, 2).film).toEqual({
      needed: 2,
      max: 2,
    });
    expect(missingImages(done, 2)).toEqual({
      cast: { needed: 0, max: 0 },
      film: { needed: 0, max: 0 },
    });
  });

  it("keeps every picture when only words or actions change", () => {
    const other = story([
      page({ action: "lookUp", words: [] }),
      page({ photo: 1 }),
      page({ closeUp: { says: ["い"], endsOn: "calm" } }),
    ]);
    expect(changedWork(done, other)).toEqual({ ...done, story: other });
  });

  it("asks for new pictures only where the change is seen", () => {
    const needed = (change: Partial<Story>) => {
      const counts = missingImages(
        changedWork(done, { ...told, ...change }),
        2,
      );
      return [counts.cast.needed, counts.film.needed];
    };
    expect(
      needed({
        pages: [page({ photo: 1, closeUp: near }), page(), page()],
      }),
    ).toEqual([0, 1]);
    expect(needed({ figure: "a tall adult" })).toEqual([2, 1]);
    expect(needed({ technique: "ink" })).toEqual([1, 3]);
  });
});
