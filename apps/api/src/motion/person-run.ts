import {
  placeName,
  type MotionPiece,
  type MotionPlan,
  type PersonFilm,
  type PersonWork,
  type Story,
} from "@gen-story/domain";
import type {
  CharacterLibrary,
  joinMotionClips,
  renderPersonClip,
  renderPersonStills,
} from "@gen-story/infrastructure/motion";
import type { MotionAgent, MotionQuestion } from "./agent";
import type { DrawImage, MotionStep } from "./service";

export type PersonRenderer = {
  stills: typeof renderPersonStills;
  clip: typeof renderPersonClip;
  join: typeof joinMotionClips;
};
export type PersonTools = {
  agent: MotionAgent;
  draw: DrawImage;
  characters: CharacterLibrary;
  renderer: PersonRenderer;
  /** The chosen photos, upright and whole. */
  photos(piece: MotionPiece): Promise<Buffer[]>;
  read(key: string): Promise<Buffer>;
  /** Films are rendered one after another. */
  alone<T>(work: () => Promise<T>): Promise<T>;
};
type Hooks = {
  signal: AbortSignal;
  progress(step: MotionStep, done?: number | null): void;
  save(change: Partial<MotionPiece>): MotionPiece;
  /** Files no version of the film uses any more are deleted after the run. */
  put(name: string, body: Uint8Array, contentType: string): Promise<string>;
};

/** The parts of a plan that every film has: its name, and one drawing per photo. */
export function personPlan(
  slug: string,
  story: Story,
  photos: number,
): MotionPlan {
  return {
    slug,
    title: story.title,
    feeling: story.message,
    style: story.look,
    motion: "",
    sound: "",
    pictures: Array.from({ length: photos }, (_, photo) => ({
      name: placeName(photo),
      source: "drawing",
      photo,
      prompt: story.technique,
    })),
    scenes: null,
  };
}

/** What a film with a person is made of now: a change that is being made, or the film itself. */
export function workOf(piece: MotionPiece): PersonWork {
  const film = piece.person!;
  const { story, cast, closeUp, places } = film;
  return (
    film.pending ?? {
      ...{ story: story!, drawings: piece.drawings },
      ...{ cast, closeUp, places },
    }
  );
}

/** One run of the service on a film with a person. Everything that is finished is saved at once. */
export class PersonRun {
  constructor(
    readonly tools: PersonTools,
    public piece: MotionPiece,
    private readonly hooks: Hooks,
  ) {}
  get signal() {
    return this.hooks.signal;
  }
  get progress() {
    return this.hooks.progress;
  }
  get film(): PersonFilm {
    return this.piece.person!;
  }
  get work(): PersonWork {
    return workOf(this.piece);
  }

  save(change: Partial<MotionPiece>) {
    this.piece = this.hooks.save(change);
  }
  saveFilm(change: Partial<PersonFilm>) {
    this.save({ person: { ...this.film, ...change } });
  }
  keep(change: Partial<PersonWork>) {
    const { pending } = this.film;
    if (pending) return this.saveFilm({ pending: { ...pending, ...change } });
    const { drawings = this.piece.drawings, ...rest } = change;
    this.save({
      drawings,
      person: { ...this.film, ...rest },
      ...(change.story && this.planFor(change.story)),
    });
  }
  private planFor(story: Story): Partial<MotionPiece> {
    const { plan, photoIds } = this.piece;
    return plan ? { plan: personPlan(plan.slug, story, photoIds.length) } : {};
  }
  /** The prepared change becomes the film. */
  settle(change: Partial<MotionPiece>) {
    const { pending, talk } = this.film;
    if (!pending) return this.save({ ...change, request: null });
    const { request, reply, wishes: _, drawings, ...work } = pending;
    this.save({
      ...change,
      ...this.planFor(work.story),
      drawings,
      request: null,
      person: {
        ...{ ...this.film, ...work, pending: null },
        talk: [
          ...talk,
          { by: "creator", text: request },
          { by: "ai", text: reply },
        ],
      },
    });
  }

  put(name: string, body: Uint8Array) {
    const type = name.endsWith(".png")
      ? "image/png"
      : name.endsWith(".mp4")
        ? "video/mp4"
        : "image/jpeg";
    const [stem, ending] = name.split(".");
    return this.hooks.put(`${stem}-${Date.now()}.${ending}`, body, type);
  }

  async ask<T>(
    task: MotionQuestion["task"],
    schema: Record<string, unknown>,
    prompt: string,
    images: Uint8Array[],
  ): Promise<T> {
    const { signal } = this;
    const answer = await this.tools.agent.ask({
      ...{ task, schema, prompt, images, signal },
    });
    if (answer.model !== this.piece.model) this.save({ model: answer.model });
    return answer.value as T;
  }

  /** One new image. The number the creator agreed to goes down before it is asked for. */
  async draw(
    prompt: string,
    images: Uint8Array[],
    size: Parameters<DrawImage>[2],
  ): Promise<Uint8Array> {
    this.signal.throwIfAborted();
    const { imagesAllowed } = this.film;
    if (imagesAllowed < 1)
      throw new Error("No further image was agreed with the creator.");
    this.saveFilm({ imagesAllowed: imagesAllowed - 1 });
    const body = await this.tools.draw(prompt, images, size);
    this.save({ imagesMade: this.piece.imagesMade + 1 });
    return body;
  }
}
