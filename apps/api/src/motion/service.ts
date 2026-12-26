import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { ApplicationDependencies } from "@gen-story/application";
import {
  applyPlacement,
  eachPose,
  endsOnRealPhoto,
  isMotionPieceBusy,
  isRepeatable,
  isVisibleInSceneHistory,
  MOTION_ADJUST_RANGE,
  motionCore,
  motionProblems,
  motionSize,
  NO_ADJUST,
  REPEATABLE_PICTURES,
  sceneMotion,
  scenePlacementProblems,
  tempoOf,
  turnInBars,
  withBeat,
  missingImages,
  newPersonFilm,
  PERSON_FILM_LIMITS,
  type FaceChoice,
  type ImageCount,
  type Motion,
  type MotionAdjust,
  type MotionFilmSettings,
  type MotionPicture,
  type MotionPiece,
  type MotionPlacement,
  type MotionPlan,
  type MotionRealPhotos,
  type MotionScene,
  type MotionSettings,
  type MotionStart,
} from "@gen-story/domain";
import {
  joinMotionClips,
  MotionRenderError,
  photosNeeded,
  renderMotionClip,
  renderMotionStills,
  renderPersonClip,
  renderPersonStills,
  type CharacterLibrary,
  type SavedCharacter,
  type MotionLibrary,
  type MotionShot,
  type SavedMotion,
} from "@gen-story/infrastructure/motion";
import type {
  MotionPieceDto,
  MotionStudioDto,
  SavedCharacterDto,
  SavedMotionDto,
} from "@gen-story/shared";
import type { MotionAgent } from "./agent";
import { makePersonFilm } from "./person-maker";
import { PersonRun, workOf, type PersonRenderer } from "./person-run";
import {
  difference,
  drawingSheet,
  filmSized,
  frameSheet,
  gridSheet,
  motionFormat,
  paperSheet,
  photoSheet,
  placementSheet,
  sameShape,
  uprightJpeg,
} from "./pictures";
import {
  drawingPrompt,
  filmComposePrompt,
  filmPlanPrompt,
  filmReviewPrompt,
  placePrompt,
  planPrompt,
  reviewPrompt,
  scenePrompt,
} from "./prompts";
import { stopped, type SqliteMotionPieceRepository } from "./repository";
import { lookUpSong } from "./song";
import {
  COMPOSE_SCHEMA,
  FILM_PLAN_SCHEMA,
  PLACE_SCHEMA,
  PLAN_SCHEMA,
  REVIEW_FILM_SCHEMA,
  REVIEW_MOTION_SCHEMA,
  REVIEW_PLACEMENT_SCHEMA,
  REVIEW_SCENES_SCHEMA,
  SCENE_SCHEMA,
  SONG_FILM_PLAN_SCHEMA,
  SONG_PLAN_SCHEMA,
} from "./response-schemas";

export type DrawImage = (
  prompt: string,
  images: Uint8Array[],
  size: { width: number; height: number },
) => Promise<Uint8Array>;
const DRAWING_SIZE = {
  portrait: { width: 1152, height: 1536 },
  landscape: { width: 1536, height: 1152 },
};
export type MotionRenderer = {
  stills: typeof renderMotionStills;
  clip: typeof renderMotionClip;
  join: typeof joinMotionClips;
  person: Omit<PersonRenderer, "join">;
};
type Deps = Pick<
  ApplicationDependencies,
  | "photoAssets"
  | "storyboards"
  | "scenes"
  | "generatedImages"
  | "generationRequests"
  | "testGenerationBatches"
  | "objectStorage"
>;
export type MotionStep = NonNullable<MotionPieceDto["progress"]>["step"];
type Progress = { step: MotionStep; done: number | null };
type Run = { projectId: string; abort: AbortController; progress: Progress };
type Sheets = Record<string, Buffer>;
/** What is rendered: a change becomes part of the piece only when its film is finished. */
type Take = Pick<MotionPiece, "scenes" | "settings" | "remarks"> & {
  motion: Motion;
};
type Made = Take & { model: string | null };
type Checked = { frames: Buffer[] | null; problems: string[] };

const MOTION_FILES = "data/uploads/motions/";
const MAX_CORRECTIONS = 3;
const MAX_REVIEWS = 2;
const REVIEW_FRAMES = 16;
/** Photos measured by the AI at the same time. */
const SCENES_AT_ONCE = 3;
/** How long the finished picture stands before the film goes on or ends. */
const HOLD = { once: 1.4, repeated: 0.9 };
/** Mean difference per colour value that JPEG alone can cause. */
const SAME_PICTURE = 5;

/** A request the creator can correct. */
export class MotionRequestError extends Error {}

/** Plan for one motion that is repeated for every photo, as the AI returns it. */
export type FilmPlanAnswer = Omit<MotionPlan, "pictures" | "scenes"> & {
  scenes: {
    anchor: string;
    variation: string;
    prompt: string;
    strength?: number;
  }[];
};
export function filmPlan({ scenes, ...plan }: FilmPlanAnswer): MotionPlan {
  return {
    ...plan,
    pictures: scenes.map(({ prompt }, photo) => ({
      name: `photo${photo + 1}`,
      source: "drawing",
      photo,
      prompt,
    })),
    scenes: scenes.map(({ prompt: _, ...scene }) => scene),
  };
}
export function filmPlanProblems(
  { scenes }: FilmPlanAnswer,
  photoCount: number,
): string[] {
  if (scenes.length !== photoCount)
    return [`scenes needs exactly ${photoCount} entries, one per photo.`];
  return scenes.flatMap((s, i) => [
    ...(s.anchor.trim() && s.variation.trim() && s.prompt.trim()
      ? []
      : [`Scene ${i} needs an anchor, a variation and a prompt.`]),
    ...(s.strength === undefined || (s.strength >= 0.4 && s.strength <= 1.6)
      ? []
      : [`Scene ${i} needs a strength from 0.4 to 1.6.`]),
  ]);
}

const drawingOf = (pictures: MotionPicture[], photo: number) =>
  pictures.find((p) => p.source === "drawing" && p.photo === photo);

export function planProblems(
  plan: MotionPlan,
  photoCount: number,
  base: Motion,
  realPhotos: MotionRealPhotos,
): string[] {
  const out: string[] = [];
  const shape = (list: MotionPicture[]) =>
    list.map((p) => `${p.name}:${p.source}`).join(", ");
  if (shape(plan.pictures) !== shape(base.pictures))
    out.push(`pictures must be exactly ${shape(base.pictures)}.`);
  const names = plan.pictures.map((p) => p.name);
  if (new Set(names).size !== names.length)
    out.push("Picture names must be unique.");
  for (const p of plan.pictures) {
    if (!/^[a-z][A-Za-z0-9]{0,23}$/.test(p.name))
      out.push(`Picture name "${p.name}" must be camelCase.`);
    if (!Number.isInteger(p.photo) || p.photo < 0 || p.photo >= photoCount)
      out.push(`Picture "${p.name}" uses a photo that does not exist.`);
    if (p.source === "drawing" && !p.prompt?.trim())
      out.push(`Drawing "${p.name}" needs a prompt.`);
  }
  for (let i = 0; i < photoCount; i++)
    if (!plan.pictures.some((p) => p.photo === i))
      out.push(`Photo ${i} is not used.`);
  if (realPhotos === "none")
    for (const p of plan.pictures)
      if (p.source === "photo" && !drawingOf(plan.pictures, p.photo))
        out.push(`Picture "${p.name}" needs a photo that is also drawn.`);
  return out;
}

export class MotionService {
  private readonly runs = new Map<string, Run>();
  /** Rendering uses the whole GPU, so films are rendered one after another. */
  private rendering: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly deps: Deps,
    readonly repository: SqliteMotionPieceRepository,
    readonly library: MotionLibrary,
    readonly characters: CharacterLibrary,
    private readonly agent: MotionAgent,
    private readonly draw: DrawImage,
    /** False when the runtime chosen in Settings cannot make motion. */
    private readonly ready: () => boolean,
    private readonly renderer: MotionRenderer = {
      stills: renderMotionStills,
      clip: renderMotionClip,
      join: joinMotionClips,
      person: { stills: renderPersonStills, clip: renderPersonClip },
    },
  ) {}

  // ---- What the screen shows

  async studio(projectId: string): Promise<MotionStudioDto> {
    const [pieces, motions, characters] = await Promise.all([
      Promise.all(this.repository.list(projectId).map((p) => this.pieceDto(p))),
      this.library.list(),
      this.characters.list(),
    ]);
    return {
      ...{ ready: this.ready(), pieces, motions: motions.map(savedDto) },
      characters: characters.map(characterDto),
    };
  }

  async pieceDto(piece: MotionPiece): Promise<MotionPieceDto> {
    const base = `/api/projects/${piece.projectId}/motion/${piece.id}`;
    const version = piece.videoKey?.replace(/\D/g, "").slice(-13) ?? "";
    const run = this.runs.get(piece.id);
    const drawings = piece.plan?.pictures.filter((p) => p.source === "drawing");
    const { plan } = piece;
    return {
      id: piece.id,
      createdAt: piece.createdAt,
      mode: piece.mode,
      person: personDto(piece),
      start: piece.start,
      from: piece.from,
      photoIds: piece.photoIds,
      line: piece.line,
      song: piece.song && {
        asked: piece.song.asked,
        title: piece.song.found?.title ?? null,
        artist: piece.song.found?.artist ?? null,
        bpm: piece.song.found?.bpm ?? null,
      },
      realPhotos: piece.settings.realPhotos,
      state: piece.state,
      failedAt: piece.failedAt,
      error: piece.error,
      model: piece.model,
      plan: plan && {
        title: plan.title,
        feeling: plan.feeling,
        style: plan.style,
        motion: plan.motion,
        sound: plan.sound,
        song: plan.song ?? null,
        drawings: await Promise.all(
          (drawings ?? []).map(async (p, i) => ({
            name: p.name,
            anchor: plan.scenes?.[i]?.anchor ?? null,
            variation: plan.scenes?.[i]?.variation ?? null,
            photoId: piece.photoIds[p.photo]!,
            prompt: p.prompt ?? "",
            imageUrl: piece.drawings[p.name]
              ? `/files/${piece.drawings[p.name]}`
              : null,
            existing:
              piece.state === "planned"
                ? (
                    await this.existingDrawings(
                      piece.projectId,
                      piece.photoIds[p.photo]!,
                      piece.mode === "person",
                    )
                  ).map(({ id, imageUrl }) => ({ id, imageUrl }))
                : [],
          })),
        ),
      },
      film: filmDto(piece),
      imagesMade: piece.imagesMade,
      remarks: piece.remarks,
      request: piece.request,
      videoUrl: piece.videoKey && `${base}/film?v=${version}`,
      posterUrl: piece.posterKey && `/files/${piece.posterKey}`,
      savedAs: piece.savedAs,
      canSave: piece.savedAs === null && (await this.isOwnMotion(piece)),
      progress: run ? run.progress : null,
      stopping: run?.abort.signal.aborted ?? false,
    };
  }

  /** A reused motion that was not changed is already in the library. */
  private async isOwnMotion(piece: MotionPiece): Promise<boolean> {
    if (piece.state !== "ready" || !piece.motion) return false;
    if (piece.start !== "reuse" || !piece.from) return true;
    const base = await this.library.get(piece.from).catch(() => null);
    return (
      !base ||
      JSON.stringify(motionCore(base.motion)) !==
        JSON.stringify(motionCore(piece.motion))
    );
  }

  /**
   * Pictures already made from this photo; using one costs no new image. An illustration of
   * another shape is left out where it has to become the photo, because it shows another crop.
   */
  private async existingDrawings(
    projectId: string,
    photoId: string,
    anyShape: boolean,
  ) {
    const found: { id: string; imageUrl: string; storageKey: string }[] = [];
    for (const piece of this.repository.list(projectId))
      for (const picture of piece.plan?.pictures ?? []) {
        const key = piece.drawings[picture.name];
        if (
          key?.startsWith(this.folder(piece)) &&
          piece.photoIds[picture.photo] === photoId
        )
          found.push({ id: key, imageUrl: `/files/${key}`, storageKey: key });
      }
    let upright: Uint8Array | null = null;
    if (!anyShape) {
      const photo = await this.deps.photoAssets.findById(photoId);
      const original =
        photo && (await this.deps.objectStorage.getObject(photo.storageKey));
      if (!photo || !original) return found;
      upright = await uprightJpeg(original, photo.mimeType);
    }
    for (const board of await this.deps.storyboards.findByProjectId(
      projectId,
    )) {
      const confirmed = new Set(
        (
          await this.deps.testGenerationBatches.listByStoryboardId(board.id)
        ).flatMap((b) =>
          b.confirmedGenerationRequestId
            ? [b.confirmedGenerationRequestId]
            : [],
        ),
      );
      for (const scene of await this.deps.scenes.findByStoryboardId(board.id)) {
        const primary = scene.photoAssets.find((p) => p.role === "primary");
        if (primary?.photoAssetId !== photoId) continue;
        const shown = new Set(
          (await this.deps.generationRequests.findBySceneId(scene.id))
            .filter((r) => isVisibleInSceneHistory(r, confirmed))
            .map((r) => r.id),
        );
        for (const image of await this.deps.generatedImages.findBySceneId(
          scene.id,
        ))
          if (shown.has(image.generationRequestId)) {
            const body =
              upright &&
              (await this.deps.objectStorage.getObject(image.storageKey));
            if (!upright || (body && (await sameShape(body, upright))))
              found.push({
                id: image.id,
                imageUrl: `/files/${image.storageKey}`,
                storageKey: image.storageKey,
              });
          }
      }
    }
    return found;
  }

  // ---- What the creator can do

  async create(
    projectId: string,
    input: {
      start: MotionStart;
      from: string | null;
      photoIds: string[];
      line: string;
      /** The name of a song the film goes with. */
      song?: string;
      realPhotos: MotionRealPhotos;
    },
  ): Promise<MotionPieceDto> {
    this.assertReady();
    const base = await this.base(input);
    if (input.start !== "new" && !base)
      throw new MotionRequestError("Choose a saved motion.");
    if (new Set(input.photoIds).size !== input.photoIds.length)
      throw new MotionRequestError("Choose each photo once.");
    if (
      input.start === "reuse" &&
      !isRepeatable(base!.motion) &&
      photosNeeded(base!.motion) !== input.photoIds.length
    )
      throw new MotionRequestError(
        `This motion needs ${photosNeeded(base!.motion)} photo(s).`,
      );
    await this.photos({ projectId, photoIds: input.photoIds });
    return this.begin({
      ...newPiece(projectId, input),
      start: input.start,
      from: input.start === "new" ? null : input.from,
      song: input.song ? { asked: input.song, found: null } : null,
      settings: { strength: 1, length: 1, realPhotos: input.realPhotos },
    });
  }

  /** A film with an invented person. It begins with the story, in words. */
  async createWithPerson(
    projectId: string,
    input: {
      photoIds: string[];
      line: string;
      expression: FaceChoice;
      character: string | null;
    },
  ): Promise<MotionPieceDto> {
    this.assertReady();
    const { photoIds, character } = input;
    if (new Set(photoIds).size !== photoIds.length)
      throw new MotionRequestError("Choose each photo once.");
    if (photoIds.length > PERSON_FILM_LIMITS.photos)
      throw new MotionRequestError(
        `A film with a person takes up to ${PERSON_FILM_LIMITS.photos} photos.`,
      );
    await this.photos({ projectId, photoIds });
    if (character && !(await this.characters.get(character).catch(() => null)))
      throw new MotionRequestError("The saved person is no longer available.");
    return this.begin({
      ...newPiece(projectId, input),
      mode: "person",
      person: newPersonFilm(input.expression, character),
    });
  }

  /** `existing` names an earlier illustration to use in place of a new drawing. */
  async approve(
    projectId: string,
    id: string,
    existing: Record<string, string>,
  ): Promise<MotionPieceDto> {
    this.assertReady();
    const piece = this.idle(projectId, id);
    if (piece.person && piece.state !== "planned") return this.goOn(piece);
    if (piece.state !== "planned" || !piece.plan)
      throw new MotionRequestError("There is no plan waiting for approval.");
    const drawings: Record<string, string> = {};
    for (const [name, imageId] of Object.entries(existing)) {
      const picture = piece.plan.pictures.find(
        (p) => p.name === name && p.source === "drawing",
      );
      const image =
        picture &&
        (
          await this.existingDrawings(
            projectId,
            piece.photoIds[picture.photo]!,
            piece.mode === "person",
          )
        ).find((i) => i.id === imageId);
      if (!image)
        throw new MotionRequestError("The chosen illustration is unavailable.");
      drawings[name] = image.storageKey;
    }
    return piece.person
      ? this.goOn({ ...piece, drawings })
      : this.begin({ ...piece, drawings, state: "drawing" });
  }

  /**
   * The creator agrees to the story, to the person, or to a change that needs new images. Each
   * time the number of images that may be made is what the button said.
   */
  private goOn(piece: MotionPiece): Promise<MotionPieceDto> {
    const { pending } = piece.person!;
    const changes =
      (piece.state === "ready" || piece.state === "cast") && pending !== null;
    if (piece.state !== "planned" && piece.state !== "cast" && !changes)
      throw new MotionRequestError("There is nothing waiting for approval.");
    const { cast, film } = missingImages(workOf(piece), piece.photoIds.length);
    // A person is always shown before the first film is drawn with them.
    const casting = cast.needed > 0 || (piece.state === "cast" && changes);
    const both = piece.state === "ready";
    return this.beginPerson(
      { ...piece, request: pending?.request ?? null, error: null },
      casting ? "casting" : "drawing",
      (casting ? cast.max : 0) + (casting && !both ? 0 : film.max),
    );
  }
  private beginPerson(
    piece: MotionPiece,
    state: MotionPiece["state"],
    imagesAllowed: number,
  ) {
    return this.begin({
      ...{ ...piece, state },
      person: { ...piece.person!, imagesAllowed },
    });
  }

  /** The prepared change is dropped; the film or the person stays as it is. */
  async decline(projectId: string, id: string): Promise<void> {
    const piece = this.idle(projectId, id);
    if (!piece.person?.pending)
      throw new MotionRequestError("There is no change waiting.");
    this.repository.save({
      ...{ ...piece, error: null },
      person: { ...piece.person, pending: null },
    });
    await this.sweep(piece);
  }

  async retry(projectId: string, id: string): Promise<MotionPieceDto> {
    this.assertReady();
    const piece = this.idle(projectId, id);
    if (piece.state !== "failed" || !piece.failedAt)
      throw new MotionRequestError("Only a stopped film can be continued.");
    if (piece.person) {
      const { cast, film } = imagesNext(piece);
      return this.beginPerson(
        { ...piece, failedAt: null, error: null },
        piece.failedAt,
        cast.max + film.max,
      );
    }
    return this.begin({
      ...piece,
      state: piece.failedAt,
      failedAt: null,
      error: null,
    });
  }

  async revise(
    projectId: string,
    id: string,
    request: string,
  ): Promise<MotionPieceDto> {
    this.assertReady();
    const piece = this.idle(projectId, id);
    if (piece.person) {
      const asked = { ...piece, request: request.trim(), error: null };
      if (piece.state === "cast")
        return this.beginPerson(asked, "casting", REDRAWN_PERSON.max);
      if (piece.state !== "planned" && piece.state !== "ready")
        throw new MotionRequestError("This film cannot be changed now.");
      return this.beginPerson(asked, "planning", 0);
    }
    if (piece.state !== "ready" || !piece.motion)
      throw new MotionRequestError("Only a finished film can be changed.");
    return this.begin({
      ...piece,
      request: request.trim(),
      state: "composing",
      error: null,
    });
  }

  /** The creator's own small changes. Nothing is asked of the AI; only the film is rendered. */
  async adjust(
    projectId: string,
    id: string,
    input: { settings: MotionFilmSettings; scenes: MotionAdjust[] },
  ): Promise<MotionPieceDto> {
    const piece = this.idle(projectId, id);
    const { motion, scenes } = piece;
    if (piece.state !== "ready" || !motion || !scenes)
      throw new MotionRequestError("This film cannot be adjusted.");
    const { width, height } = motionSize(motion.format);
    const parts = new Set(motion.params.flatMap((p) => (p.part ? p.name : [])));
    const within = ({ strength, length }: MotionSettings) =>
      strength >= MOTION_ADJUST_RANGE.strength[0] &&
      strength <= MOTION_ADJUST_RANGE.strength[1] &&
      length >= MOTION_ADJUST_RANGE.length[0] &&
      length <= MOTION_ADJUST_RANGE.length[1];
    const fits = ({ focus, off, ...rest }: MotionAdjust) =>
      within(rest) &&
      off.every((name) => parts.has(name)) &&
      (!focus ||
        (focus[0] >= 0 &&
          focus[0] <= width &&
          focus[1] >= 0 &&
          focus[1] <= height));
    if (
      input.scenes.length !== scenes.length ||
      !within(input.settings) ||
      !input.scenes.every(fits)
    )
      throw new MotionRequestError("An adjustment is out of range.");
    return this.begin(
      { ...piece, state: "rendering", error: null },
      {
        motion,
        settings: input.settings,
        scenes: scenes.map((s, i) => ({ ...s, adjust: input.scenes[i]! })),
        remarks: piece.remarks,
      },
    );
  }

  cancel(projectId: string, id: string): void {
    if (this.find(projectId, id)) this.runs.get(id)?.abort.abort();
  }

  async saveMotion(projectId: string, id: string): Promise<SavedMotionDto> {
    const piece = this.idle(projectId, id);
    if (piece.savedAs || !piece.motion || !(await this.isOwnMotion(piece)))
      throw new MotionRequestError("This motion is already in the library.");
    const read = async (key: string | null | undefined) =>
      (key && (await this.deps.objectStorage.getObject(key))) || undefined;
    const slug = await this.library.save(
      piece.plan?.slug ?? "motion",
      piece.motion,
      { parent: piece.from, savedAt: new Date().toISOString() },
      {
        video: await read(piece.videoKey),
        poster: await read(piece.posterKey),
        style: await read(Object.values(piece.drawings)[0]),
      },
    );
    this.repository.save({ ...piece, savedAs: slug });
    return savedDto((await this.library.get(slug))!);
  }

  async remove(projectId: string, id: string): Promise<void> {
    const piece = this.idle(projectId, id);
    this.repository.remove(id);
    await this.sweep(piece);
  }

  /** Deletes files of a film that neither it nor another film of the project uses any more. */
  private async sweep(earlier: MotionPiece, fresh: Iterable<string> = []) {
    const used = JSON.stringify(this.repository.list(earlier.projectId));
    const own = JSON.stringify(earlier)
      .split('"')
      .filter((text) => text.startsWith(this.folder(earlier)));
    for (const key of new Set([...own, ...fresh]))
      if (!used.includes(key)) await this.deps.objectStorage.deleteObject(key);
  }

  find(projectId: string, id: string): MotionPiece {
    const piece = this.repository.find(projectId, id);
    if (!piece) throw new MotionRequestError("This film does not exist.");
    return piece;
  }

  // ---- Pipeline

  private idle(projectId: string, id: string): MotionPiece {
    const piece = this.find(projectId, id);
    if (this.runs.has(id) || isMotionPieceBusy(piece.state))
      throw new MotionRequestError("This film is being made.");
    return piece;
  }
  private assertReady() {
    if (!this.ready())
      throw new MotionRequestError(
        "Motion needs the Claude or Codex runtime. Change the AI runtime in Settings.",
      );
  }
  private folder(piece: Pick<MotionPiece, "id" | "projectId">) {
    return `${MOTION_FILES}${piece.projectId}/${piece.id}/`;
  }
  private async base(
    piece: Pick<MotionPiece, "from">,
  ): Promise<SavedMotion | null> {
    return piece.from
      ? this.library.get(piece.from).catch(() => null)
      : Promise.resolve(null);
  }

  /** Registers the run before anything asynchronous, so a double click cannot start two. */
  private begin(piece: MotionPiece, take?: Take): Promise<MotionPieceDto> {
    if ([...this.runs.values()].some((r) => r.projectId === piece.projectId))
      throw new MotionRequestError(
        "Another film of this project is being made.",
      );
    const run: Run = {
      projectId: piece.projectId,
      abort: new AbortController(),
      progress: { step: "read", done: null },
    };
    this.runs.set(piece.id, run);
    this.repository.save(piece);
    const dto = this.pieceDto(piece);
    void this.work(piece, run, take).finally(() => this.runs.delete(piece.id));
    return dto;
  }

  private async work(
    start: MotionPiece,
    run: Run,
    given?: Take,
  ): Promise<void> {
    let piece = start;
    const { signal } = run.abort;
    const save = (change: Partial<MotionPiece>) => {
      piece = { ...piece, ...change };
      this.repository.save(piece);
      return piece;
    };
    /** Files of this run that no finished film uses yet. */
    const fresh = new Set<string>();
    const put = async (name: string, body: Uint8Array, contentType: string) => {
      const key = `${this.folder(piece)}${name}`;
      await this.deps.objectStorage.putObject({ key, body, contentType });
      fresh.add(key);
      return key;
    };
    try {
      if (piece.person) {
        await makePersonFilm(
          new PersonRun(this.personTools(), piece, {
            ...{ signal, save, put },
            progress: (step, done = null) => (run.progress = { step, done }),
          }),
        );
        return;
      }
      if (piece.state === "planning") {
        const { song } = piece;
        if (song && !song.found) {
          run.progress = { step: "song", done: null };
          // A song that an earlier film of the project went with is known already.
          const known = this.repository
            .list(piece.projectId)
            .find((p) => p.song?.found && p.song.asked === song.asked);
          save({
            song:
              known?.song ?? (await lookUpSong(this.agent, song.asked, signal)),
          });
          run.progress = { step: "read", done: null };
        }
        const { plan, model } = await this.plan(piece, signal);
        save({ plan, model, state: "planned" });
        return;
      }
      if (piece.state === "drawing") {
        await this.drawAll(piece, run, save);
        signal.throwIfAborted();
        save({ state: "composing" });
      }
      const sheets = await this.sheets(
        piece,
        (given ?? piece).settings.realPhotos,
      );
      let take: Take;
      if (piece.state === "composing") {
        const { model, ...made } = await this.compose(piece, sheets, run);
        take = made;
        // A change to a finished film replaces it only after the new film is rendered.
        save({ state: "rendering", model, ...(piece.videoKey ? {} : made) });
      } else
        take = given ?? {
          motion: piece.motion!,
          scenes: piece.scenes,
          settings: piece.settings,
          remarks: piece.remarks,
        };
      run.progress = { step: "render", done: null };
      const stamp = Date.now();
      const shots = shotsOf(take, sheets);
      const hashes = shots.map(shotHash);
      const keep = (i: number) => {
        const clip = take.scenes?.[i]?.clip;
        return clip?.hash === hashes[i] ? clip : null;
      };
      const waiting = shots.filter((_, i) => !keep(i)).length;
      let rendered = 0;
      const clips: NonNullable<MotionScene["clip"]>[] = [];
      for (const [i, shot] of shots.entries()) {
        const same = keep(i);
        if (same) {
          clips.push(same);
          continue;
        }
        const clip = await this.alone(() =>
          this.renderer.clip(shot, {
            signal,
            onProgress: (done) =>
              (run.progress = {
                step: "render",
                done: (rendered + done) / waiting,
              }),
          }),
        );
        rendered++;
        clips.push({
          hash: hashes[i]!,
          videoKey: await put(
            `clip-${stamp}-${i}.mp4`,
            clip.video,
            "video/mp4",
          ),
          posterKey: await put(
            `clip-${stamp}-${i}.jpg`,
            clip.poster,
            "image/jpeg",
          ),
        });
      }
      const read = async (key: string) => {
        const body = await this.deps.objectStorage.getObject(key);
        if (!body) throw new Error("A rendered scene is missing.");
        return body;
      };
      const video = await this.renderer.join(
        await Promise.all(clips.map((c) => read(c.videoKey))),
        shots,
      );
      const poster = await read(clips.at(-1)!.posterKey);
      const videoKey = await put(`film-${stamp}.mp4`, video, "video/mp4");
      const posterKey = await put(`poster-${stamp}.jpg`, poster, "image/jpeg");
      signal.throwIfAborted();
      const old = [piece.videoKey, piece.posterKey, ...clipKeys(piece.scenes)];
      save({
        ...take,
        scenes: take.scenes?.map((s, i) => ({ ...s, clip: clips[i]! })) ?? null,
        state: "ready",
        request: null,
        videoKey,
        posterKey,
        // A saved motion keeps its earlier version; one the AI changed can be saved too.
        savedAs: piece.request ? null : piece.savedAs,
      });
      const used = new Set([videoKey, posterKey, ...clipKeys(piece.scenes)]);
      for (const key of [...old, ...fresh])
        if (key && !used.has(key))
          await this.deps.objectStorage.deleteObject(key);
    } catch (error) {
      const text = signal.aborted
        ? "Stopped."
        : error instanceof Error
          ? error.message
          : String(error);
      if (!signal.aborted) console.warn(`[motion] ${piece.id}: ${text}`);
      // Rendering a faulty motion again cannot help; it has to be written again.
      if (error instanceof MotionRenderError)
        piece = { ...piece, state: "composing" };
      if (piece.state !== "ready") {
        this.repository.save(stopped(piece, text.slice(0, 2000)));
        if (!piece.person)
          for (const key of fresh)
            await this.deps.objectStorage.deleteObject(key).catch(() => {});
      }
    } finally {
      // Its pictures are saved one by one, so what is still used is read from the film itself.
      if (piece.person) await this.sweep(start, fresh).catch(() => {});
    }
  }

  private personTools() {
    const { agent, draw, characters } = this;
    return {
      ...{ agent, draw, characters },
      renderer: { ...this.renderer.person, join: this.renderer.join },
      photos: (piece: MotionPiece) => this.photos(piece),
      alone: <T>(work: () => Promise<T>) => this.alone(work),
      read: async (key: string) => {
        const body = await this.deps.objectStorage.getObject(key);
        if (!body) throw new Error("A picture of this film is missing.");
        return Buffer.from(body);
      },
    };
  }

  private alone<T>(work: () => Promise<T>): Promise<T> {
    const next = this.rendering.then(work, work);
    this.rendering = next.catch(() => {});
    return next;
  }

  private async photos(piece: Pick<MotionPiece, "projectId" | "photoIds">) {
    return Promise.all(
      piece.photoIds.map(async (id) => {
        const photo = await this.deps.photoAssets.findById(id);
        const body =
          photo?.projectId === piece.projectId && photo.deletedAt === null
            ? await this.deps.objectStorage.getObject(photo.storageKey)
            : null;
        if (!photo || !body)
          throw new MotionRequestError("A chosen photo is unavailable.");
        return uprightJpeg(body, photo.mimeType);
      }),
    );
  }
  private async format(
    piece: MotionPiece,
    photos: Buffer[],
  ): Promise<Motion["format"]> {
    const base = piece.start === "reuse" ? await this.base(piece) : null;
    return base && !isRepeatable(base.motion)
      ? base.motion.format
      : motionFormat(photos.at(-1)!);
  }

  private async plan(piece: MotionPiece, signal: AbortSignal) {
    const photos = await this.photos(piece);
    const base = await this.base(piece);
    if (piece.from && !base)
      throw new Error("The saved motion is no longer available.");
    const format = await this.format(piece, photos);
    const once =
      piece.start === "reuse" && !isRepeatable(base!.motion) ? base! : null;
    const prompt = once
      ? planPrompt(piece, once, format)
      : filmPlanPrompt(piece, base, await this.library.list(), format);
    const images = await Promise.all(
      photos.map(async (p) => filmSized(await photoSheet(p, format), format)),
    );
    const schema = piece.song
      ? once
        ? SONG_PLAN_SCHEMA
        : SONG_FILM_PLAN_SCHEMA
      : once
        ? PLAN_SCHEMA
        : FILM_PLAN_SCHEMA;
    let problems: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const answer = await this.agent.ask({
        task: "plan",
        schema,
        images,
        signal,
        prompt: problems.length
          ? `${prompt}\n\nYour last plan had these problems. Correct them:\n${problems.join("\n")}`
          : prompt,
      });
      let plan: MotionPlan;
      if (once) {
        plan = { ...(answer.value as MotionPlan), scenes: null };
        problems = planProblems(
          plan,
          photos.length,
          once.motion,
          piece.settings.realPhotos,
        );
      } else {
        const film = answer.value as FilmPlanAnswer;
        plan = filmPlan(film);
        problems = filmPlanProblems(film, photos.length);
      }
      if (!problems.length) return { plan, model: answer.model };
    }
    throw new Error(`The plan could not be used: ${problems.join(" ")}`);
  }

  private async drawAll(
    piece: MotionPiece,
    run: Run,
    save: (change: Partial<MotionPiece>) => MotionPiece,
  ) {
    const photos = await this.photos(piece);
    const format = await this.format(piece, photos);
    const wanted = piece.plan!.pictures.filter((p) => p.source === "drawing");
    const drawings = { ...piece.drawings };
    let made = piece.imagesMade;
    const saved =
      piece.start === "reuse" && piece.from
        ? await this.library.file(piece.from, "style.jpg")
        : null;
    let style: Uint8Array | null = saved ? await readFile(saved) : null;
    for (const [i, picture] of wanted.entries()) {
      run.abort.signal.throwIfAborted();
      run.progress = { step: "draw", done: i / wanted.length };
      if (!drawings[picture.name]) {
        const photo = photos[picture.photo]!;
        const body = await this.draw(
          drawingPrompt(picture.prompt!, style !== null),
          [
            await filmSized(await photoSheet(photo, format), format),
            ...(style ? [style] : []),
          ],
          DRAWING_SIZE[format],
        );
        const key = `${this.folder(piece)}${picture.name}-${Date.now()}.jpg`;
        await this.deps.objectStorage.putObject({
          key,
          body: await drawingSheet(body, format, null),
          contentType: "image/jpeg",
        });
        drawings[picture.name] = key;
        made++;
        // Saved at once, also after a stop: an image that was paid for is never made twice.
        save({ drawings: { ...drawings }, imagesMade: made });
      }
      style ??= await this.deps.objectStorage.getObject(
        drawings[picture.name]!,
      );
    }
  }

  /** The pictures each turn of the film is made of; one turn when the motion is not repeated. */
  private async sheets(
    piece: MotionPiece,
    realPhotos: MotionRealPhotos,
  ): Promise<Sheets[]> {
    const photos = await this.photos(piece);
    const format = await this.format(piece, photos);
    const whole = await Promise.all(photos.map((p) => photoSheet(p, format)));
    const { pictures, scenes } = piece.plan!;
    const own: Sheets = {};
    for (const picture of pictures) {
      if (picture.source === "photo") {
        own[picture.name] = whole[picture.photo]!;
        continue;
      }
      const key = piece.drawings[picture.name];
      const body = key && (await this.deps.objectStorage.getObject(key));
      if (!body) throw new Error(`The drawing "${picture.name}" is missing.`);
      const forMotion = key.startsWith(MOTION_FILES);
      own[picture.name] = await drawingSheet(
        body,
        format,
        forMotion ? null : photos[picture.photo]!,
      );
    }
    // Without a real photo the motion runs unchanged and arrives at the drawing instead.
    if (!scenes) {
      if (!endsOnRealPhoto(realPhotos, 0, 1))
        for (const picture of pictures)
          if (picture.source === "photo")
            own[picture.name] = own[drawingOf(pictures, picture.photo)!.name]!;
      return [own];
    }
    const ends = pictures.map((picture, i) =>
      endsOnRealPhoto(realPhotos, i, pictures.length)
        ? whole[i]!
        : own[picture.name]!,
    );
    const paper = await paperSheet(format);
    return pictures.map((picture, i) => ({
      earlier: ends[i - 1] ?? paper,
      drawing: own[picture.name]!,
      photo: ends[i]!,
    }));
  }

  private async compose(
    piece: MotionPiece,
    sheets: Sheets[],
    run: Run,
  ): Promise<Made> {
    return piece.plan!.scenes
      ? this.composeFilm(piece, sheets, run)
      : this.composeOnce(piece, sheets[0]!, run);
  }

  /** One motion for the whole film; the AI then finds its place on every photo. */
  private async composeFilm(
    piece: MotionPiece,
    sheets: Sheets[],
    run: Run,
  ): Promise<Made> {
    const { signal } = run.abort;
    const plan = piece.plan!;
    const base = await this.base(piece);
    const { realPhotos } = piece.settings;
    const originals = await this.photos(piece);
    const format = await this.format(piece, originals);
    const photos = await Promise.all(
      originals.map((p) => photoSheet(p, format)),
    );
    // Written on a photo that follows another one, so the way from photo to photo is tried too.
    const lead = Math.min(1, sheets.length - 1);
    const { title, feeling, style, motion: moves, sound } = plan;
    const tempo = tempoOf(piece.song);
    /** With a song every photo takes whole bars; a change keeps the length the film has. */
    const lengthOf = ({ seconds }: Motion) =>
      tempo && !piece.request
        ? turnInBars(seconds, tempo).seconds / seconds
        : piece.settings.length;
    const complete = (value: Motion): Motion => {
      const own: Motion = {
        ...value,
        ...{ title, feeling, style, motion: moves, sound },
        version: 1,
        format,
        pictures: REPEATABLE_PICTURES.map((p) => ({
          ...p,
          photo: 0,
          prompt: p.source === "drawing" ? plan.pictures[lead]!.prompt : null,
        })),
      };
      return tempo ? withBeat(own, 60 / tempo.bpm / lengthOf(own)) : own;
    };
    const perScene = Math.max(3, Math.min(8, Math.round(24 / sheets.length)));
    const imagesFor = async (scene: number) => {
      const { earlier, drawing } = sheets[scene]!;
      return Promise.all([
        filmSized(drawing!, format),
        gridSheet(drawing!, format),
        filmSized(photos[scene]!, format),
        filmSized(earlier!, format),
      ]);
    };
    const names = [
      'drawing "drawing"',
      'drawing "drawing" with the coordinate grid',
      "the real photo",
      'picture "earlier", on the screen when this turn begins',
    ];
    const checkScene = (
      film: Motion,
      scene: MotionScene,
      i: number,
      photo?: Buffer,
    ) =>
      this.check(
        sceneMotion(film, scene, piece.settings).motion,
        sheets[i]!,
        signal,
        perScene,
        photo,
      );

    let { model } = piece;
    let film: Motion;
    let scenes: MotionScene[];
    let frames: Buffer[][];
    if (piece.request && piece.motion && piece.scenes) {
      ({ motion: film, scenes } = {
        motion: piece.motion,
        scenes: piece.scenes,
      });
      frames = [];
      for (const [i, scene] of scenes.entries()) {
        const checked = await checkScene(film, scene, i);
        if (!checked.frames) throw new Error(checked.problems.join(" "));
        frames.push(checked.frames);
      }
    } else {
      const made: { scene: MotionScene; frames: Buffer[] }[] = [];
      const add = (i: number, answer: SceneAnswer, shown: Buffer[]) =>
        (made[i] = {
          scene: {
            picture: plan.pictures[i]!.name,
            ...answer,
            strength: plan.scenes![i]!.strength,
            adjust: NO_ADJUST,
            clip: null,
          },
          frames: shown,
        });
      if (piece.start === "reuse") {
        if (!base) throw new Error("The saved motion is no longer available.");
        film = complete(base.motion);
      } else {
        const library = await this.library.list();
        const example =
          (base && isRepeatable(base.motion) ? base : null) ??
          library.find((m) => m.builtIn && isRepeatable(m.motion));
        if (!example) throw new Error("No example motion is installed.");
        const written = await this.untilValid({
          task: "compose",
          schema: COMPOSE_SCHEMA,
          prompt: filmComposePrompt({
            ...{ piece, plan, lead, format, example, base, realPhotos },
            images: names,
          }),
          images: await imagesFor(lead),
          sheets: sheets[lead]!,
          photo: photos[lead]!,
          run,
          frames: perScene,
          build: (value) => complete(value as Motion),
        });
        ({ motion: film, model } = written);
        add(
          lead,
          { ...plan.scenes![lead]!, params: placedParams(film) },
          written.frames,
        );
      }
      const waiting = sheets.map((_, i) => i).filter((i) => !made[i]);
      const count = waiting.length;
      const next = async (): Promise<void> => {
        const i = waiting.shift();
        if (i === undefined) return;
        let answer: SceneAnswer;
        const placed = await this.untilValid({
          task: "place",
          schema: SCENE_SCHEMA,
          prompt: scenePrompt({ film, plan, scene: i, images: names }),
          images: await imagesFor(i),
          sheets: sheets[i]!,
          run,
          frames: perScene,
          done: () => (count - waiting.length - 1) / count,
          build: (value) => {
            answer = value as SceneAnswer;
            const problems = scenePlacementProblems(film, answer.params);
            if (problems.length) throw new Error(problems.join("\n"));
            return sceneMotion(
              film,
              {
                ...{ params: answer.params, adjust: NO_ADJUST },
                strength: plan.scenes![i]!.strength,
              },
              piece.settings,
            ).motion;
          },
        });
        model = placed.model;
        add(i, answer!, placed.frames);
        await next();
      };
      const ends = await Promise.allSettled(
        Array.from({ length: SCENES_AT_ONCE }, () =>
          next().catch((error: unknown) => {
            // The film cannot be finished, so no further photo is sent to the AI.
            waiting.length = 0;
            throw error;
          }),
        ),
      );
      const failed = ends.find((e) => e.status === "rejected");
      if (failed) throw failed.reason;
      scenes = made.map((m) => m.scene);
      frames = made.map((m) => m.frames);
    }

    // The author looks at real frames of all photos side by side before the creator does.
    const placementOnly = piece.start === "reuse" && !piece.request;
    let remarks: string | null = null;
    for (let round = 0; round < MAX_REVIEWS; round++) {
      run.progress = { step: "check", done: null };
      const images = [await frameSheet(frames.flat(), perScene)];
      const shown = ["frames of the film"];
      for (const [i, scene] of scenes.entries()) {
        const { motion } = sceneMotion(film, scene, piece.settings);
        const sheet = await placementSheet(
          sheets[i]!.drawing!,
          motion,
          "drawing",
        );
        if (!sheet) continue;
        shown.push(`placement on scene ${i}`);
        images.push(sheet);
      }
      const request = round === 0 ? piece.request : null;
      const answer = await this.agent.ask({
        task: "review",
        prompt: filmReviewPrompt({
          ...{ film, scenes, placementOnly, request, realPhotos },
          ...{ song: piece.song, length: lengthOf(film) },
          images: shown,
          times: reviewTimes(film, perScene),
        }),
        schema: placementOnly ? REVIEW_SCENES_SCHEMA : REVIEW_FILM_SCHEMA,
        images,
        signal,
      });
      model = answer.model;
      const review = answer.value as FilmReview;
      remarks = review.remarks.trim() || null;
      const corrected = review.scenes.filter((s) => s.params.length);
      const changed = Boolean(review.motion) || corrected.length > 0;
      if (request && !changed)
        throw new Error("The AI made no change. Describe it another way.");
      if ((review.good && !request) || !changed) break;
      const nextFilm = review.motion ? complete(review.motion) : film;
      const nextScenes = correctScenes(nextFilm, scenes, corrected);
      const nextFrames: Buffer[][] = [];
      const problems: string[] = [];
      for (const [i, scene] of nextScenes.entries()) {
        if (!review.motion && scene === scenes[i]) {
          nextFrames.push(frames[i]!);
          continue;
        }
        const wrong = scenePlacementProblems(nextFilm, scene.params);
        const checked: Checked = wrong.length
          ? { frames: null, problems: wrong }
          : await checkScene(
              nextFilm,
              scene,
              i,
              review.motion ? photos[i] : undefined,
            );
        problems.push(...checked.problems);
        if (!checked.frames) break;
        nextFrames.push(checked.frames);
      }
      if (nextFrames.length < scenes.length) {
        // A failed correction must not lose a version that works.
        if (request) throw new Error(problems.join(" "));
        break;
      }
      [film, scenes, frames] = [nextFilm, nextScenes, nextFrames];
    }
    const settings = { ...piece.settings, length: lengthOf(film) };
    return { motion: film, scenes, settings, remarks, model };
  }

  /** A saved motion that uses its photos in one go, or a change to such a film. */
  private async composeOnce(
    piece: MotionPiece,
    sheets: Sheets,
    run: Run,
  ): Promise<Made> {
    const { signal } = run.abort;
    const plan = piece.plan!;
    const base = await this.base(piece);
    const format = await this.format(piece, await this.photos(piece));
    const isDrawing = (name: string) =>
      plan.pictures.some((p) => p.name === name && p.source === "drawing");
    let model = piece.model;
    const texts = {
      title: plan.title,
      feeling: plan.feeling,
      style: plan.style,
      motion: plan.motion,
      sound: plan.sound,
    };
    const complete = (value: unknown): Motion => ({
      ...(value as Motion),
      ...texts,
      version: 1,
      format,
      pictures: plan.pictures,
    });

    let motion: Motion;
    let frames: Buffer[];
    if (piece.request && piece.motion) {
      motion = piece.motion;
      const checked = await this.check(motion, sheets, signal);
      if (!checked.frames) throw new Error(checked.problems.join(" "));
      frames = checked.frames;
    } else {
      if (!base) throw new Error("The saved motion is no longer available.");
      const names: string[] = [];
      const images: Buffer[] = [];
      for (const [name, sheet] of Object.entries(sheets)) {
        names.push(isDrawing(name) ? `drawing "${name}"` : `photo "${name}"`);
        images.push(await filmSized(sheet, format));
        if (!isDrawing(name)) continue;
        names.push(`drawing "${name}" with the coordinate grid`);
        images.push(await gridSheet(sheet, format));
      }
      const placed = applyPlacement(
        { ...base.motion, ...texts },
        { params: [] },
        plan.pictures,
      );
      ({ motion, frames, model } = await this.untilValid({
        task: "place",
        schema: PLACE_SCHEMA,
        prompt: placePrompt({ piece, base, motion: placed, images: names }),
        images,
        sheets,
        run,
        build: (value) =>
          applyPlacement(placed, value as MotionPlacement, plan.pictures),
      }));
    }

    // The author looks at real frames before the creator does.
    const placementOnly = !piece.request;
    let remarks: string | null = null;
    for (let round = 0; round < MAX_REVIEWS; round++) {
      run.progress = { step: "check", done: null };
      const names = ["frames of the film"];
      const images = [await frameSheet(frames)];
      for (const [name, sheet] of Object.entries(sheets)) {
        const placement = await placementSheet(sheet, motion, name);
        if (!placement) continue;
        names.push(`placement on "${name}"`);
        images.push(placement);
      }
      const request = round === 0 ? piece.request : null;
      const answer = await this.agent.ask({
        task: "review",
        prompt: reviewPrompt({
          motion,
          images: names,
          times: reviewTimes(motion),
          placementOnly,
          request,
          realPhotos: piece.settings.realPhotos,
        }),
        schema: placementOnly ? REVIEW_PLACEMENT_SCHEMA : REVIEW_MOTION_SCHEMA,
        images,
        signal,
      });
      model = answer.model;
      const review = answer.value as {
        good: boolean;
        remarks: string;
        motion?: Motion | null;
        params?: MotionPlacement["params"];
      };
      remarks = review.remarks.trim() || null;
      const changed = placementOnly
        ? review.params?.length
          ? () =>
              applyPlacement(motion, { params: review.params! }, plan.pictures)
          : null
        : review.motion
          ? () => complete(review.motion)
          : null;
      if (request && !changed)
        throw new Error("The AI made no change. Describe it another way.");
      if ((review.good && !request) || !changed) break;
      const checked = await this.tryMotion(changed, sheets, signal);
      if (!checked.frames) {
        // A failed correction must not lose a version that works.
        if (request) throw new Error(checked.problems.join(" "));
        break;
      }
      ({ motion, frames } = {
        motion: checked.motion!,
        frames: checked.frames,
      });
    }
    return { motion, scenes: null, settings: piece.settings, remarks, model };
  }

  /** Asks, checks by really rendering, and sends concrete faults back to the author. */
  private async untilValid(input: {
    task: "compose" | "place";
    schema: Record<string, unknown>;
    prompt: string;
    images: Buffer[];
    sheets: Sheets;
    /** Given when shaders are written: they must also arrive at the real photo. */
    photo?: Buffer;
    run: Run;
    frames?: number;
    /** Share of the film that is already placed. */
    done?: () => number;
    build: (value: unknown) => Motion;
  }): Promise<{ motion: Motion; frames: Buffer[]; model: string }> {
    const { task, schema, prompt, images, sheets, run, build } = input;
    const { signal } = run.abort;
    let correction = "";
    let problems: string[] = [];
    for (let attempt = 0; attempt <= MAX_CORRECTIONS; attempt++) {
      signal.throwIfAborted();
      run.progress = { step: "write", done: input.done?.() ?? null };
      const answer = await this.agent.ask({
        task,
        schema,
        images,
        signal,
        prompt: prompt + correction,
      });
      if (!input.done) run.progress = { step: "check", done: null };
      const checked = await this.tryMotion(
        () => build(answer.value),
        sheets,
        signal,
        input.frames,
        input.photo,
      );
      if (checked.frames)
        return {
          motion: checked.motion!,
          frames: checked.frames,
          model: answer.model,
        };
      problems = checked.problems;
      correction = `\n\nYour last version:\n${JSON.stringify(answer.value)}\n\nIt was rejected. Correct exactly these problems and return the complete result again:\n${problems.join("\n")}`;
    }
    throw new Error(
      `The motion could not be completed: ${problems.join(" ").slice(0, 1200)}`,
    );
  }

  private async tryMotion(
    build: () => Motion,
    sheets: Sheets,
    signal: AbortSignal,
    frames?: number,
    photo?: Buffer,
  ): Promise<Checked & { motion?: Motion }> {
    let motion: Motion;
    try {
      motion = build();
    } catch (error) {
      return {
        frames: null,
        problems: [error instanceof Error ? error.message : String(error)],
      };
    }
    return {
      motion,
      ...(await this.check(motion, sheets, signal, frames, photo)),
    };
  }

  private async check(
    motion: Motion,
    sheets: Sheets,
    signal: AbortSignal,
    frames?: number,
    photo?: Buffer,
  ): Promise<Checked> {
    const problems = motionProblems(motion);
    if (problems.length) return { frames: null, problems };
    const repeated = isRepeatable(motion);
    const end = motion.seconds;
    const photos = motion.pictures
      .filter((p) => p.source === "photo")
      .map((p) => sheets[p.name]!);
    const hold = repeated ? HOLD.repeated : HOLD.once;
    const exact = [
      ...(repeated
        ? [{ at: 0, what: "pic_earlier", pictures: [sheets.earlier!] }]
        : []),
      ...[end - hold, end - 0.05].map((at) => ({
        at,
        what: "the photo",
        pictures: photos,
      })),
    ];
    try {
      const all = await this.alone(() =>
        this.renderer.stills(
          motion,
          sheets,
          [...reviewTimes(motion, frames), ...exact.map((e) => e.at)],
          signal,
        ),
      );
      const shown = all.slice(0, -exact.length);
      const seen = all.slice(-exact.length);
      // A film that stays drawn cannot show that the motion misses a real photo, and the
      // creator may ask for one later.
      if (photo && !sheets.photo!.equals(photo)) {
        const at = end - hold;
        const real = { ...sheets, photo };
        seen.push(
          ...(await this.alone(() =>
            this.renderer.stills(motion, real, [at], signal),
          )),
        );
        exact.push({ at, what: "pic_photo", pictures: [photo] });
      }
      for (const [i, { at, what, pictures }] of exact.entries()) {
        const apart = Math.min(
          ...(await Promise.all(pictures.map((p) => difference(seen[i]!, p)))),
        );
        if (apart > SAME_PICTURE)
          problems.push(
            `At ${at.toFixed(2)} s the screen must be exactly ${what}, whole (zoom 1, no tint, no grain), but it differs by ${apart.toFixed(1)} of 255 on average.`,
          );
      }
      return { frames: problems.length ? null : shown, problems };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof MotionRenderError)
        return { frames: null, problems: [error.message] };
      throw error;
    }
  }
}

/** Evenly spread moments, from just after the start to just before the end. */
export function reviewTimes(motion: Motion, count = REVIEW_FRAMES): number[] {
  return Array.from(
    { length: count },
    (_, i) => Math.round(((i + 0.5) / count) * motion.seconds * 100) / 100,
  );
}

type SceneAnswer = Pick<MotionScene, "anchor" | "variation" | "params">;
type FilmReview = {
  good: boolean;
  remarks: string;
  motion?: Motion | null;
  scenes: { scene: number; params: MotionPlacement["params"] }[];
};
const placedParams = (motion: Motion): MotionPlacement["params"] =>
  motion.params
    .filter((p) => p.picture !== null || p.kind === "track")
    .map(({ name, values }) => ({ name, values }));

/** New measurements for single photos. A scene nothing changes in is returned as it is. */
export function correctScenes(
  film: Motion,
  scenes: MotionScene[],
  corrections: FilmReview["scenes"],
): MotionScene[] {
  const names = placedParams(film);
  return scenes.map((scene, i) => {
    const news = corrections
      .filter((c) => c.scene === i)
      .flatMap((c) => c.params);
    const known = new Set(scene.params.map((p) => p.name));
    if (!news.length && names.every((p) => known.has(p.name))) return scene;
    const values = new Map(
      [...scene.params, ...news].map((p) => [p.name, p.values]),
    );
    const asked = new Set(news.map((p) => p.name));
    return {
      ...scene,
      params: [
        ...names.map((p) => ({
          name: p.name,
          values: values.get(p.name) ?? p.values,
        })),
        // Kept so that a name the film does not have is reported.
        ...news.filter((p) => !names.some((n) => n.name === p.name)),
      ],
      // A requested new place replaces the one set by hand.
      adjust: asked.has("focus")
        ? { ...scene.adjust, focus: null }
        : scene.adjust,
    };
  });
}

function shotsOf(take: Take, sheets: Sheets[]): MotionShot[] {
  return sheets.map((pictures, i) => {
    const scene = take.scenes?.[i];
    return scene
      ? { pictures, ...sceneMotion(take.motion, scene, take.settings) }
      : { pictures, motion: take.motion, seconds: take.motion.seconds };
  });
}
/** Equal for two shots that look the same; sound is laid over the joined film. */
function shotHash({ motion, pictures, seconds }: MotionShot): string {
  const { common, passes, maps, params, format } = motion;
  const hash = createHash("sha256").update(
    JSON.stringify([
      ...[common, passes, maps, format, seconds, motion.seconds],
      params.map((p) => [p.name, p.kind, p.values]),
    ]),
  );
  for (const name of Object.keys(pictures).sort()) hash.update(pictures[name]!);
  return hash.digest("hex");
}
const clipKeys = (scenes: MotionScene[] | null) =>
  (scenes ?? []).flatMap((s) =>
    s.clip ? [s.clip.videoKey, s.clip.posterKey] : [],
  );

function newPiece(
  projectId: string,
  input: { photoIds: string[]; line: string },
): MotionPiece {
  return {
    id: randomUUID(),
    projectId,
    createdAt: new Date().toISOString(),
    mode: "place",
    person: null,
    start: "new",
    from: null,
    photoIds: input.photoIds,
    line: input.line.trim(),
    song: null,
    state: "planning",
    failedAt: null,
    error: null,
    model: null,
    plan: null,
    drawings: {},
    imagesMade: 0,
    motion: null,
    scenes: null,
    settings: { strength: 1, length: 1, realPhotos: "none" },
    remarks: null,
    request: null,
    videoKey: null,
    posterKey: null,
    savedAs: null,
  };
}

const NO_IMAGES: ImageCount = { needed: 0, max: 0 };
/** Another person: the sheet and the poses. */
const REDRAWN_PERSON: ImageCount = { needed: 2, max: 3 };
/** What the next step of a film with a person will draw. */
function imagesNext(piece: MotionPiece) {
  const { story, pending } = piece.person!;
  const none = { cast: NO_IMAGES, film: NO_IMAGES };
  if (!story) return none;
  const missing = missingImages(workOf(piece), piece.photoIds.length);
  const at = piece.state === "failed" ? piece.failedAt : piece.state;
  if (at === "planned") return missing;
  if (at === "ready") return pending ? missing : none;
  if (at === "casting" || (at === "cast" && pending))
    return { ...none, cast: missing.cast };
  return at === "cast" || at === "drawing"
    ? { ...none, film: missing.film }
    : none;
}

function personDto(piece: MotionPiece): MotionPieceDto["person"] {
  const { person } = piece;
  if (!person) return null;
  const { expression, character, story, heardAs, seenAs, talk } = person;
  const { cast, pending } = person;
  return {
    ...{ expression, character, heardAs, seenAs, talk },
    pending: pending && { request: pending.request, reply: pending.reply },
    images: { ...imagesNext(piece), redraw: REDRAWN_PERSON },
    cast: cast && {
      sheetUrl: `/files/${cast.sheetKey}`,
      poses:
        cast.poses &&
        eachPose((name) => {
          const { key, ...shape } = cast.poses![name];
          return { ...shape, url: `/files/${key}` };
        }),
    },
    story: story && {
      message: story.message,
      change: story.change,
      look: story.look,
      who: story.who,
      pages: story.pages.map((p) => ({
        photoId: piece.photoIds[p.photo]!,
        action: p.action,
        words: p.words,
        says: p.closeUp?.says ?? null,
        adds: p.adds,
      })),
    },
  };
}

function filmDto(piece: MotionPiece): MotionPieceDto["film"] {
  const { motion, scenes, settings } = piece;
  if (piece.state !== "ready" || !motion || !scenes) return null;
  return {
    ...motionSize(motion.format),
    settings,
    scenes: scenes.map((scene, i) => {
      const values = new Map(scene.params.map((p) => [p.name, p.values]));
      const [x = 0, y = 0] = values.get("focus")?.[0] ?? [];
      return {
        photoId: piece.photoIds[i]!,
        anchor: scene.anchor,
        variation: scene.variation,
        seconds: motion.seconds,
        focus: [x, y],
        parts: motion.params.flatMap((p) =>
          p.part && values.get(p.name)?.length
            ? [{ name: p.name, label: p.part }]
            : [],
        ),
        adjust: scene.adjust,
        imageUrl: scene.clip && `/files/${scene.clip.posterKey}`,
      };
    }),
  };
}

const characterDto = (saved: SavedCharacter): SavedCharacterDto => ({
  slug: saved.slug,
  who: saved.who,
  looks: saved.styles.map((s) => s.look),
  sheetUrl: `/api/characters/${saved.slug}/sheet.png`,
});
function savedDto(saved: SavedMotion): SavedMotionDto {
  const { motion } = saved;
  const file = (name: string) =>
    `/api/motions/${saved.slug}/${name}?v=${saved.savedAt?.replace(/\D/g, "") ?? 0}`;
  return {
    slug: saved.slug,
    builtIn: saved.builtIn,
    parent: saved.parent,
    savedAt: saved.savedAt,
    title: motion.title,
    feeling: motion.feeling,
    style: motion.style,
    motion: motion.motion,
    sound: motion.sound,
    format: motion.format,
    seconds: motion.seconds,
    photosNeeded: isRepeatable(motion) ? null : photosNeeded(motion),
    previewUrl: saved.hasPreview ? file("preview.mp4") : null,
    posterUrl: saved.hasPreview ? file("preview.jpg") : null,
  };
}
