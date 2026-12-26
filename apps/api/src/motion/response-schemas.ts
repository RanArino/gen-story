// Response shapes for the CLI runtimes. Both require closed objects with every field listed.
import {
  MOTION_PARAM_KINDS,
  MOTION_SOUND_SHAPES,
  MOTION_STROKE_ORDERS,
  MOTION_VOICES,
  PERSON_ACTIONS,
} from "@gen-story/domain";

type Schema = Record<string, unknown>;
const object = (properties: Record<string, Schema>): Schema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const list = (items: Schema): Schema => ({ type: "array", items });
const oneOf = (values: readonly string[]): Schema => ({
  type: "string",
  enum: values,
});
const orNull = (schema: Schema): Schema => ({
  anyOf: [schema, { type: "null" }],
});
const text: Schema = { type: "string" };
const number: Schema = { type: "number" };
const integer: Schema = { type: "integer" };

const picture = object({
  name: text,
  source: oneOf(["drawing", "photo"]),
  photo: integer,
  prompt: orNull(text),
});
const values = list(list(number));
const summary = {
  title: text,
  feeling: text,
  style: text,
  motion: text,
  sound: text,
};
const group = object({
  area: orNull(text),
  outside: { type: "boolean" },
  from: text,
  to: text,
  radius: number,
  length: number,
  spacing: number,
  seconds: number,
  jitter: number,
  dry: number,
  order: oneOf(MOTION_STROKE_ORDERS),
  point: orNull(text),
  angle: orNull(number),
});
const map = object({
  name: text,
  kind: oneOf(["strokes", "rub", "wash"]),
  picture: orNull(text),
  seed: integer,
  brush: orNull(list(object({ paths: text, from: text, dry: number }))),
  groups: orNull(list(group)),
  drops: orNull(text),
  hold: orNull(number),
  rough: orNull(number),
  rows: orNull(number),
  radius: orNull(number),
  loops: orNull(number),
});
const sound = object({
  voice: oneOf(MOTION_VOICES),
  at: text,
  offset: number,
  seconds: number,
  gain: number,
  pan: number,
  panTo: number,
  pitch: number,
  pitchTo: number,
  notes: list(number),
  attack: number,
  rough: number,
  rate: number,
  echo: number,
  shape: oneOf(MOTION_SOUND_SHAPES),
  each: orNull(text),
  repeat: integer,
  over: number,
  scatter: number,
});
const motion = object({
  ...summary,
  seconds: number,
  pictures: list(picture),
  params: list(
    object({
      name: text,
      kind: oneOf(MOTION_PARAM_KINDS),
      picture: orNull(text),
      meaning: text,
      part: orNull(text),
      values,
    }),
  ),
  maps: list(map),
  common: text,
  passes: list(
    object({ name: text, from: orNull(text), to: orNull(text), glsl: text }),
  ),
  sounds: list(sound),
  howToPlace: text,
});
const placement = list(object({ name: text, values }));

export const SONG_SCHEMA = object({
  found: { type: "boolean" },
  ...{ title: text, artist: text },
  ...{ bpm: orNull(number), beats: integer },
  ...{ feeling: text, course: text, scenery: text },
  sources: list(text),
});
export const PLAN_SCHEMA = object({
  slug: text,
  ...summary,
  pictures: list(picture),
});
/** A film that repeats one motion: the shared part once, then one entry per photo. */
const scene = { anchor: text, variation: text, prompt: text };
export const FILM_PLAN_SCHEMA = object({
  slug: text,
  ...summary,
  scenes: list(object(scene)),
});
/** The same for a film that goes with a song. */
export const SONG_PLAN_SCHEMA = object({
  slug: text,
  ...{ ...summary, song: text },
  pictures: list(picture),
});
export const SONG_FILM_PLAN_SCHEMA = object({
  slug: text,
  ...{ ...summary, song: text },
  scenes: list(object({ ...scene, strength: number })),
});
export const COMPOSE_SCHEMA = motion;
export const SCENE_SCHEMA = object({
  anchor: text,
  variation: text,
  params: placement,
});
const corrections = list(object({ scene: integer, params: placement }));
export const REVIEW_FILM_SCHEMA = object({
  good: { type: "boolean" },
  remarks: text,
  motion: orNull(motion),
  scenes: corrections,
});
export const REVIEW_SCENES_SCHEMA = object({
  good: { type: "boolean" },
  remarks: text,
  scenes: corrections,
});
export const PLACE_SCHEMA = object({ params: placement });
export const REVIEW_MOTION_SCHEMA = object({
  good: { type: "boolean" },
  remarks: text,
  motion: orNull(motion),
});
export const REVIEW_PLACEMENT_SCHEMA = object({
  good: { type: "boolean" },
  remarks: text,
  params: placement,
});

// ---- Films with a person
const lines = list(text);
const storyFields = {
  title: text,
  message: text,
  change: text,
  look: text,
  who: text,
  technique: text,
  figure: text,
  pages: list(
    object({
      photo: integer,
      action: oneOf(PERSON_ACTIONS),
      words: lines,
      closeUp: orNull(object({ says: lines, endsOn: text })),
      adds: text,
    }),
  ),
};
export const STORY_SCHEMA = object({
  slug: text,
  ...storyFields,
  question: orNull(text),
});
export const REVISED_STORY_SCHEMA = object({
  said: text,
  ...storyFields,
  question: orNull(text),
});
export const READER_SCHEMA = object({ tells: text });
export const COMPARE_SCHEMA = object({
  same: { type: "boolean" },
  story: orNull(object(storyFields)),
});
/** A change to a finished film: the story, and pages whose place should look different. */
export const CHANGED_FILM_SCHEMA = object({
  said: text,
  ...storyFields,
  question: orNull(text),
  places: list(object({ page: integer, wish: text })),
});
const yes: Schema = { type: "boolean" };
export const TECHNIQUE_SCHEMA = object({ look: text, technique: text });
export const RECAST_SCHEMA = object({
  said: text,
  ...{ who: text, figure: text, look: text, technique: text },
});
const side = { type: "string", enum: ["left", "right", "none"] };
export const CHECK_POSES_SCHEMA = object({
  soles: list(side),
  ...{ eyeVisible: yes, faults: lines, remarks: text },
});
export const NEAR_SCHEMA = object({ way: text, speaks: yes, prompt: text });
export const CHECK_NEAR_SCHEMA = object({
  impression: text,
  ...{ eyeVisible: yes, damaged: yes, samePerson: yes, use: yes },
  ...{ reason: text, remarks: text },
});
const point = list(number);
export const MEASURE_SCHEMA = object({
  horizon: number,
  figure: orNull(
    object({
      ...{ why: text, feet: point, head: number },
      ...{ toward: orNull(point), ahead: orNull(point) },
    }),
  ),
  light: object({
    tint: point,
    side: number,
    rim: orNull(point),
    night: yes,
    shadowLean: number,
    shadowStrength: number,
  }),
  ...{ leaves: values, water: values, sky: values, lamps: values },
});
export const REVIEW_PAGES_SCHEMA = object({
  remarks: text,
  pages: list(object({ page: integer, fault: text, measured: MEASURE_SCHEMA })),
});
