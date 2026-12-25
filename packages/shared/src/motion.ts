export type SavedMotionDto = {
  slug: string;
  builtIn: boolean;
  /** The saved motion it was developed from. */
  parent: string | null;
  savedAt: string | null;
  title: string;
  feeling: string;
  style: string;
  motion: string;
  sound: string;
  format: "portrait" | "landscape";
  seconds: number;
  /** Null when it is repeated for as many photos as the creator likes. */
  photosNeeded: number | null;
  previewUrl: string | null;
  posterUrl: string | null;
};
export type MotionPlanDto = {
  title: string;
  feeling: string;
  style: string;
  motion: string;
  sound: string;
  drawings: {
    name: string;
    photoId: string;
    prompt: string;
    /** What the AI wants to move from, and what differs on this photo. */
    anchor: string | null;
    variation: string | null;
    /** The finished drawing. */
    imageUrl: string | null;
    /** Earlier illustrations of the same photo that can be used instead of a new image. */
    existing: { id: string; imageUrl: string }[];
  }[];
};
/** Where the real photos are shown; everywhere else the film stays drawn. */
export type MotionRealPhotosDto = "none" | "last" | "each";
export type MotionAdjustDto = {
  strength: number;
  length: number;
  /** Null keeps the place the AI chose. */
  focus: [x: number, y: number] | null;
  /** Names of parts that stay still. */
  off: string[];
};
/** A finished film that repeats one motion, and what a person can still change. */
export type MotionFilmDto = {
  width: number;
  height: number;
  settings: {
    strength: number;
    length: number;
    realPhotos: MotionRealPhotosDto;
  };
  scenes: {
    photoId: string;
    anchor: string;
    variation: string;
    /** Before any adjustment. */
    seconds: number;
    focus: [x: number, y: number];
    parts: { name: string; label: string }[];
    adjust: MotionAdjustDto;
    imageUrl: string | null;
  }[];
};
/** A film in which an invented person appears: its story, agreed in words before any picture. */
export type PersonFilmDto = {
  expression: "show" | "hide";
  story: {
    message: string;
    change: string;
    look: string;
    who: string;
    pages: {
      photoId: string;
      action:
        | "absent"
        | "stand"
        | "walkAway"
        | "walkAwayAndStop"
        | "lookUp"
        | "lookAside";
      words: string[];
      /** What the person says when seen near; null without a near picture. */
      says: string[] | null;
      adds: string;
    }[];
  } | null;
  /** What the story tells someone who was not told the message. */
  heardAs: string | null;
  talk: { by: "creator" | "ai"; text: string }[];
};
export type MotionPieceDto = {
  id: string;
  createdAt: string;
  mode: "place" | "person";
  person: PersonFilmDto | null;
  start: "new" | "reuse" | "develop";
  from: string | null;
  photoIds: string[];
  line: string;
  realPhotos: MotionRealPhotosDto;
  state:
    | "planning"
    | "planned"
    | "casting"
    | "cast"
    | "drawing"
    | "composing"
    | "rendering"
    | "ready"
    | "failed";
  failedAt:
    | "planning"
    | "planned"
    | "casting"
    | "cast"
    | "drawing"
    | "composing"
    | "rendering"
    | null;
  error: string | null;
  model: string | null;
  plan: MotionPlanDto | null;
  film: MotionFilmDto | null;
  imagesMade: number;
  /** What the AI still sees as weak in its own film. */
  remarks: string | null;
  /** The change being applied. */
  request: string | null;
  videoUrl: string | null;
  posterUrl: string | null;
  savedAs: string | null;
  canSave: boolean;
  progress: {
    step:
      | "read"
      | "story"
      | "read-story"
      | "draw"
      | "write"
      | "check"
      | "render";
    /** 0..1, or null when it cannot be measured. */
    done: number | null;
  } | null;
  stopping: boolean;
};
export type MotionStudioDto = {
  /** False when the AI runtime chosen in Settings cannot make motion. */
  ready: boolean;
  pieces: MotionPieceDto[];
  motions: SavedMotionDto[];
};
