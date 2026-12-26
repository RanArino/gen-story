import type { PersonFilm } from "./person-film";

/**
 * A motion is a short film described as data: drawings, when each part of a drawing appears,
 * shaders and sounds. Everything that depends on a particular photo lives in `params`
 * (the placement). The rest never changes when a motion is reused on other photos.
 *
 * A repeatable motion carries one photo and starts from the photo before it. A film repeats it
 * for every photo, so the whole film has one style, one timing and one sound, and only the
 * placement differs from photo to photo.
 */
export const MOTION_PARAM_KINDS = [
  "cue", // [[seconds]]
  "number", // [[value]]
  "color", // [[r, g, b]] 0..1
  "point", // [[x, y]] pixels
  "points", // [[x, y, z?, w?], ...] in the order they act
  "track", // [[seconds, x, y, size], ...] a moving object
  "paths", // [[radius, delay, duration, x, y, x, y, ...], ...] one row per brush stroke
  "areas", // [[x, y, x, y, x, y, ...], ...] one row per polygon
] as const;
export type MotionParamKind = (typeof MOTION_PARAM_KINDS)[number];
export type MotionParam = {
  name: string;
  kind: MotionParamKind;
  /** The picture the values are measured on; null for times and plain values. */
  picture: string | null;
  /** What to look for in a new photo. */
  meaning: string;
  /**
   * Short name shown to the creator when this is something of the photo that moves and that a
   * film can do without (leaves, water, lamps). Its values may be empty.
   */
  part?: string | null;
  values: number[][];
};
export type MotionPicture = {
  name: string;
  /** `before` is what the film shows when this photo's turn comes: the last photo, or paper. */
  source: "drawing" | "photo" | "before";
  /** Index into the chosen photos. */
  photo: number;
  /** What to draw; null for a photo. */
  prompt: string | null;
};
export const MOTION_STROKE_ORDERS = [
  "up",
  "down",
  "left",
  "right",
  "center",
  "point",
] as const;
export type MotionStrokeGroup = {
  area: string | null;
  outside: boolean;
  from: string;
  to: string;
  radius: number;
  length: number;
  spacing: number;
  seconds: number;
  jitter: number;
  dry: number;
  order: (typeof MOTION_STROKE_ORDERS)[number];
  point: string | null;
  /** Degrees; null follows the marks of the drawing. */
  angle: number | null;
};
export type MotionMap = {
  name: string;
  kind: "strokes" | "rub" | "wash";
  picture: string | null;
  seed: number;
  /** strokes */
  brush: { paths: string; from: string; dry: number }[] | null;
  groups: MotionStrokeGroup[] | null;
  /** wash: a `points` param, third value = delay 0..1 */
  drops: string | null;
  hold: number | null;
  rough: number | null;
  /** rub */
  rows: number | null;
  radius: number | null;
  loops: number | null;
};
export type MotionPass = {
  name: string;
  /** Cue names; null means from the start / to the end. */
  from: string | null;
  to: string | null;
  glsl: string;
};
export const MOTION_VOICES = [
  "noise",
  "tone",
  "pluck",
  "glass",
  "bell",
  "brush",
  "rub",
  "press",
  "step",
  "drop",
  "wind",
  "water",
  "bird",
  "cicada",
] as const;
export const MOTION_SOUND_SHAPES = ["hit", "swell", "fade", "steady"] as const;
export type MotionSound = {
  voice: (typeof MOTION_VOICES)[number];
  /** Cue name plus an offset in seconds. */
  at: string;
  offset: number;
  seconds: number;
  gain: number;
  pan: number;
  panTo: number;
  /** Hz; 0 uses the voice's own pitch. */
  pitch: number;
  pitchTo: number;
  /** Midi notes used in turn by repeats; empty uses pitch. */
  notes: number[];
  attack: number;
  rough: number;
  rate: number;
  echo: number;
  shape: (typeof MOTION_SOUND_SHAPES)[number];
  /**
   * One event per entry of this `points`/`paths` param, panned to its place. With an `areas`
   * param the sound plays as usual, but only when the photo has such an area.
   */
  each: string | null;
  repeat: number;
  over: number;
  /** 0 = strictly regular, 1 = scattered. */
  scatter: number;
};
export type Motion = {
  version: 1;
  title: string;
  /** Four plain lines shown to the creator. */
  feeling: string;
  style: string;
  motion: string;
  sound: string;
  format: "portrait" | "landscape";
  seconds: number;
  pictures: MotionPicture[];
  params: MotionParam[];
  maps: MotionMap[];
  /** GLSL shared by every pass. */
  common: string;
  passes: MotionPass[];
  sounds: MotionSound[];
  /** Markdown: when this motion fits and how to place it on other photos. */
  howToPlace: string;
};

export const MOTION_LIMITS = {
  /** Photos inside one motion that is not repeatable. */
  photos: 3,
  /** Photos in a film that repeats one motion. */
  filmPhotos: 12,
  pictures: 8,
  params: 60,
  rows: 64,
  maps: 8,
  passes: 5,
  sounds: 60,
  glsl: 40_000,
  minSeconds: 6,
  maxSeconds: 24,
} as const;

/** The pictures of every repeatable motion. */
export const REPEATABLE_PICTURES = [
  { name: "earlier", source: "before" },
  { name: "drawing", source: "drawing" },
  { name: "photo", source: "photo" },
] as const;
export function isRepeatable(m: Pick<Motion, "pictures">): boolean {
  return m.pictures.some((p) => p.source === "before");
}

const NAME = /^[a-z][A-Za-z0-9]{0,23}$/;
export function motionSize(format: Motion["format"]) {
  return format === "portrait"
    ? { width: 1080, height: 1440 }
    : { width: 1440, height: 1080 };
}

function rowProblem(p: MotionParam): string | null {
  const bad = (text: string) => `Param "${p.name}" (${p.kind}): ${text}`;
  if (!Array.isArray(p.values) || p.values.length > MOTION_LIMITS.rows)
    return bad(`needs at most ${MOTION_LIMITS.rows} rows.`);
  if (
    p.values.some(
      (r) =>
        !Array.isArray(r) ||
        r.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e5),
    )
  )
    return bad("has a value that is not a usable number.");
  const single = { cue: 1, number: 1, color: 3, point: 2 }[p.kind as string];
  if (single != null)
    return p.values.length === 1 && p.values[0]!.length === single
      ? null
      : bad(`needs exactly one row of ${single} value(s).`);
  if (p.kind === "points")
    return p.values.every((r) => r.length >= 2 && r.length <= 4)
      ? null
      : bad("rows are [x, y] with up to two extra values.");
  if (p.kind === "track") {
    if (p.values.length < 2 || p.values.some((r) => r.length !== 4))
      return bad("needs two or more rows of [seconds, x, y, size].");
    return p.values.every((r, i) => i === 0 || r[0]! > p.values[i - 1]![0]!)
      ? null
      : bad("times must increase.");
  }
  if (p.kind === "paths")
    return p.values.every(
      (r) =>
        r.length >= 7 &&
        r.length % 2 === 1 &&
        r[0]! > 0 &&
        r[1]! >= 0 &&
        r[2]! > 0,
    )
      ? null
      : bad(
          "rows are [radius, delay, duration, x, y, x, y, ...] with two or more points.",
        );
  return p.values.every((r) => r.length >= 6 && r.length % 2 === 0)
    ? null
    : bad("rows are polygons [x, y, x, y, x, y, ...].");
}

/** Problems in plain words, so they can be sent back to the author (the AI) as they are. */
export function motionProblems(m: Motion, photoCount?: number): string[] {
  const out: string[] = [];
  const L = MOTION_LIMITS;
  if (!(m.seconds >= L.minSeconds && m.seconds <= L.maxSeconds))
    out.push(`seconds must be ${L.minSeconds} to ${L.maxSeconds}.`);
  const count = (what: string, n: number, min: number, max: number) => {
    if (n < min || n > max)
      out.push(`${what}: ${n} given, ${min} to ${max} allowed.`);
  };
  count("pictures", m.pictures.length, 1, L.pictures);
  count("params", m.params.length, 0, L.params);
  count("maps", m.maps.length, 0, L.maps);
  count("passes", m.passes.length, 1, L.passes);
  count("sounds", m.sounds.length, 1, L.sounds);
  for (const [what, list] of [
    ["picture", m.pictures],
    ["param", m.params],
    ["map", m.maps],
    ["pass", m.passes],
  ] as const) {
    const seen = new Set<string>();
    for (const { name } of list) {
      if (!NAME.test(name))
        out.push(
          `${what} name "${name}" must be camelCase letters and digits.`,
        );
      if (seen.has(name)) out.push(`${what} name "${name}" is used twice.`);
      seen.add(name);
    }
  }
  const pictures = new Set(m.pictures.map((p) => p.name));
  const params = new Map(m.params.map((p) => [p.name, p]));
  const need = (
    name: string | null,
    kinds: MotionParamKind[],
    where: string,
  ) => {
    if (name === null) return;
    const p = params.get(name);
    if (!p || !kinds.includes(p.kind))
      out.push(
        `${where} refers to "${name}", which is not a ${kinds.join("/")} param.`,
      );
  };
  for (const p of m.pictures) {
    if (
      !Number.isInteger(p.photo) ||
      p.photo < 0 ||
      p.photo >= (photoCount ?? L.photos)
    )
      out.push(
        `Picture "${p.name}" uses photo ${p.photo}, which does not exist.`,
      );
    if (p.source === "drawing" && !p.prompt?.trim())
      out.push(`Drawing "${p.name}" needs a prompt.`);
  }
  if (!m.pictures.some((p) => p.source === "photo"))
    out.push("One picture needs source photo: the film ends on it.");
  if (isRepeatable(m)) {
    if (m.seconds > 12)
      out.push("A motion that is repeated takes 6 to 12 seconds.");
    const shape = (list: readonly { name: string; source: string }[]) =>
      list.map((p) => `${p.name} (${p.source})`).join(", ");
    if (shape(m.pictures) !== shape(REPEATABLE_PICTURES))
      out.push(`pictures must be exactly ${shape(REPEATABLE_PICTURES)}.`);
    need("focus", ["point"], "The creator's marker");
    need("strength", ["number"], "The creator's strength setting");
    if (params.get("strength")?.picture != null)
      out.push(
        'Param "strength" belongs to the whole film; its picture is null.',
      );
    if (params.get("focus")?.picture === null)
      out.push('Param "focus" is measured on the drawing.');
  }
  for (const p of m.params) {
    if (p.part && p.kind !== "areas" && p.kind !== "points")
      out.push(
        `Param "${p.name}" has a part name, so it must be areas or points.`,
      );
    if (p.part && m.maps.some((map) => map.drops === p.name))
      out.push(
        `Param "${p.name}" can be switched off, so no map may start from it.`,
      );
    const problem = rowProblem(p);
    if (problem) out.push(problem);
    else if (
      p.kind === "cue" &&
      !(p.values[0]![0]! >= 0 && p.values[0]![0]! <= m.seconds)
    )
      out.push(`Cue "${p.name}" is outside the film.`);
    if (p.picture !== null && !pictures.has(p.picture))
      out.push(
        `Param "${p.name}" is placed on unknown picture "${p.picture}".`,
      );
  }
  for (const map of m.maps) {
    const where = `Map "${map.name}"`;
    if (map.picture !== null && !pictures.has(map.picture))
      out.push(`${where} uses unknown picture "${map.picture}".`);
    if (map.kind === "wash") {
      if (map.drops === null) out.push(`${where} needs drops.`);
      need(map.drops, ["points", "point"], where);
      if (map.drops !== null && params.get(map.drops)?.values.length === 0)
        out.push(`${where} needs at least one drop.`);
    }
    if (map.kind === "strokes") {
      if (map.picture === null) out.push(`${where} needs a picture to follow.`);
      if (!map.groups?.length && !map.brush?.length)
        out.push(`${where} needs groups or brush paths.`);
      for (const b of map.brush ?? []) {
        need(b.paths, ["paths"], where);
        need(b.from, ["cue"], where);
      }
      for (const g of map.groups ?? []) {
        need(g.area, ["areas"], where);
        need(g.from, ["cue"], where);
        need(g.to, ["cue"], where);
        need(g.point, ["point"], where);
        if (!(g.radius >= 6 && g.spacing >= 8 && g.length >= 4))
          out.push(
            `${where}: radius of 6 or more, spacing of 8 or more and length of 4 or more are required.`,
          );
        const at = (n: string) => params.get(n)?.values[0]?.[0] ?? 0;
        if (at(g.to) - at(g.from) < g.seconds)
          out.push(
            `${where}: "${g.from}" to "${g.to}" is shorter than one stroke.`,
          );
      }
    }
  }
  const code = m.common + m.passes.map((p) => p.glsl).join("");
  if (code.length > L.glsl) out.push(`Shaders exceed ${L.glsl} characters.`);
  if (/#\s*(version|extension|pragma|include)/.test(code))
    out.push("Shaders may not use #version, #extension, #pragma or #include.");
  for (const p of m.passes) {
    need(p.from, ["cue"], `Pass "${p.name}"`);
    need(p.to, ["cue"], `Pass "${p.name}"`);
    if (!/\bvoid\s+main\s*\(/.test(p.glsl))
      out.push(`Pass "${p.name}" has no main().`);
  }
  const last = m.passes.at(-1);
  if (last && (last.from !== null || last.to !== null))
    out.push(
      "The last pass draws the screen, so its from and to must be null.",
    );
  m.sounds.forEach((s, i) => {
    const where = `Sound ${i + 1} (${s.voice})`;
    need(s.at, ["cue"], where);
    need(s.each, ["points", "paths", "areas"], where);
    if (
      !(
        s.gain >= 0 &&
        s.gain <= 1 &&
        s.seconds > 0 &&
        s.seconds <= L.maxSeconds
      )
    )
      out.push(`${where}: gain is 0..1 and seconds is above 0.`);
    if (!(s.repeat >= 1 && s.repeat <= 64))
      out.push(`${where}: repeat is 1..64.`);
  });
  return out;
}

export type MotionPlacement = {
  params: { name: string; values: number[][] }[];
};
/**
 * Puts a saved motion on new photos. Only parameter values and what the drawings show can
 * change; shaders, maps and sounds are taken from the saved motion as they are.
 */
export function applyPlacement(
  base: Motion,
  placement: MotionPlacement,
  pictures: readonly { name: string; photo: number; prompt: string | null }[],
): Motion {
  const known = new Set(base.params.map((p) => p.name));
  const unknown = placement.params.filter((p) => !known.has(p.name));
  if (unknown.length)
    throw new Error(
      `Unknown params: ${unknown.map((p) => p.name).join(", ")}.`,
    );
  const values = new Map(placement.params.map((p) => [p.name, p.values]));
  const shown = new Map(pictures.map((p) => [p.name, p]));
  return {
    ...base,
    pictures: base.pictures.map((p) => {
      const next = shown.get(p.name);
      return next
        ? {
            ...p,
            photo: next.photo,
            prompt: p.source === "photo" ? null : (next.prompt ?? p.prompt),
          }
        : p;
    }),
    params: base.params.map((p) => ({
      ...p,
      values: values.get(p.name) ?? p.values,
    })),
  };
}
/** The part that must stay byte-identical when a motion is reused. */
export function motionCore(m: Motion) {
  return { common: m.common, passes: m.passes, maps: m.maps, sounds: m.sounds };
}

/** Small changes a person makes after the AI has decided. 1 and null leave its choice. */
export type MotionSettings = { strength: number; length: number };
/** Where the real photos are shown. Everywhere else a turn ends on its finished drawing. */
export const MOTION_REAL_PHOTOS = ["none", "last", "each"] as const;
export type MotionRealPhotos = (typeof MOTION_REAL_PHOTOS)[number];
export type MotionFilmSettings = MotionSettings & {
  realPhotos: MotionRealPhotos;
};
export function endsOnRealPhoto(
  choice: MotionRealPhotos,
  turn: number,
  turns: number,
): boolean {
  return choice === "each" || (choice === "last" && turn === turns - 1);
}
export type MotionAdjust = MotionSettings & {
  focus: [x: number, y: number] | null;
  /** Names of the params whose part stays still. */
  off: string[];
};
/** One photo's turn in a film that repeats a motion. */
export type MotionScene = {
  /** The drawing in the plan that belongs to this photo. */
  picture: string;
  /** What the AI took as the point to move from, and what differs here, in its words. */
  anchor: string;
  variation: string;
  params: MotionPlacement["params"];
  /** How strongly things move here, chosen by the AI for a song; 1 when it is left out. */
  strength?: number;
  adjust: MotionAdjust;
  /** The rendered scene, used again while nothing in it changes. */
  clip: { hash: string; videoKey: string; posterKey: string } | null;
};
export const NO_ADJUST: MotionAdjust = {
  strength: 1,
  length: 1,
  focus: null,
  off: [],
};
export const MOTION_ADJUST_RANGE = {
  strength: [0, 2],
  length: [0.6, 1.6],
} as const;

const isPlaced = (p: MotionParam) => p.picture !== null || p.kind === "track";
/**
 * One film has one timing, one palette and one sound, so a photo may only bring its own
 * measurements, and it must bring all of them.
 */
export function scenePlacementProblems(
  film: Motion,
  params: MotionPlacement["params"],
): string[] {
  const given = new Set(params.map((p) => p.name));
  const own = new Map(film.params.map((p) => [p.name, p]));
  const out: string[] = [];
  for (const name of given) {
    const p = own.get(name);
    if (!p) out.push(`Unknown param "${name}".`);
    else if (!isPlaced(p))
      out.push(
        `Param "${name}" is the same for the whole film and cannot change for one photo.`,
      );
  }
  for (const p of film.params)
    if (isPlaced(p) && !given.has(p.name))
      out.push(`Param "${p.name}" is missing. Measure it on this photo.`);
  const { width, height } = motionSize(film.format);
  const [x, y] = params.find((p) => p.name === "focus")?.values[0] ?? [0, 0];
  if (!(x! >= 0 && x! <= width && y! >= 0 && y! <= height))
    out.push("The focus is outside the picture.");
  return out;
}
/** The film's motion on one photo, with the creator's adjustments, and how long it takes. */
export function sceneMotion(
  film: Motion,
  scene: Pick<MotionScene, "params" | "strength" | "adjust">,
  settings: MotionSettings,
): { motion: Motion; seconds: number } {
  const { adjust } = scene;
  const strength = (scene.strength ?? 1) * settings.strength * adjust.strength;
  const placed = applyPlacement(film, scene, []);
  return {
    motion: {
      ...placed,
      params: placed.params.map((p) => {
        if (p.name === "strength")
          return {
            ...p,
            values: [[p.values[0]![0]! * strength]],
          };
        if (p.name === "focus" && adjust.focus)
          return { ...p, values: [[...adjust.focus]] };
        return p.part && adjust.off.includes(p.name) ? { ...p, values: [] } : p;
      }),
    },
    seconds: film.seconds * settings.length * adjust.length,
  };
}

/** What the AI found out about a song. Its words are described, never quoted. */
export type SongReading = {
  title: string;
  artist: string;
  /** Beats in a minute; null when no tempo is known. */
  bpm: number | null;
  /** Beats in a bar. */
  beats: number;
  feeling: string;
  /** How the song goes from quiet to open. */
  course: string;
  /** What can be seen in its words. */
  scenery: string;
  sources: string[];
};
/** The creator adds the song when they post the film; here only its name is known. */
export type MotionSong = {
  /** As the creator typed it. */
  asked: string;
  /** Null until it has been looked up. */
  found: SongReading | null;
};
export type SongTempo = { bpm: number; beats: number };
export function tempoOf(song: MotionSong | null): SongTempo | null {
  const found = song?.found;
  return found?.bpm ? { bpm: found.bpm, beats: found.beats } : null;
}
/**
 * The length of one photo's turn that fills 1, 2, 4, 8... bars and is nearest to the motion's
 * own. Doubling keeps the turns on the phrases of the song, and a source that counts the beat
 * twice as fast or half as fast leads to the same length.
 */
export function turnInBars(
  seconds: number,
  { bpm, beats }: SongTempo,
): { bars: number; seconds: number } {
  const bar = (60 / bpm) * beats;
  const bars = 2 ** Math.max(0, Math.round(Math.log2(seconds / bar)));
  return { bars, seconds: bars * bar };
}
/** A motion may ask for the seconds of one beat with a number param of this name. */
export const BEAT_PARAM = "beat";
export function withBeat(motion: Motion, seconds: number): Motion {
  return {
    ...motion,
    params: motion.params.map((p) =>
      p.name === BEAT_PARAM && p.kind === "number"
        ? { ...p, values: [[seconds]] }
        : p,
    ),
  };
}

export const MOTION_PIECE_STATES = [
  "planning",
  "planned",
  "casting",
  "cast",
  "drawing",
  "composing",
  "rendering",
  "ready",
  "failed",
] as const;
export type MotionPieceState = (typeof MOTION_PIECE_STATES)[number];
/** States in which the pipeline is working and the piece cannot be changed. */
export function isMotionPieceBusy(state: MotionPieceState): boolean {
  return !["planned", "cast", "ready", "failed"].includes(state);
}
export type MotionStart = "new" | "reuse" | "develop";
export type MotionPlan = {
  /** Short English name used when the motion is saved. */
  slug: string;
  title: string;
  feeling: string;
  style: string;
  motion: string;
  sound: string;
  /** What was taken from the song, when the creator named one. */
  song?: string | null;
  pictures: MotionPicture[];
  /** What the AI intends for each photo, in order; null for a motion that is not repeated. */
  scenes: { anchor: string; variation: string; strength?: number }[] | null;
};
export const MOTION_MODES = ["place", "person"] as const;
/** A film of places, or a film in which an invented person appears. */
export type MotionMode = (typeof MOTION_MODES)[number];
export type MotionPiece = {
  id: string;
  projectId: string;
  createdAt: string;
  mode: MotionMode;
  /** Everything a film with a person has of its own; null for a film of places. */
  person: PersonFilm | null;
  start: MotionStart;
  /** The saved motion this piece reuses or develops. */
  from: string | null;
  photoIds: string[];
  /** The creator's own words, kept as written. */
  line: string;
  song: MotionSong | null;
  state: MotionPieceState;
  /** Which step failed, so a retry continues from there. */
  failedAt: Exclude<MotionPieceState, "failed" | "ready"> | null;
  error: string | null;
  model: string | null;
  plan: MotionPlan | null;
  /** Finished drawings by picture name; kept across retries so no image is made twice. */
  drawings: Record<string, string>;
  imagesMade: number;
  motion: Motion | null;
  /** One per photo when the film repeats its motion, otherwise null. */
  scenes: MotionScene[] | null;
  settings: MotionFilmSettings;
  /** What the AI still sees as weak after its last allowed correction. */
  remarks: string | null;
  /** Requested change waiting to be applied. */
  request: string | null;
  videoKey: string | null;
  posterKey: string | null;
  savedAs: string | null;
};
