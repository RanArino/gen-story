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
  photosNeeded: number;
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
    /** The finished drawing. */
    imageUrl: string | null;
    /** Earlier illustrations of the same photo that can be used instead of a new image. */
    existing: { id: string; imageUrl: string }[];
  }[];
};
export type MotionPieceDto = {
  id: string;
  createdAt: string;
  start: "new" | "reuse" | "develop";
  from: string | null;
  photoIds: string[];
  line: string;
  state:
    | "planning"
    | "planned"
    | "drawing"
    | "composing"
    | "rendering"
    | "ready"
    | "failed";
  failedAt:
    | "planning"
    | "planned"
    | "drawing"
    | "composing"
    | "rendering"
    | null;
  error: string | null;
  model: string | null;
  plan: MotionPlanDto | null;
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
    step: "read" | "draw" | "write" | "check" | "render";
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
