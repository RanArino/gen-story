import {
  POSES,
  type CloseUpPicture,
  type PoseName,
  type PoseShape,
} from "@gen-story/domain";
import { encodeClip, FPS, framesOf, type RenderOptions } from "../render.js";
import { withStage, type StagePage } from "../stage.js";
import {
  PAGE,
  pageLayout,
  pageMoment,
  pageTimes,
  type PersonPage,
} from "./timeline.js";

/** Raised when the painting changes, so that clips made by an earlier painter are made again. */
export const PERSON_PAINTER = 2;

export type PersonShot = {
  page: PersonPage;
  background: Uint8Array;
  /** Transparent drawings of the person. */
  poses: Record<PoseName, PoseShape & { body: Uint8Array }>;
  near: {
    panels: Uint8Array[];
    mouth: CloseUpPicture["mouth"];
  } | null;
  /** The last frame of the page before; null for the first page. */
  before: Uint8Array | null;
};

function stagePage(shot: PersonShot): StagePage {
  const { page, near } = shot;
  const shown = page.place.figure ? POSES : [];
  return {
    ...PAGE,
    scripts: ["person.js"],
    data: {
      layout: pageLayout(page),
      words: page.story.words,
      says: page.story.closeUp?.says ?? [],
      poses: Object.fromEntries(
        shown.map((name) => {
          const { body: _, ...shape } = shot.poses[name];
          return [name, shape];
        }),
      ),
      areas: page.place.areas,
      light: page.place.light,
      near: page.near &&
        near && {
          panels: near.panels.length,
          mouth: near.mouth,
          alone: page.near.alone,
        },
      before: shot.before !== null,
    },
    pictures: {
      background: shot.background,
      ...(shot.before && { before: shot.before }),
      ...Object.fromEntries(
        shown.map((name) => [`pose-${name}`, shot.poses[name].body]),
      ),
      ...Object.fromEntries(
        (near?.panels ?? []).map((body, i) => [`near-${i}`, body]),
      ),
    },
  };
}
const label = (time: number) => `The frame at ${time.toFixed(2)} s`;

export async function renderPersonStills(
  shot: PersonShot,
  times: number[],
  signal?: AbortSignal,
): Promise<Buffer[]> {
  return withStage(
    stagePage(shot),
    async (shoot) => {
      const out: Buffer[] = [];
      for (const time of times)
        out.push(await shoot(pageMoment(shot.page, time), label(time)));
      return out;
    },
    signal,
  );
}

/** One page without sound. `last` is its last frame, on which the next page is laid. */
export async function renderPersonClip(
  shot: PersonShot,
  options: RenderOptions = {},
): Promise<{ video: Buffer; last: Buffer }> {
  const layout = pageLayout(shot.page);
  const times = pageTimes(shot.page);
  const total = framesOf(times.seconds);
  let last: Buffer = Buffer.alloc(0);
  const video = await encodeClip(
    stagePage(shot),
    total,
    async (shoot, i) => {
      const time = i / FPS;
      last = await shoot(
        pageMoment(shot.page, time, layout, times),
        label(time),
      );
      return last;
    },
    options,
  );
  return { video, last };
}
