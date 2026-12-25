// One page of a film with a person: where everything lies, when it happens, and what exactly is
// seen at a moment. The browser page only paints what is worked out here.
import {
  gait,
  isWalk,
  personHeight,
  planWalk,
  STEP_SECONDS,
  stepsBeyond,
  walkerAt,
  type PagePlace,
  type PoseName,
  type StoryPage,
} from "@gen-story/domain";

export const PAGE = { width: 1080, height: 1440 };
const FPS = 30;
const MARGIN = 40;
const GAP = 24;
/** Seconds in which a page slides over the one before it. */
export const TURN = 0.55;
/** Characters that appear in a second, and that are read in a second. */
const WRITTEN = 9;
const READ = 6;
const SAID = 8;
const SAYS_SIZE = 44;

export type Box = { left: number; top: number; width: number; height: number };
export type PersonPage = {
  story: Pick<StoryPage, "action" | "words" | "closeUp">;
  place: Pick<PagePlace, "figure" | "light" | "areas">;
  /** Width of the background drawing divided by its height. */
  aspect: number;
  /** The near picture, when this page has one. `mouth` is its height in the picture, 0..1. */
  near: { aspect: number; speaks: boolean; mouth: number } | null;
  /** Position in the film; every other page is laid out the other way round. */
  index: number;
};
export type PageLayout = {
  /** The whole background drawing, never cut. */
  panel: Box;
  words: (Box & { size: number }) | null;
  /** A small panel with a part of the person, in the space that is left. */
  inset: Box | null;
  /** The tail of the balloon ends at `tail`, on the edge of the picture beside the mouth. */
  closeUp: {
    box: Box;
    balloon: Box;
    size: number;
    tail: [x: number, y: number];
  } | null;
};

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
  const person = page.place.figure !== null && !near;
  const layout: PageLayout = {
    panel: { left: 0, top: 0, width: 0, height: 0 },
    ...{ words: null, inset: null, closeUp: null },
  };
  let bottom: number;
  /** Lowest edge the balloon may reach. */
  let floor: number;

  if (aspect >= 0.95) {
    // Words above or below a wide picture.
    const strip = words || person || near;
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
      const from = near ? left : person ? left + inset + GAP : left;
      const to = near ? left + 430 : left + width;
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
    const width = near.aspect < 0.6 ? 470 : 500;
    const height = width / near.aspect;
    const box: Box = {
      ...{ width, height },
      left: PAGE.width - GAP - width,
      top: Math.max(MARGIN, bottom - height),
    };
    const { says } = story.closeUp;
    const balloon = {
      width: says.length * SAYS_SIZE * LINE + 116,
      height: longest(says) * SAYS_SIZE * LETTER + 130,
    };
    const least = layout.words && aspect < 0.95 ? layout.words : null;
    const left = Math.max(
      least ? least.left + least.width + 8 : 16,
      box.left - balloon.width - 26,
    );
    const usual = Math.max(16, Math.min(box.top + 50, floor - balloon.height));
    // Above the head of the person where there is room, as long as it still reaches the speaker.
    const head = headBelow(page, layout.panel, left, left + balloon.width);
    const above = head - balloon.height - 12;
    const raised = above >= 16 && above + balloon.height > box.top + 90;
    const top = raised ? Math.min(usual, above) : usual;
    layout.closeUp = {
      box,
      size: SAYS_SIZE,
      balloon: { ...balloon, left, top },
      tail: [box.left + 16, box.top + near.mouth * height],
    };
  }
  return layout;
}

export type PageTimes = {
  seconds: number;
  words: { at: number };
  walk: {
    from: number;
    to: number;
    steps: number;
    /** Steps as far as the measured end; someone who does not stop goes beyond it. */
    measured: number;
  } | null;
  /** The person leaves the plain standing pose. */
  turns: number | null;
  closeUp: { at: number; says: number; said: number; ends: number } | null;
};
const letters = (lines: string[]) => [...lines.join("")].length;
export function pageTimes(page: PersonPage): PageTimes {
  const { story, place } = page;
  const start = page.index ? TURN + 0.1 : 0.3;
  const count = letters(story.words);
  const wordsAt = start + 0.35;
  const read = count ? wordsAt + count / READ + 0.6 : start + 1.6;
  let end = Math.max(read, start + 2);
  let walk: PageTimes["walk"] = null;
  let turns: number | null = null;
  if (isWalk(story.action) && place.figure?.from) {
    const { horizon, scale, from, to } = place.figure;
    const path = { horizon, scale, from, to, aspect: page.aspect };
    const plan = planWalk(path);
    if ("problems" in plan) throw new Error(plan.problems.join(" "));
    const measured = plan.steps;
    let steps = measured;
    let begins = start - 0.2;
    // Someone who goes on walking is on the way from the beginning to the end of the page.
    const goesOn = story.action === "walkAway";
    if (goesOn) {
      const all = Math.ceil((end - begins) / STEP_SECONDS);
      steps += stepsBeyond(path, steps, all - steps);
      begins = Math.max(begins, end - steps * STEP_SECONDS);
    }
    walk = {
      ...{ from: begins, to: begins + steps * STEP_SECONDS },
      ...{ steps, measured },
    };
    end = Math.max(end, walk.to + (goesOn ? 0 : 0.9));
  } else if (story.action === "lookUp" || story.action === "lookAside") {
    turns = start + 1.1;
    end = Math.max(end, turns + 1.7);
  }
  let closeUp: PageTimes["closeUp"] = null;
  if (page.near && story.closeUp) {
    const at = end + 0.1;
    const says = at + 1.1;
    const spoken = letters(story.closeUp.says);
    const said = says + 0.2 + spoken / SAID;
    const ends = said + 0.45;
    closeUp = { at, says, said, ends };
    end = Math.max(ends + 1.6, says + spoken / READ + 1.2);
  }
  // Whole frames, so that the clips of a film add up exactly.
  const seconds = Math.ceil(Math.max(end, 3) * FPS) / FPS;
  if (walk && story.action === "walkAway" && !closeUp) {
    const late = seconds - walk.to;
    walk = { ...walk, from: walk.from + late, to: seconds };
  }
  return { seconds, words: { at: wordsAt }, walk, turns, closeUp };
}
export const pageSeconds = (page: PersonPage) => pageTimes(page).seconds;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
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
    /** Rise of the head while the feet stay on the ground, in pixels. */
    rise: number;
    /** Slight give when a new pose is taken. */
    settle: number;
    breath: number;
  } | null;
  inset: { shown: number; part: "feet" | "back"; rise: number } | null;
  /** Letters that are shown; the fraction is the letter that is appearing. */
  words: number;
  closeUp: {
    /** 0 outside the page, 1 in its place. */
    shown: number;
    balloon: number;
    letters: number;
    /** Strength of the speaking and of the last drawing of the mouth. */
    speaks: number;
    rests: number;
    breath: number;
  } | null;
};

export function pageMoment(
  page: PersonPage,
  time: number,
  layout = pageLayout(page),
  times = pageTimes(page),
): PersonMoment {
  const { story, place, near } = page;
  const { panel } = layout;
  const { walk, turns, closeUp } = times;
  let person: PersonMoment["person"] = null;
  if (place.figure) {
    const { horizon, scale, from, to } = place.figure;
    const step =
      walk && time < walk.to ? gait(time - walk.from, walk.steps) : null;
    const moves = step && time >= walk!.from ? step : null;
    const [x, y] =
      walk && from
        ? walkerAt(
            { horizon, scale, aspect: page.aspect, from, to },
            ((step ? step.progress : 1) * walk.steps) / walk.measured,
          )
        : to;
    const tall = personHeight(y, { horizon, scale }) * panel.height;
    // A pose changes over three frames, as in limited animation.
    const changed = walk && time >= walk.to ? walk.to : turns;
    const since = changed !== null && time >= changed ? time - changed : null;
    const now: PoseName = moves
      ? moves.pose
      : turns !== null && time >= turns
        ? (story.action as "lookUp" | "lookAside")
        : "stand";
    const fresh = since !== null && now !== "stand" ? clamp(since * 10) : 1;
    person = {
      poses: [
        ...(fresh < 1 ? [{ name: "stand" as const, alpha: 1 }] : []),
        { name: now, alpha: fresh },
      ],
      x: x * panel.width + (moves?.lean ?? 0) * tall,
      y: y * panel.height,
      tall,
      rise: (moves?.rise ?? 0) * tall,
      settle:
        since === null
          ? 0
          : Math.exp(-since * 9) * Math.cos(since * 14) * 0.0025,
      breath: 0.0022 * Math.sin(time * 2.1),
    };
  }
  const said = closeUp ? time - closeUp.says - 0.2 : 0;
  return {
    time,
    turned: page.index ? ease(time / TURN) : 1,
    person,
    inset: layout.inset && {
      shown: easeOut((time - (page.index ? TURN : 0.1)) / 0.5),
      part: isWalk(story.action) ? "feet" : "back",
      rise: person && person.tall ? person.rise / person.tall : 0,
    },
    words: Math.max(0, (time - times.words.at) * WRITTEN),
    closeUp: closeUp && {
      shown: easeOut((time - closeUp.at) / 0.42),
      balloon: easeOut((time - closeUp.says) / 0.28),
      letters: Math.max(0, said * SAID),
      // Lips open and close about three times a second, and only while words appear.
      speaks:
        near!.speaks && said > 0 && time < closeUp.said
          ? clamp(0.5 - 0.95 * Math.cos(said * 2 * Math.PI * 3))
          : 0,
      rests: near!.speaks ? ease((time - closeUp.ends) / 0.12) : 0,
      breath: (1 - Math.cos((time - closeUp.at) * 1.7)) / 2,
    },
  };
}
