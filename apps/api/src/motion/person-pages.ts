// Finds the person's place on every drawn page, looks at real frames, asks someone who does not
// know the story what they saw, and renders the film.
import { createHash } from "node:crypto";
import {
  changedWork,
  eachPose,
  fitWalk,
  isWalk,
  missingImages,
  personHeight,
  placeName,
  planWalk,
  POSES,
  SMALLEST_PERSON,
  storyProblems,
  type PagePlace,
  type PersonAction,
  type PicturePoint,
  type PoseName,
  type Story,
} from "@gen-story/domain";
import {
  pageLayout,
  pageScore,
  pageTimes,
  PERSON_PAINTER,
  type PersonPage,
  type PersonShot,
} from "@gen-story/infrastructure/motion";
import { gridOn, frameSheet, partOf, pictureSize } from "./pictures";
import {
  measurePrompt,
  reviewPagesPrompt,
  viewerPrompt,
  watchedPrompt,
} from "./person-prompts";
import type { PersonRun } from "./person-run";
import {
  COMPARE_SCHEMA,
  MEASURE_SCHEMA,
  READER_SCHEMA,
  REVIEW_PAGES_SCHEMA,
} from "./response-schemas";

const MAX_ATTEMPTS = 3;
const MAX_REVIEWS = 2;
/** Pages measured at the same time. */
const AT_ONCE = 3;
/** The longer side of a picture when positions in it are asked for. */
export const MEASURED = 1000;
type Size = { width: number; height: number };

/** What the AI measures, in pixels of the picture it was shown. */
export type Measured = {
  horizon: number;
  figure: {
    why: string;
    feet: number[];
    head: number;
    toward: number[] | null;
    ahead: number[] | null;
  } | null;
  light: {
    tint: number[];
    side: number;
    rim: number[] | null;
    night: boolean;
    shadowLean: number;
    shadowStrength: number;
  };
  leaves: number[][];
  water: number[][];
  sky: number[][];
  lamps: number[][];
};
const clamp = (x: number, low: number, high: number) =>
  Math.min(high, Math.max(low, x));

/** Turns a measurement into a place, or says in words why nobody can stand or walk there. */
export function placeFrom(
  measured: Measured,
  page: { photo: number; action: PersonAction },
  { width, height }: Size,
): PagePlace | { problems: string[] } {
  const problems: string[] = [];
  const point = ([x, y]: number[]): PicturePoint => [x! / width, y! / height];
  let figure: PagePlace["figure"] = null;
  if (page.action !== "absent" && !measured.figure)
    problems.push('"figure" is missing; the person appears on this page.');
  if (page.action !== "absent" && measured.figure) {
    const { feet, head, toward, ahead } = measured.figure;
    const horizon = measured.horizon / height;
    const to = point(feet);
    const tall = to[1] - head / height;
    const scale = tall / (to[1] - horizon);
    if (to[1] <= horizon + 0.01)
      problems.push("The feet have to be below the horizon.");
    else if (tall <= 0) problems.push("The head has to be above the feet.");
    else if (scale < 0.08 || scale > 3)
      problems.push(
        `At this place a person would be ${scale.toFixed(2)} times as tall as our eyes are high. Measure the horizon and the height again.`,
      );
    else if (tall < SMALLEST_PERSON)
      problems.push(
        "The person is too small to be recognised. Choose a place nearer to us.",
      );
    else if (tall > 1.15)
      problems.push(
        "The person does not fit in the picture. Choose a place farther away.",
      );
    if (to[0] < 0.04 || to[0] > 0.96 || to[1] > 1.3)
      problems.push("The person stands outside the picture.");
    figure = {
      ...{ horizon, scale, from: null, to },
      ahead: ahead ? point(ahead)[1] : null,
    };
    if (!problems.length && isWalk(page.action)) {
      if (!toward) problems.push('"toward" is missing; the person walks here.');
      else {
        const walk = { horizon, scale, to, aspect: width / height };
        const from = fitWalk({ ...walk, from: point(toward) });
        const plan = planWalk({ ...walk, from });
        if ("problems" in plan) problems.push(...plan.problems);
        else if (from[0] < 0.02 || from[0] > 0.98)
          problems.push(
            `The walk would begin outside the picture, at x = ${Math.round(from[0] * width)}. Let it lead more straight away from us.`,
          );
        else if (personHeight(from[1], walk) > 2.4)
          problems.push(
            "The walk would begin too near to us. Let it end farther away.",
          );
        figure.from = from;
      }
    }
  }
  const outline = (rows: number[][], name: string) =>
    rows
      .filter((row) => row.length >= 6)
      .map((row) => {
        if (row.length % 2) problems.push(`"${name}" needs pairs of x and y.`);
        return row.map((v, i) =>
          clamp(v / (i % 2 ? height : width), -0.1, 1.1),
        );
      });
  const three = (row: number[] | null, most: number) =>
    (row?.length === 3 ? row.map((v) => clamp(v, 0, most)) : null) as
      | [number, number, number]
      | null;
  const { light } = measured;
  const place: PagePlace = {
    ...{ photo: page.photo, action: page.action, figure, clip: null },
    light: {
      tint: three(light.tint, 1.2) ?? [1, 1, 1],
      side: clamp(light.side, -1, 1),
      rim: three(light.rim, 1.2),
      night: light.night,
      shadow: {
        lean: clamp(light.shadowLean, -1.5, 1.5),
        strength: clamp(light.shadowStrength, 0, 0.7),
      },
    },
    areas: {
      leaves: outline(measured.leaves, "leaves"),
      water: outline(measured.water, "water"),
      sky: outline(measured.sky, "sky"),
      lamps: measured.lamps
        .filter((row) => row.length === 3)
        .map(([x, y, r]) => [x! / width, y! / height, r! / width]),
    },
  };
  return problems.length ? { problems } : place;
}

type Background = { body: Buffer; size: Size; shown: Buffer[] };
type Pages = { shots: PersonShot[]; backgrounds: Map<number, Background> };

async function background(run: PersonRun, photo: number): Promise<Background> {
  const body = await run.tools.read(run.work.drawings[placeName(photo)]!);
  const { width, height } = await pictureSize(body);
  const k = MEASURED / Math.max(width, height);
  const size = {
    width: Math.round(width * k),
    height: Math.round(height * k),
  };
  return { body, size, shown: [await gridOn(body, size)] };
}

async function measure(
  run: PersonRun,
  index: number,
  { body, size, shown }: Background,
  wish: string | null,
): Promise<PagePlace> {
  const { story, places } = run.work;
  const page = story.pages[index]!;
  let correction = "";
  let problems: string[] = [];
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const measured = await run.ask<Measured>(
      "look",
      MEASURE_SCHEMA,
      measurePrompt({
        ...{ story, index, size, wish },
        before: wish ? pixelsOf(places?.[index], size) : null,
      }) + correction,
      [...shown, await partOf(body, null, size)],
    );
    const place = placeFrom(measured, page, size);
    if (!("problems" in place)) return place;
    ({ problems } = place);
    correction = `\n\nYour last measurement was ${JSON.stringify(measured)}\nIt cannot be used:\n${problems.join("\n")}`;
  }
  throw new Error(
    `No place for the person was found on page ${index + 1}. ${problems.join(" ")}`,
  );
}

/** A place in the pixels the AI knows, to be corrected. */
function pixelsOf(place: PagePlace | undefined, { width, height }: Size) {
  if (!place) return null;
  const { figure, light, areas } = place;
  const px = ([x, y]: PicturePoint) => [
    Math.round(x * width),
    Math.round(y * height),
  ];
  const rows = (list: number[][]) =>
    list.map((row) =>
      row.map((v, i) => Math.round(v * (i % 2 ? height : width))),
    );
  return {
    horizon: figure && Math.round(figure.horizon * height),
    figure: figure && {
      feet: px(figure.to),
      head: Math.round(
        (figure.to[1] - personHeight(figure.to[1], figure)) * height,
      ),
      toward: figure.from && px(figure.from),
      ahead: figure.ahead && px([figure.to[0], figure.ahead]),
    },
    light: {
      ...{ tint: light.tint, side: light.side, rim: light.rim },
      ...{ night: light.night, shadowLean: light.shadow.lean },
      shadowStrength: light.shadow.strength,
    },
    leaves: rows(areas.leaves),
    water: rows(areas.water),
    sky: rows(areas.sky),
    lamps: areas.lamps.map(([x, y, r]) =>
      [x! * width, y! * height, r! * width].map(Math.round),
    ),
  };
}

/** Measures the pages that are new or changed; everything else keeps its place. */
async function placeAll(run: PersonRun, pages: Pages): Promise<void> {
  const { story, places } = run.work;
  const wishes = run.film.pending?.wishes ?? [];
  const wishFor = (i: number) => wishes.find((w) => w.page === i)?.wish ?? null;
  const found = story.pages.map((page, i) => {
    const fits = (p: PagePlace | undefined) =>
      p?.photo === page.photo && p.action === page.action;
    if (wishFor(i)) return null;
    return (fits(places?.[i]) ? places![i] : places?.find(fits)) ?? null;
  });
  const waiting = found.flatMap((place, i) => (place ? [] : [i]));
  const count = waiting.length;
  let done = 0;
  const next = async (): Promise<void> => {
    const i = waiting.shift();
    if (i === undefined) return;
    run.progress("measure", done / count);
    const { photo } = story.pages[i]!;
    found[i] = await measure(run, i, pages.backgrounds.get(photo)!, wishFor(i));
    done++;
    await next();
  };
  const ends = await Promise.allSettled(
    Array.from({ length: AT_ONCE }, () =>
      next().catch((error: unknown) => {
        // The film cannot be finished, so no further page is sent to the AI.
        waiting.length = 0;
        throw error;
      }),
    ),
  );
  const failed = ends.find((e) => e.status === "rejected");
  if (failed) throw failed.reason;
  run.keep({ places: found.map((p) => p!) });
  const { pending } = run.film;
  if (pending) run.saveFilm({ pending: { ...pending, wishes: [] } });
}

/** Everything the painter needs for each page. */
async function shotsOf(run: PersonRun): Promise<Pages> {
  const { read } = run.tools;
  const { story, cast, closeUp, places } = run.work;
  const backgrounds = new Map<number, Background>();
  for (const { photo } of story.pages)
    if (!backgrounds.has(photo))
      backgrounds.set(photo, await background(run, photo));
  const drawn = cast!.poses!;
  const bodies = await Promise.all(POSES.map((name) => read(drawn[name].key)));
  const poses = eachPose((name, i) => {
    const { key: _, ...shape } = drawn[name];
    return { ...shape, body: bodies[i]! };
  });
  const near = closeUp && {
    panels: await Promise.all(closeUp.panels.map(read)),
    mouth: closeUp.mouth,
  };
  const shots = (places ?? []).map((place, index): PersonShot => {
    const page = story.pages[index]!;
    const { body, size } = backgrounds.get(page.photo)!;
    const own = page.closeUp && closeUp && near ? { closeUp, near } : null;
    return {
      ...{ background: body, poses, before: null },
      near: own && own.near,
      page: {
        story: {
          action: page.action,
          words: page.words,
          closeUp: page.closeUp,
        },
        ...{ place, index },
        aspect: size.width / size.height,
        near: own && {
          aspect: own.closeUp.width / own.closeUp.height,
          mouth: own.closeUp.mouth,
          // Someone whose expression should be seen is shown with the whole face.
          alone: run.film.expression === "hide" && own.closeUp.mouth !== null,
        },
      },
    };
  });
  return { shots, backgrounds };
}

/**
 * Moments worth looking at: the beginning, what moves (the feet, or the pose that is taken), the
 * whole person where they end up, and the last thing that is told.
 */
function moments(page: PersonPage): [number, number, number, number] {
  const { seconds, hops, turns, closeUp, words } = pageTimes(page);
  const [hop] = hops;
  const moves = hop ? (hop.from + hop.to) / 2 : (turns ?? words.at) + 0.6;
  // Clear of the light in which the view changes.
  const whole = closeUp ? closeUp.at - 0.1 : seconds - 0.4;
  const told = closeUp?.until ? closeUp.until - 0.2 : seconds - 0.05;
  return [Math.min(0.75, seconds / 4), moves, whole, told];
}

async function review(run: PersonRun): Promise<void> {
  const { stills } = run.tools.renderer;
  let remarks = run.piece.remarks;
  for (let round = 0; round < MAX_REVIEWS; round++) {
    run.progress("check");
    const { shots, backgrounds } = await shotsOf(run);
    const images: Buffer[] = [];
    const now: unknown[] = [];
    for (const [i, shot] of shots.entries()) {
      const { size } = backgrounds.get(run.work.story.pages[i]!.photo)!;
      const times = moments(shot.page);
      const frames = await run.tools.alone(() =>
        stills(shot, times, run.signal),
      );
      images.push(await frameSheet(frames, 4));
      // The end without the near picture, with a grid, so that a place can be corrected exactly.
      const { panel } = pageLayout(shot.page);
      images.push(await gridOn(await partOf(frames[2]!, panel, size), size));
      now.push({
        page: i,
        size,
        ...pixelsOf(shot.page.place as PagePlace, size),
      });
    }
    const answer = await run.ask<{
      remarks: string;
      pages: { page: number; fault: string; measured: Measured }[];
    }>(
      "review",
      REVIEW_PAGES_SCHEMA,
      reviewPagesPrompt(run.work.story, now),
      images,
    );
    remarks = answer.remarks.trim() || remarks;
    const places = [...run.work.places!];
    let changed = false;
    for (const { page, measured } of answer.pages) {
      const told = run.work.story.pages[page];
      if (!told) continue;
      const place = placeFrom(
        measured,
        told,
        backgrounds.get(told.photo)!.size,
      );
      // A correction nobody could walk must not replace a place that works.
      if ("problems" in place) continue;
      places[page] = place;
      changed = true;
    }
    if (!changed) break;
    run.keep({ places });
  }
  run.save({ remarks });
}

async function view(run: PersonRun): Promise<string> {
  run.progress("watch");
  const { shots } = await shotsOf(run);
  const sheets: Buffer[] = [];
  for (const shot of shots) {
    const [first, moves, , told] = moments(shot.page);
    const frames = await run.tools.alone(() =>
      run.tools.renderer.stills(shot, [first, moves, told], run.signal),
    );
    sheets.push(await frameSheet(frames, 3));
  }
  const { tells } = await run.ask<{ tells: string }>(
    "read",
    READER_SCHEMA,
    viewerPrompt(shots.length),
    sheets,
  );
  return tells.trim();
}

/** Someone who knows nothing watches it. If they see another story, the words are corrected. */
async function watch(run: PersonRun): Promise<void> {
  let seenAs = await view(run);
  const { story } = run.work;
  const photos = run.piece.photoIds.length;
  let correction = "";
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const { same, story: better } = await run.ask<{
      same: boolean;
      story: Story | null;
    }>("story", COMPARE_SCHEMA, watchedPrompt(story, seenAs) + correction, []);
    if (same || !better) break;
    // What is drawn already stays as it is.
    const { title, message, change, look, who, technique, figure } = story;
    const next: Story = {
      ...{ title, message, change, look, who, technique, figure },
      pages: better.pages,
    };
    const problems = storyProblems(next, photos);
    const { cast, film } = missingImages(changedWork(run.work, next), photos);
    if (cast.needed + film.needed)
      problems.push(
        "The near picture is drawn already: keep its page, its photo and its endsOn word for word.",
      );
    if (problems.length) {
      correction = `\n\nYour last version:\n${JSON.stringify(better)}\n\nIt cannot be used:\n${problems.join("\n")}`;
      continue;
    }
    run.keep(changedWork(run.work, next));
    await placeAll(run, await shotsOf(run));
    seenAs = await view(run);
    break;
  }
  run.saveFilm({ seenAs });
}

export async function composePages(run: PersonRun): Promise<void> {
  await placeAll(run, await shotsOf(run));
  await review(run);
  await watch(run);
}

const digest = (...parts: (string | Uint8Array)[]) => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest("hex").slice(0, 32);
};

/** Renders the pages that changed, each on the last frame of the page before, and joins them. */
export async function renderPages(run: PersonRun): Promise<void> {
  const { read, alone, renderer } = run.tools;
  run.progress("render", 0);
  const { shots } = await shotsOf(run);
  const pictures = digest(
    ...POSES.map((name: PoseName) => shots[0]!.poses[name].body),
  );
  let before: Buffer | null = null;
  const clips: Buffer[] = [];
  for (const [i, shot] of shots.entries()) {
    const place = run.work.places![i]!;
    const { clip: _, ...data } = place;
    const hash = digest(
      JSON.stringify([PERSON_PAINTER, { ...shot.page, place: data }, pictures]),
      shot.background,
      ...(shot.near?.panels ?? []),
      before ?? "",
    );
    let { clip } = place;
    if (clip?.hash !== hash) {
      const made = await alone(() =>
        renderer.clip(
          { ...shot, before },
          {
            signal: run.signal,
            onProgress: (done) =>
              run.progress("render", (i + done) / shots.length),
          },
        ),
      );
      clip = {
        hash,
        videoKey: await run.put(`page-${i}.mp4`, made.video),
        posterKey: await run.put(`page-${i}.jpg`, made.last),
      };
      const places = [...run.work.places!];
      places[i] = { ...place, clip };
      run.keep({ places });
    }
    clips.push(await read(clip.videoKey));
    before = await read(clip.posterKey);
  }
  const video = await renderer.join(
    clips,
    shots.map(({ page }) => ({
      motion: pageScore(page),
      seconds: pageTimes(page).seconds,
    })),
  );
  const videoKey = await run.put("film.mp4", video);
  run.signal.throwIfAborted();
  run.settle({
    ...{ state: "ready", error: null, videoKey },
    posterKey: run.work.places!.at(-1)!.clip!.posterKey,
  });
}
