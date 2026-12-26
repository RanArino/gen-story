/**
 * A film with an invented person is a short sequence of comic pages. Its story is agreed in
 * words first; the person, the places and the pictures follow from it.
 */
export const PERSON_ACTIONS = [
  "absent",
  "stand",
  "walkAway",
  "walkAwayAndStop",
  "lookUp",
  "lookAside",
] as const;
export type PersonAction = (typeof PERSON_ACTIONS)[number];
export function isWalk(action: PersonAction): boolean {
  return action === "walkAway" || action === "walkAwayAndStop";
}

export type StoryPage = {
  /** Index into the chosen photos. */
  photo: number;
  action: PersonAction;
  /** Vertical lines beside the picture; empty when the page is silent. */
  words: string[];
  /** The person seen near. `endsOn` describes the mouth at the end, for the drawing. */
  closeUp: { says: string[]; endsOn: string } | null;
  /** What the viewer learns here, shown to the creator. */
  adds: string;
};
export type Story = {
  title: string;
  /** One plain sentence: what the film tells. */
  message: string;
  /** What is different at the end. */
  change: string;
  /** Shown to the creator, in Japanese. */
  look: string;
  who: string;
  /** For drawing, in English. */
  technique: string;
  figure: string;
  pages: StoryPage[];
};

export const PERSON_FILM_LIMITS = {
  photos: 5,
  minPages: 3,
  maxPages: 5,
  /** Vertical lines and characters that fit beside a picture. */
  lines: 3,
  saysLines: 2,
  lineLength: 9,
} as const;

export const FACE_CHOICES = ["show", "hide"] as const;
/** "hide" means the pictures are drawn so that the eyes are never part of them. */
export type FaceChoice = (typeof FACE_CHOICES)[number];

/** Problems in plain words, so they can be sent back to the author (the AI) as they are. */
export function storyProblems(story: Story, photoCount: number): string[] {
  const L = PERSON_FILM_LIMITS;
  const out: string[] = [];
  for (const key of [
    "title",
    "message",
    "change",
    "look",
    "who",
    "technique",
    "figure",
  ] as const)
    if (!story[key].trim()) out.push(`"${key}" is empty.`);
  const { pages } = story;
  if (pages.length < L.minPages || pages.length > L.maxPages)
    out.push(
      `pages: ${pages.length} given, ${L.minPages} to ${L.maxPages} allowed.`,
    );
  if (pages.every((p) => p.action === "absent" && !p.closeUp))
    out.push("The person appears on no page.");
  if (pages.filter((p) => p.closeUp).length > 1)
    out.push("Only one page may have a closeUp.");
  const tooLong = (
    lines: string[],
    most: number,
    where: string,
    empty: boolean,
  ) => {
    if (!empty && !lines.length) out.push(`${where} needs a line.`);
    if (lines.length > most)
      out.push(`${where}: ${lines.length} lines given, ${most} fit.`);
    for (const line of lines) {
      if (!line.trim()) out.push(`${where} has an empty line.`);
      if ([...line].length > L.lineLength)
        out.push(
          `${where}: "${line}" has ${[...line].length} characters, ${L.lineLength} fit in a line.`,
        );
    }
  };
  pages.forEach((page, i) => {
    if (
      !Number.isInteger(page.photo) ||
      page.photo < 0 ||
      page.photo >= photoCount
    )
      out.push(`Page ${i} uses photo ${page.photo}, which does not exist.`);
    tooLong(page.words, L.lines, `The words of page ${i}`, true);
    if (page.closeUp)
      tooLong(
        page.closeUp.says,
        L.saysLines,
        `The closeUp of page ${i}`,
        false,
      );
    if (!page.adds.trim())
      out.push(`Page ${i} must say what the viewer learns ("adds").`);
  });
  for (let photo = 0; photo < photoCount; photo++)
    if (!pages.some((p) => p.photo === photo))
      out.push(`Photo ${photo} is not used.`);
  return out;
}

/** The drawings one person needs in one style. All are seen from behind. */
export const POSES = [
  "walkA",
  "walkB",
  "stand",
  "lookUp",
  "lookAside",
] as const;
export type PoseName = (typeof POSES)[number];
export function eachPose<T>(
  make: (name: PoseName, index: number) => T,
): Record<PoseName, T> {
  return Object.fromEntries(
    POSES.map((name, i) => [name, make(name, i)]),
  ) as Record<PoseName, T>;
}
/** Size of a drawing, and the point under the head on the ground, in its own pixels. */
export type PoseShape = {
  width: number;
  height: number;
  x: number;
  y: number;
  tall: number;
};

/** A point as a fraction of the drawing's width and height. */
export type PicturePoint = [x: number, y: number];
export type PlaceLight = {
  /** Colour the light gives to the person, 0..1.2 per channel. */
  tint: [r: number, g: number, b: number];
  /** -1 lit from the left, 1 from the right. */
  side: number;
  /** Bright edge from a lamp or low sun, or null. */
  rim: [r: number, g: number, b: number] | null;
  night: boolean;
  /** Direction the shadow falls, -1 left to 1 right, and its strength 0..1. */
  shadow: { lean: number; strength: number };
};
/** Where the person is on a page, and what moves in the drawing, as fractions of it. */
export type PagePlace = {
  /** What was measured; another photo or another kind of action needs a new measurement. */
  photo: number;
  action: PersonAction;
  figure: {
    horizon: number;
    /** Height of a person divided by the distance of the feet below the horizon. */
    scale: number;
    /** Where a walk begins; null when the person stands. */
    from: PicturePoint | null;
    /** Where the person stands, or where a walk ends. */
    to: PicturePoint;
    /** Height in the drawing to which the free ground ahead reaches; null when it ends at `to`. */
    ahead: number | null;
  } | null;
  light: PlaceLight;
  /** Polygons [x, y, x, y, ...]; lamps are [x, y, radius]. */
  areas: {
    leaves: number[][];
    water: number[][];
    sky: number[][];
    lamps: number[][];
  };
  clip: { hash: string; videoKey: string; posterKey: string } | null;
};
/** The near picture: one drawing, or three that differ only in the mouth. */
export type CloseUpPicture = {
  /** How the expression is withheld, or "shown". */
  way: string;
  panels: string[];
  width: number;
  height: number;
  /** The part that differs, as fractions [left, top, right, bottom]; null for one drawing. */
  mouth: [number, number, number, number] | null;
  /** False until it was looked at and found good. */
  checked: boolean;
};
/** The person as drawn for one film. */
export type PersonCast = {
  /** The person from four sides. */
  sheetKey: string;
  /** Null until they are drawn in the technique of the film. */
  poses: Record<PoseName, PoseShape & { key: string }> | null;
};
/** Everything a film with a person is made of. */
export type PersonWork = {
  story: Story;
  /** The drawn places, by picture name. */
  drawings: Record<string, string>;
  cast: PersonCast | null;
  closeUp: CloseUpPicture | null;
  /** One per page; a page whose photo or action changed is measured again. */
  places: PagePlace[] | null;
};
/** A change that is prepared beside the film, which stays as it is until the change is done. */
export type PendingChange = PersonWork & {
  request: string;
  /** What the AI says about it. */
  reply: string;
  /** What should be different in the place of a page. */
  wishes: { page: number; wish: string }[];
};
export type PersonFilm = Omit<PersonWork, "story" | "drawings"> & {
  expression: FaceChoice;
  /** The saved person in this film; null until a new one is accepted. */
  character: string | null;
  story: Story | null;
  /** What the story tells someone who has not been told the message. */
  heardAs: string | null;
  /** The same for the finished film. */
  seenAs: string | null;
  talk: { by: "creator" | "ai"; text: string }[];
  /** New images that may still be made without asking again. */
  imagesAllowed: number;
  pending: PendingChange | null;
};
export function newPersonFilm(
  expression: FaceChoice,
  character: string | null,
): PersonFilm {
  return {
    expression,
    character,
    story: null,
    heardAs: null,
    seenAs: null,
    talk: [],
    cast: null,
    closeUp: null,
    places: null,
    imagesAllowed: 0,
    pending: null,
  };
}

/** Name of the drawing made from a photo. */
export const placeName = (photo: number) => `photo${photo + 1}`;
const closeUpPage = (story: Story) => story.pages.find((p) => p.closeUp);

/** New images: how many are missing, and how many at most when some have to be drawn again. */
export type ImageCount = { needed: number; max: number };
const SPARES = { cast: 1, closeUp: 2 };
export function missingImages(
  work: Pick<PersonWork, "story" | "drawings" | "cast" | "closeUp">,
  photos: number,
): { cast: ImageCount; film: ImageCount } {
  const cast = work.cast ? (work.cast.poses ? 0 : 1) : 2;
  const near = closeUpPage(work.story) && !work.closeUp ? 1 : 0;
  let places = 0;
  for (let i = 0; i < photos; i++) if (!work.drawings[placeName(i)]) places++;
  return {
    cast: { needed: cast, max: cast && cast + SPARES.cast },
    film: { needed: places + near, max: places + near * (1 + SPARES.closeUp) },
  };
}

/** What can stay when the story changes. Everything that no longer fits is left out. */
export function changedWork(work: PersonWork, story: Story): PersonWork {
  const was = work.story;
  const restyled = story.technique !== was.technique;
  const recast = story.figure !== was.figure;
  const near = (s: Story) => {
    const page = closeUpPage(s);
    return page ? `${page.photo} ${page.closeUp!.endsOn}` : "";
  };
  return {
    story,
    drawings: restyled ? {} : work.drawings,
    cast: recast
      ? null
      : work.cast && restyled
        ? { ...work.cast, poses: null }
        : work.cast,
    closeUp:
      recast || restyled || near(story) !== near(was) ? null : work.closeUp,
    places: restyled ? null : work.places,
  };
}
