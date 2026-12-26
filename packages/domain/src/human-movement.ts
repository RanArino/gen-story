/**
 * What a human body can do, as numbers. A walk is given by where it starts and where it leads;
 * its steps follow from the body and the ground. A person seen whole only stands: the steps are
 * seen near, on the feet alone, and then the person stands farther on.
 */
import type { PicturePoint } from "./person-film";

/** Height of the person in metres. */
const BODY = 1.72;
/** Time of a step when only the feet are seen. */
export const STEP_SECONDS = 0.46;
/** Length of a step as a share of the body height. */
const STEP = { min: 0.36, usual: 0.41, max: 0.46 };
/** Degrees the path may differ from where the body faces. */
const FACING = 25;
/** Degrees beyond that by which a measured path may be wrong and is corrected. */
const TURNED = 15;
/** Metres in front of the eye where a walk may begin. */
const NEAREST = 0.5;
export const WALK_STEPS = { min: 2, max: 9 };
/** Height of a person who can still be followed, as a fraction of the drawing's height. */
export const SMALLEST_PERSON = 0.08;
/** Steps that are seen on the feet before the person stands somewhere else. */
const SEEN = { min: 2, max: 3 };
/** Steps someone who does not stop gets on within a page, when the ground allows it. */
const ONWARD = 8;

/** How the ground lies in a drawing. */
export type Ground = {
  /** Height of the horizon as a fraction of the drawing. */
  horizon: number;
  /** Height of a person divided by the distance of the feet below the horizon. */
  scale: number;
  /** Width of the drawing divided by its height. */
  aspect: number;
};
export type Walk = Ground & { from: PicturePoint; to: PicturePoint };
type Metres = { x: number; z: number };

/** Focal length in picture heights: a usual wide lens, whatever the shape of the picture. */
const view = (g: Ground) => 0.9 * Math.sqrt(g.aspect);
/** Place on the ground in metres: x to the right, z away from us. */
function toGround([x, y]: PicturePoint, g: Ground): Metres {
  const z = ((BODY / g.scale) * view(g)) / (y - g.horizon);
  return { x: ((x - 0.5) * g.aspect * z) / view(g), z };
}
function toPicture({ x, z }: Metres, g: Ground): PicturePoint {
  return [
    0.5 + (x * view(g)) / z / g.aspect,
    g.horizon + ((BODY / g.scale) * view(g)) / z,
  ];
}
/** Height of a person whose feet are at `y`, as a fraction of the drawing's height. */
export function personHeight(y: number, g: Pick<Ground, "horizon" | "scale">) {
  return g.scale * (y - g.horizon);
}

/** Whole steps, or why nobody walks like that. */
export function planWalk(
  walk: Walk,
): { steps: number } | { problems: string[] } {
  if (Math.min(walk.from[1], walk.to[1]) <= walk.horizon)
    return { problems: ["Both ends of a walk must lie below the horizon."] };
  const a = toGround(walk.from, walk);
  const b = toGround(walk.to, walk);
  const metres = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.round(metres / (BODY * STEP.usual)));
  const length = metres / steps / BODY;
  const angle = (Math.atan2(Math.abs(b.x - a.x), b.z - a.z) * 180) / Math.PI;
  const problems: string[] = [];
  if (length < STEP.min || length > STEP.max)
    problems.push(
      `A step would be ${length.toFixed(2)} of the body height; a person takes ${STEP.min} to ${STEP.max}.`,
    );
  if (angle > FACING)
    problems.push(
      `The person is seen from behind, but the path leads ${Math.ceil(angle)} degrees sideways; at most ${FACING} are possible.`,
    );
  if (steps < WALK_STEPS.min || steps > WALK_STEPS.max)
    problems.push(
      `The walk takes ${steps} steps; ${WALK_STEPS.min} to ${WALK_STEPS.max} fit on a page.`,
    );
  return problems.length ? { problems } : { steps };
}

/**
 * Moves the start along its own path so that the walk is made of whole, usual steps. The end is
 * what was measured and stays. A path that leads a little too much to the side is turned; one
 * that is impossible for another reason is left as it is.
 */
export function fitWalk(walk: Walk): PicturePoint {
  if (Math.min(walk.from[1], walk.to[1]) <= walk.horizon) return walk.from;
  const a = toGround(walk.from, walk);
  const b = toGround(walk.to, walk);
  const metres = Math.hypot(b.x - a.x, b.z - a.z);
  if (metres < 0.01) return walk.from;
  const step = BODY * STEP.usual;
  const aside = (Math.atan2(a.x - b.x, b.z - a.z) * 180) / Math.PI;
  const turned =
    Math.abs(aside) > FACING && Math.abs(aside) <= FACING + TURNED
      ? Math.sign(aside) * (FACING - 1)
      : aside;
  const [dx, dz] = [
    Math.sin((turned * Math.PI) / 180),
    -Math.cos((turned * Math.PI) / 180),
  ];
  let steps = Math.min(
    WALK_STEPS.max,
    Math.max(WALK_STEPS.min, Math.round(metres / step)),
  );
  while (steps > WALK_STEPS.min && b.z + dz * steps * step < NEAREST) steps--;
  const start = { x: b.x + dx * steps * step, z: b.z + dz * steps * step };
  return start.z < NEAREST ? walk.from : toPicture(start, walk);
}

/**
 * Where the feet are after a share of the walk. Equal steps look smaller far away. More than 1 is
 * farther on in the same line.
 */
export function walkerAt(walk: Walk, progress: number): PicturePoint {
  const a = toGround(walk.from, walk);
  const b = toGround(walk.to, walk);
  return toPicture(
    { x: a.x + (b.x - a.x) * progress, z: a.z + (b.z - a.z) * progress },
    walk,
  );
}

const atSide = (x: number) => x < 0.04 || x > 0.96;

/**
 * How many of the wanted steps someone who does not stop goes on beyond the end of `steps`, as far
 * as the free ground reaches and they can still be followed.
 */
export function stepsBeyond(
  walk: Walk & { ahead: number | null },
  steps: number,
  wanted: number,
): number {
  let more = 0;
  while (more < wanted) {
    const [x, y] = walkerAt(walk, (steps + more + 1) / steps);
    if (y < (walk.ahead ?? walk.to[1])) break;
    if (atSide(x) || personHeight(y, walk) < SMALLEST_PERSON) break;
    more++;
  }
  return more;
}

/** Where someone stands one after the other, and the steps seen on the feet in between. */
export type Stages = { spots: PicturePoint[]; seen: number[] };
/**
 * Divides a walk of `steps` into places to stand. It begins where the whole person is in the
 * picture. Someone who stops goes on once; someone who walks on does so twice, beyond the measured
 * end as far as the ground is free.
 */
export function stagesOf(
  walk: Walk & { ahead: number | null },
  steps: number,
  goesOn: boolean,
): Stages {
  const at = (step: number) => walkerAt(walk, step / steps);
  const seenWhole = ([x, y]: PicturePoint) =>
    y <= 1 && !atSide(x) && personHeight(y, walk) <= 1;
  let first = 0;
  while (first < steps - SEEN.min && !seenWhole(at(first))) first++;
  const last = goesOn
    ? steps + stepsBeyond(walk, steps, Math.max(0, ONWARD - steps + first))
    : steps;
  const all = last - first;
  if (goesOn && all >= 2 * SEEN.min)
    return {
      spots: [first, first + Math.ceil(all / 2), last].map(at),
      seen: [SEEN.max, SEEN.min],
    };
  return {
    spots: [first, last].map(at),
    seen: [Math.min(SEEN.max, all)],
  };
}

export type Gait = {
  pose: "walkA" | "walkB" | "stand";
  /** Steps that are done. */
  gone: number;
  /** -1 the body leans over the left foot, 1 over the right one. */
  sway: number;
};
/** Share of a step after which the foot is down and the legs are together. */
export const FOOT_DOWN = 0.62;
/** One moment of the feet seen from behind. The ground passes more slowly while a foot lands. */
export function gait(seconds: number, steps: number): Gait {
  const s = Math.min(steps, Math.max(0, seconds / STEP_SECONDS));
  const i = Math.min(steps - 1, Math.floor(s));
  const f = s - i;
  return {
    pose: f > FOOT_DOWN ? "stand" : i % 2 ? "walkB" : "walkA",
    gone: i + (f < 0.5 ? f * 0.7 : 0.35 + (f - 0.5) * 1.3),
    sway: (i % 2 ? 1 : -1) * Math.sin(Math.PI * f),
  };
}
