// One page of a film with a person: where everything lies, when it happens, and what exactly is
// seen at a moment. The browser page only paints what is worked out here.
// A person seen whole stays almost still. What moves is seen near: the feet, the mouth.
import {
  gait,
  isWalk,
  personHeight,
  planWalk,
  STEP_SECONDS,
  stagesOf,
  type PagePlace,
  type PicturePoint,
  type PoseName,
  type StoryPage,
} from "@gen-story/domain";

export const PAGE = { width: 1080, height: 1440 };
const FPS = 30;
const MARGIN = 40;
const GAP = 24;
/** Seconds in which a page slides over the one before it. */
export const TURN = 0.55;
/** Seconds that every page is seen at least. */
const SHORTEST = 3;
/** Characters that appear in a second, and that are read in a second. */
const WRITTEN = 9;
const READ = 6;
const SAID = 8;
const SAYS_SIZE = 44;
/** Seconds someone stands before going on, and at least after the last steps. */
const STANDS = { before: 0.9, between: 1.3, after: 1.4 };
/** Where the feet stand in the panel when they are seen near, as a share of its height. */
const FEET = 0.86;
/** Share of the body height below which no hand hangs. */
const BELOW_HANDS = 0.38;
/** Share of the near picture's width that is seen when the mouth fills the panel. */
const MOUTH_VIEW = 0.7;

export type Box = { left: number; top: number; width: number; height: number };
export type PersonPage = {
  story: Pick<StoryPage, "action" | "words" | "closeUp">;
  place: Pick<PagePlace, "figure" | "light" | "areas">;
  /** Width of the background drawing divided by its height. */
  aspect: number;
  /** The near picture, when this page has one. */
  near: {
    aspect: number;
    /** The mouth as fractions [left, top, right, bottom]; null when it does not speak. */
    mouth: [number, number, number, number] | null;
    /** The mouth, when there is one, fills the panel; otherwise the whole picture is laid beside the place. */
    alone: boolean;
  } | null;
  /** Position in the film; every other page is laid out the other way round. */
  index: number;
};
export type PageLayout = {
  /** The whole background drawing, never cut. */
  panel: Box;
  words: (Box & { size: number }) | null;
  /** A small panel with the person from the chest up, in the space that is left. */
  inset: Box | null;
  /** The whole near picture lies at `picture` and is seen inside `box`. The tail ends beside the mouth. */
  closeUp: {
    box: Box;
    picture: Box;
    balloon: Box;
    size: number;
    tail: [x: number, y: number];
  } | null;
};

const between = (x: number, low: number, high: number) =>
  Math.min(high, Math.max(low, x));
const longest = (lines: string[]) =>
  Math.max(0, ...lines.map((l) => [...l].length));
/** Room that vertical lines need at a letter size of 1. */
const LINE = 1.75;
const LETTER = 1.12;
function lettered(box: Box, lines: string[], most: number) {
  const size = Math.min(
    most,
    box.height / (longest(lines) * LETTER),
    box.width / (lines.length * LINE),
  );
  return { ...box, size: Math.floor(size) };
}

/** Top of the person when they stand between two edges of the page; otherwise below it. */
function headBelow(
  { place, aspect }: PersonPage,
  panel: Box,
  from: number,
  to: number,
) {
  if (!place.figure) return PAGE.height;
  const [x, y] = place.figure.to;
  const tall = personHeight(y, place.figure) * panel.height;
  const middle = panel.left + x * aspect * panel.height;
  const half = tall * 0.17;
  return middle + half > from && middle - half < to
    ? panel.top + y * panel.height - tall
    : PAGE.height;
}

export function pageLayout(page: PersonPage): PageLayout {
  const { story, aspect, near } = page;
  const words = story.words.length ? story.words : null;
  const room = {
    width: PAGE.width - 2 * MARGIN,
    height: PAGE.height - 2 * MARGIN,
  };
  const flip = page.index % 2 === 1 && !near;
  // Someone who goes on is seen near already, by the feet.
  const person = page.place.figure !== null && !near && !isWalk(story.action);
  const beside = near !== null && !near.alone;
  const layout: PageLayout = {
    panel: { left: 0, top: 0, width: 0, height: 0 },
    ...{ words: null, inset: null, closeUp: null },
  };
  let bottom: number;
  /** Lowest edge the balloon may reach. */
  let floor: number;

  if (aspect >= 0.95) {
    // Words above or below a wide picture.
    const strip = words || person || beside;
    const height = Math.min(room.width / aspect, strip ? 960 : room.height);
    const width = height * aspect;
    const band = strip ? Math.min(420, room.height - GAP - height) : 0;
    const top = (PAGE.height - height - (band ? GAP + band : 0)) / 2;
    const left = (PAGE.width - width) / 2;
    const bandTop = flip ? top : top + height + GAP;
    layout.panel = {
      ...{ left, width, height },
      top: flip ? top + band + GAP : top,
    };
    const inset = 580;
    if (person && band)
      layout.inset = {
        ...{ top: bandTop, height: band },
        left,
        width: words ? inset : width,
      };
    if (words) {
      const from = person ? left + inset + GAP : left;
      const to = beside ? left + 430 : left + width;
      layout.words = lettered(
        { left: from, top: bandTop, width: to - from, height: band },
        words,
        42,
      );
    }
    bottom = top + height + GAP + band;
    floor = bandTop - GAP;
  } else {
    // Words beside a tall picture.
    const column = words ? 230 : 0;
    const width = Math.min(
      room.width - (column ? column + GAP : 0),
      room.height * aspect,
    );
    const height = width / aspect;
    const rest = room.height - height - GAP;
    const inset = person && rest >= 220 ? Math.min(341, rest) : 0;
    const top = (PAGE.height - height - (inset ? GAP + inset : 0)) / 2;
    const block = width + (column ? GAP + column : 0);
    const start = (PAGE.width - block) / 2;
    const wordsLeft = flip || near !== null;
    const left = start + (column && wordsLeft ? column + GAP : 0);
    layout.panel = { left, top, width, height };
    if (inset)
      layout.inset = { left, top: top + height + GAP, width, height: inset };
    if (words)
      layout.words = lettered(
        {
          left: wordsLeft ? start : start + width + GAP,
          ...{ top, width: column, height },
        },
        words,
        42,
      );
    bottom = Math.min(PAGE.height - MARGIN, top + height + 80);
    floor = bottom;
  }

  if (near && story.closeUp) {
    const { says } = story.closeUp;
    const { panel } = layout;
    const balloon = {
      width: says.length * SAYS_SIZE * LINE + 116,
      height: longest(says) * SAYS_SIZE * LETTER + 130,
    };
    const column = layout.words && aspect < 0.95 ? layout.words : null;
    const least = column ? column.left + column.width + 8 : 16;
    if (near.alone) {
      const [l, t, r, b] = near.mouth!;
      const x = (l + r) / 2;
      const width = Math.max(
        panel.width / MOUTH_VIEW,
        panel.height * near.aspect,
      );
      const height = width / near.aspect;
      // The words are on the side to which the mouth is open.
      const side = x < 0.5 ? 1 : -1;
      const picture: Box = {
        ...{ width, height },
        left: between(
          panel.left + panel.width * (0.5 - 0.12 * side) - x * width,
          panel.left + panel.width - width,
          panel.left,
        ),
        top: between(
          panel.top + panel.height * 0.55 - ((t + b) / 2) * height,
          panel.top + panel.height - height,
          panel.top,
        ),
      };
      const outer =
        side < 0
          ? panel.left - GAP
          : panel.left + panel.width + GAP - balloon.width;
      layout.closeUp = {
        ...{ box: panel, picture, size: SAYS_SIZE },
        balloon: {
          ...balloon,
          left: between(outer, least, PAGE.width - 16 - balloon.width),
          top: Math.max(16, panel.top - 60),
        },
        tail: [
          picture.left + (x + side * ((r - l) / 2 + 0.03)) * width,
          picture.top + ((t + b) / 2) * height,
        ],
      };
      return layout;
    }
    const width = near.aspect < 0.6 ? 470 : 500;
    const height = width / near.aspect;
    const box: Box = {
      ...{ width, height },
      left: PAGE.width - GAP - width,
      top: Math.max(MARGIN, bottom - height),
    };
    const left = Math.max(least, box.left - balloon.width - 26);
    const usual = Math.max(16, Math.min(box.top + 50, floor - balloon.height));
    // Above the head of the person where there is room, as long as it still reaches the speaker.
    const head = headBelow(page, panel, left, left + balloon.width);
    const above = head - balloon.height - 12;
    const raised = above >= 16 && above + balloon.height > box.top + 90;
    const top = raised ? Math.min(usual, above) : usual;
    const mouth = near.mouth ? (near.mouth[1] + near.mouth[3]) / 2 : 0.25;
    layout.closeUp = {
      ...{ box, picture: box, size: SAYS_SIZE },
      balloon: { ...balloon, left, top },
      tail: [box.left + 16, box.top + mouth * height],
    };
  }
  return layout;
}

export type PageTimes = {
  seconds: number;
  words: { at: number };
  /** Where the person stands one after the other. Between two places the feet are seen near. */
  spots: PicturePoint[];
  hops: { from: number; to: number; steps: number }[];
  /** The person leaves the plain standing pose. */
  turns: number | null;
  closeUp: {
    at: number;
    says: number;
    said: number;
    ends: number;
    /** The whole person is seen again; null when the near picture stays. */
    until: number | null;
  } | null;
};
const letters = (lines: string[]) => [...lines.join("")].length;
export function pageTimes(page: PersonPage): PageTimes {
  const { story, place } = page;
  const start = page.index ? TURN + 0.1 : 0.3;
  const count = letters(story.words);
  const wordsAt = start + 0.35;
  const read = count ? wordsAt + count / READ + 0.6 : start + 1.6;
  let end = Math.max(read, start + 2);
  let spots = place.figure ? [place.figure.to] : [];
  const hops: PageTimes["hops"] = [];
  let turns: number | null = null;
  if (isWalk(story.action) && place.figure?.from) {
    const { from } = place.figure;
    const path = { ...place.figure, from, aspect: page.aspect };
    const plan = planWalk(path);
    if ("problems" in plan) throw new Error(plan.problems.join(" "));
    const stages = stagesOf(path, plan.steps, story.action === "walkAway");
    ({ spots } = stages);
    let at = start + STANDS.before;
    for (const steps of stages.seen) {
      const to = at + steps * STEP_SECONDS;
      hops.push({ from: at, to, steps });
      at = to + STANDS.between;
    }
    end = Math.max(end, hops.at(-1)!.to + STANDS.after);
  } else if (story.action === "lookUp" || story.action === "lookAside") {
    turns = start + 1.1;
    end = Math.max(end, turns + 1.7);
  }
  let closeUp: PageTimes["closeUp"] = null;
  if (page.near && story.closeUp) {
    const { alone } = page.near;
    const at = end + 0.1;
    const says = at + (alone ? 0.35 : 1.1);
    const spoken = letters(story.closeUp.says);
    const said = says + 0.2 + spoken / SAID;
    const ends = said + 0.45;
    const seen = Math.max(ends + 1.6, says + spoken / READ + 1.2);
    closeUp = { at, says, said, ends, until: alone ? seen : null };
    end = alone ? seen + STANDS.after : seen;
  }
  // Whole frames, so that the clips of a film add up exactly.
  const seconds = Math.ceil(Math.max(end, SHORTEST) * FPS) / FPS;
  return { seconds, words: { at: wordsAt }, spots, hops, turns, closeUp };
}
export const pageSeconds = (page: PersonPage) => pageTimes(page).seconds;

const clamp = (x: number) => between(x, 0, 1);
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const easeOut = (x: number) => 1 - (1 - clamp(x)) ** 3;

export type PersonMoment = {
  time: number;
  /** 0 the page before is still seen, 1 this page lies on it. */
  turned: number;
  person: {
    /** Drawings from back to front; the last one is the pose now. */
    poses: { name: PoseName; alpha: number }[];
    /** Feet on the panel, and the height, all in its pixels. */
    x: number;
    y: number;
    tall: number;
    /** Slight give when a new pose is taken. */
    settle: number;
    breath: number;
  } | null;
  /** The feet alone, filling the panel, with the ground on which they walk behind them. */
  feet: {
    pose: PoseName;
    /** The point between the feet, and the height of the whole person, in pixels of the panel. */
    x: number;
    y: number;
    tall: number;
    /** Part of the drawing, as fractions of it. */
    ground: Box;
  } | null;
  /** Light over the panel where one view gives way to another, 0..1. */
  flash: number;
  inset: { shown: number } | null;
  /** Letters that are shown; the fraction is the letter that is appearing. */
  words: number;
  closeUp: {
    /** 0 outside the page, 1 in its place. */
    shown: number;
    /** The picture grows slowly while the mouth is seen alone. */
    closer: number;
    balloon: number;
    letters: number;
    /** Strength of the speaking and of the last drawing of the mouth. */
    speaks: number;
    rests: number;
    breath: number;
  } | null;
};

/** Ground around someone's feet, low enough that nothing above the horizon is in it. */
function groundAt([x, y]: PicturePoint, horizon: number, gone: number): Box {
  const bottom = Math.min(1, y + 0.02);
  const height = Math.min(0.2, (bottom - Math.max(0, horizon)) / 1.4);
  // Looking down, the ground is seen less foreshortened than in the drawing.
  const width = Math.min(1, height / 0.72);
  return {
    ...{ width, height },
    left: between(x - width / 2, 0, 1 - width),
    // Little enough that three steps do not leave a narrow path.
    top: bottom - height * (1 + 0.08 * gone),
  };
}
/** Strongest at the cut, quickly there and more slowly gone. */
const flashAt = (since: number) =>
  since < 0 ? clamp(1 + since / 0.07) * 0.8 : Math.exp(-since / 0.1) * 0.95;

export function pageMoment(
  page: PersonPage,
  time: number,
  layout = pageLayout(page),
  times = pageTimes(page),
): PersonMoment {
  const { story, place, near } = page;
  const { panel } = layout;
  const { spots, hops, turns, closeUp } = times;
  let person: PersonMoment["person"] = null;
  let feet: PersonMoment["feet"] = null;
  if (place.figure) {
    const { horizon, scale } = place.figure;
    const [x, y] = spots[hops.filter(({ from }) => time >= from).length]!;
    // A pose changes over three frames, as in limited animation.
    const since = turns !== null && time >= turns ? time - turns : null;
    const now: PoseName =
      since === null ? "stand" : (story.action as "lookUp" | "lookAside");
    const fresh = since === null ? 1 : clamp(since * 10);
    person = {
      poses: [
        ...(fresh < 1 ? [{ name: "stand" as const, alpha: 1 }] : []),
        { name: now, alpha: fresh },
      ],
      x: x * panel.width,
      y: y * panel.height,
      tall: personHeight(y, { horizon, scale }) * panel.height,
      settle:
        since === null
          ? 0
          : Math.exp(-since * 9) * Math.cos(since * 14) * 0.0025,
      breath: 0.0022 * Math.sin(time * 2.1),
    };
    const hop = hops.find(({ from, to }) => time >= from && time < to);
    if (hop) {
      const { pose, gone, sway } = gait(time - hop.from, hop.steps);
      feet = {
        pose,
        x: panel.width * (0.5 + 0.016 * sway),
        y: panel.height * FEET,
        tall: Math.max(
          2.35 * Math.sqrt(panel.width * panel.height),
          (panel.height * FEET) / BELOW_HANDS,
        ),
        ground: groundAt(spots[0]!, horizon, gone),
      };
    }
  }
  const cuts = hops.flatMap(({ from, to }) => [from, to]);
  if (closeUp && closeUp.until !== null) cuts.push(closeUp.at, closeUp.until);
  const said = closeUp ? time - closeUp.says - 0.2 : 0;
  return {
    time,
    turned: page.index ? ease(time / TURN) : 1,
    ...{ person, feet },
    flash: Math.max(0, ...cuts.map((cut) => flashAt(time - cut))),
    inset: layout.inset && {
      shown: easeOut((time - (page.index ? TURN : 0.1)) / 0.5),
    },
    words: Math.max(0, (time - times.words.at) * WRITTEN),
    closeUp: closeUp && {
      shown:
        closeUp.until === null
          ? easeOut((time - closeUp.at) / 0.42)
          : Number(time >= closeUp.at && time < closeUp.until),
      closer:
        closeUp.until === null ? 1 : 1 + 0.012 * Math.max(0, time - closeUp.at),
      balloon: easeOut((time - closeUp.says) / 0.28),
      letters: Math.max(0, said * SAID),
      // Lips open and close about three times a second, and only while words appear.
      speaks:
        near!.mouth && said > 0 && time < closeUp.said
          ? clamp(0.5 - 0.95 * Math.cos(said * 2 * Math.PI * 3))
          : 0,
      rests: near!.mouth ? ease((time - closeUp.ends) / 0.12) : 0,
      breath: (1 - Math.cos((time - closeUp.at) * 1.7)) / 2,
    },
  };
}
