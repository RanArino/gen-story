import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { ApplicationDependencies } from "@gen-story/application";
import {
  applyPlacement,
  isMotionPieceBusy,
  isVisibleInSceneHistory,
  motionCore,
  motionProblems,
  type Motion,
  type MotionPicture,
  type MotionPiece,
  type MotionPlacement,
  type MotionPlan,
  type MotionStart,
} from "@gen-story/domain";
import {
  MotionRenderError,
  photosNeeded,
  renderMotionStills,
  renderMotionVideo,
  type MotionLibrary,
  type SavedMotion,
} from "@gen-story/infrastructure/motion";
import type {
  MotionPieceDto,
  MotionStudioDto,
  SavedMotionDto,
} from "@gen-story/shared";
import type { MotionAgent } from "./agent";
import {
  difference,
  drawingSheet,
  filmSized,
  frameSheet,
  gridSheet,
  motionFormat,
  photoSheet,
  placementSheet,
  sameShape,
  uprightJpeg,
} from "./pictures";
import {
  composePrompt,
  drawingPrompt,
  placePrompt,
  planPrompt,
  reviewPrompt,
} from "./prompts";
import { stopped, type SqliteMotionPieceRepository } from "./repository";
import {
  COMPOSE_SCHEMA,
  PLACE_SCHEMA,
  PLAN_SCHEMA,
  REVIEW_MOTION_SCHEMA,
  REVIEW_PLACEMENT_SCHEMA,
} from "./response-schemas";

export type DrawImage = (
  prompt: string,
  images: Uint8Array[],
  format: Motion["format"],
) => Promise<Uint8Array>;
export type MotionRenderer = {
  stills: typeof renderMotionStills;
  video: typeof renderMotionVideo;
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
type Progress = {
  step: "read" | "draw" | "write" | "check" | "render";
  done: number | null;
};
type Run = { projectId: string; abort: AbortController; progress: Progress };
type Sheets = Record<string, Buffer>;

const MOTION_FILES = "data/uploads/motions/";
const MAX_CORRECTIONS = 3;
const MAX_REVIEWS = 2;
const REVIEW_FRAMES = 16;
/** Mean difference per colour value that JPEG alone can cause. */
const SAME_PICTURE = 5;

/** A request the creator can correct. */
export class MotionRequestError extends Error {}

export function planProblems(
  plan: MotionPlan,
  photoCount: number,
  base: Motion | null,
): string[] {
  const out: string[] = [];
  const drawings = plan.pictures.filter((p) => p.source === "drawing");
  if (base) {
    const shape = (list: MotionPicture[]) =>
      list.map((p) => `${p.name}:${p.source}`).join(", ");
    if (shape(plan.pictures) !== shape(base.pictures))
      out.push(`pictures must be exactly ${shape(base.pictures)}.`);
  } else {
    if (drawings.length < 1 || drawings.length > photoCount)
      out.push(`Use 1 to ${photoCount} drawing(s).`);
    if (plan.pictures.length - drawings.length !== 1)
      out.push("Use exactly one picture with source photo.");
  }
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
    private readonly agent: MotionAgent,
    private readonly draw: DrawImage,
    /** False when the runtime chosen in Settings cannot make motion. */
    private readonly ready: () => boolean,
    private readonly renderer: MotionRenderer = {
      stills: renderMotionStills,
      video: renderMotionVideo,
    },
  ) {}

  // ---- What the screen shows

  async studio(projectId: string): Promise<MotionStudioDto> {
    const [pieces, motions] = await Promise.all([
      Promise.all(this.repository.list(projectId).map((p) => this.pieceDto(p))),
      this.library.list(),
    ]);
    return { ready: this.ready(), pieces, motions: motions.map(savedDto) };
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
      start: piece.start,
      from: piece.from,
      photoIds: piece.photoIds,
      line: piece.line,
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
        drawings: await Promise.all(
          (drawings ?? []).map(async (p) => ({
            name: p.name,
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
                    )
                  ).map(({ id, imageUrl }) => ({ id, imageUrl }))
                : [],
          })),
        ),
      },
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
   * another shape is left out: it shows another crop, so it could not become the photo.
   */
  private async existingDrawings(projectId: string, photoId: string) {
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
    const photo = await this.deps.photoAssets.findById(photoId);
    const original =
      photo && (await this.deps.objectStorage.getObject(photo.storageKey));
    if (!photo || !original) return found;
    const upright = await uprightJpeg(original, photo.mimeType);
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
            const body = await this.deps.objectStorage.getObject(
              image.storageKey,
            );
            if (body && (await sameShape(body, upright)))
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
      photosNeeded(base!.motion) !== input.photoIds.length
    )
      throw new MotionRequestError(
        `This motion needs ${photosNeeded(base!.motion)} photo(s).`,
      );
    await this.photos({ projectId, photoIds: input.photoIds });
    const piece: MotionPiece = {
      id: randomUUID(),
      projectId,
      createdAt: new Date().toISOString(),
      start: input.start,
      from: input.start === "new" ? null : input.from,
      photoIds: input.photoIds,
      line: input.line.trim(),
      state: "planning",
      failedAt: null,
      error: null,
      model: null,
      plan: null,
      drawings: {},
      imagesMade: 0,
      motion: null,
      remarks: null,
      request: null,
      videoKey: null,
      posterKey: null,
      savedAs: null,
    };
    return this.begin(piece);
  }

  /** `existing` names an earlier illustration to use in place of a new drawing. */
  async approve(
    projectId: string,
    id: string,
    existing: Record<string, string>,
  ): Promise<MotionPieceDto> {
    this.assertReady();
    const piece = this.idle(projectId, id);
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
          await this.existingDrawings(projectId, piece.photoIds[picture.photo]!)
        ).find((i) => i.id === imageId);
      if (!image)
        throw new MotionRequestError("The chosen illustration is unavailable.");
      drawings[name] = image.storageKey;
    }
    return this.begin({ ...piece, drawings, state: "drawing" });
  }

  async retry(projectId: string, id: string): Promise<MotionPieceDto> {
    this.assertReady();
    const piece = this.idle(projectId, id);
    if (piece.state !== "failed" || !piece.failedAt)
      throw new MotionRequestError("Only a stopped film can be continued.");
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
    if (piece.state !== "ready" || !piece.motion)
      throw new MotionRequestError("Only a finished film can be changed.");
    return this.begin({
      ...piece,
      request: request.trim(),
      state: "composing",
      error: null,
    });
  }

  cancel(projectId: string, id: string): void {
    if (this.find(projectId, id)) this.runs.get(id)?.abort.abort();
  }

  async saveMotion(projectId: string, id: string): Promise<SavedMotionDto> {
    const piece = this.idle(projectId, id);
    if (piece.savedAs || !piece.motion || !(await this.isOwnMotion(piece)))
      throw new MotionRequestError("This motion is already in the library.");
    const first = piece.motion.pictures.find((p) => p.source === "drawing");
    const read = async (key: string | null | undefined) =>
      (key && (await this.deps.objectStorage.getObject(key))) || undefined;
    const slug = await this.library.save(
      piece.plan?.slug ?? "motion",
      piece.motion,
      { parent: piece.from, savedAt: new Date().toISOString() },
      {
        video: await read(piece.videoKey),
        poster: await read(piece.posterKey),
        style: await read(first && piece.drawings[first.name]),
      },
    );
    this.repository.save({ ...piece, savedAs: slug });
    return savedDto((await this.library.get(slug))!);
  }

  async remove(projectId: string, id: string): Promise<void> {
    const piece = this.idle(projectId, id);
    this.repository.remove(id);
    // Illustrations of scenes and drawings another film uses stay.
    const shared = new Set(
      this.repository.list(projectId).flatMap((p) => Object.values(p.drawings)),
    );
    const own = [
      piece.videoKey,
      piece.posterKey,
      ...Object.values(piece.drawings),
    ];
    for (const key of own)
      if (key?.startsWith(this.folder(piece)) && !shared.has(key))
        await this.deps.objectStorage.deleteObject(key);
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
  private begin(piece: MotionPiece): Promise<MotionPieceDto> {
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
    void this.work(piece, run).finally(() => this.runs.delete(piece.id));
    return dto;
  }

  private async work(start: MotionPiece, run: Run): Promise<void> {
    let piece = start;
    const { signal } = run.abort;
    const save = (change: Partial<MotionPiece>) => {
      piece = { ...piece, ...change };
      this.repository.save(piece);
      return piece;
    };
    try {
      if (piece.state === "planning") {
        const { plan, model } = await this.plan(piece, signal);
        save({ plan, model, state: "planned" });
        return;
      }
      if (piece.state === "drawing") {
        await this.drawAll(piece, run, save);
        signal.throwIfAborted();
        save({ state: "composing" });
      }
      const sheets = await this.sheets(piece);
      let next = piece.motion;
      let { remarks } = piece;
      if (piece.state === "composing") {
        const made = await this.compose(piece, sheets, run);
        ({ motion: next, remarks } = made);
        // A change to a finished film replaces it only after the new film is rendered.
        save({
          state: "rendering",
          model: made.model,
          ...(piece.videoKey ? {} : { motion: next, remarks }),
        });
      }
      run.progress = { step: "render", done: null };
      const film = await this.alone(() =>
        this.renderer.video(next!, sheets, {
          signal,
          onProgress: (done) => (run.progress = { step: "render", done }),
        }),
      );
      const stamp = Date.now();
      const videoKey = `${this.folder(piece)}film-${stamp}.mp4`;
      const posterKey = `${this.folder(piece)}poster-${stamp}.jpg`;
      const put = (key: string, body: Uint8Array, contentType: string) =>
        this.deps.objectStorage.putObject({ key, body, contentType });
      await put(videoKey, film.video, "video/mp4");
      await put(posterKey, film.poster, "image/jpeg");
      const old = [piece.videoKey, piece.posterKey];
      save({
        state: "ready",
        motion: next,
        remarks,
        request: null,
        videoKey,
        posterKey,
        // The saved skill keeps the earlier version; the changed one can be saved too.
        savedAs: piece.videoKey ? null : piece.savedAs,
      });
      for (const key of old)
        if (key) await this.deps.objectStorage.deleteObject(key);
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
      this.repository.save(stopped(piece, text.slice(0, 2000)));
    }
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
    return base?.motion.format ?? motionFormat(photos.at(-1)!);
  }

  private async plan(piece: MotionPiece, signal: AbortSignal) {
    const photos = await this.photos(piece);
    const base = await this.base(piece);
    if (piece.from && !base)
      throw new Error("The saved motion is no longer available.");
    const format = await this.format(piece, photos);
    const prompt = planPrompt(piece, base, await this.library.list(), format);
    const images = await Promise.all(
      photos.map(async (p) => filmSized(await photoSheet(p, format), format)),
    );
    let problems: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const answer = await this.agent.ask({
        task: "plan",
        schema: PLAN_SCHEMA,
        images,
        signal,
        prompt: problems.length
          ? `${prompt}\n\nYour last plan had these problems. Correct them:\n${problems.join("\n")}`
          : prompt,
      });
      const plan = answer.value as MotionPlan;
      problems = planProblems(
        plan,
        photos.length,
        piece.start === "reuse" ? base!.motion : null,
      );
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
          format,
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

  private async sheets(piece: MotionPiece): Promise<Sheets> {
    const photos = await this.photos(piece);
    const format = await this.format(piece, photos);
    const out: Sheets = {};
    for (const picture of piece.plan!.pictures) {
      const photo = photos[picture.photo]!;
      if (picture.source === "photo") {
        out[picture.name] = await photoSheet(photo, format);
        continue;
      }
      const key = piece.drawings[picture.name];
      const body = key && (await this.deps.objectStorage.getObject(key));
      if (!body) throw new Error(`The drawing "${picture.name}" is missing.`);
      const forMotion = key.startsWith(MOTION_FILES);
      out[picture.name] = await drawingSheet(
        body,
        format,
        forMotion ? null : photo,
      );
    }
    return out;
  }

  private async compose(piece: MotionPiece, sheets: Sheets, run: Run) {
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
      const names: string[] = [];
      const images: Buffer[] = [];
      for (const [name, sheet] of Object.entries(sheets)) {
        names.push(isDrawing(name) ? `drawing "${name}"` : `photo "${name}"`);
        images.push(await filmSized(sheet, format));
        if (!isDrawing(name)) continue;
        names.push(`drawing "${name}" with the coordinate grid`);
        images.push(await gridSheet(sheet, format));
      }
      if (piece.start === "reuse") {
        if (!base) throw new Error("The saved motion is no longer available.");
        const placed = applyPlacement(
          { ...base.motion, ...texts },
          { params: [] },
          plan.pictures,
        );
        const prompt = placePrompt({
          piece,
          base,
          motion: placed,
          images: names,
        });
        ({ motion, frames, model } = await this.untilValid(
          "place",
          PLACE_SCHEMA,
          prompt,
          images,
          sheets,
          run,
          (value) =>
            applyPlacement(placed, value as MotionPlacement, plan.pictures),
        ));
      } else {
        const library = await this.library.list();
        const example = base ?? library.find((m) => m.builtIn) ?? library[0];
        if (!example) throw new Error("No example motion is installed.");
        const prompt = composePrompt({
          piece,
          plan,
          format,
          images: names,
          example,
          base,
        });
        ({ motion, frames, model } = await this.untilValid(
          "compose",
          COMPOSE_SCHEMA,
          prompt,
          images,
          sheets,
          run,
          complete,
        ));
      }
    }

    // The author looks at real frames before the creator does.
    const placementOnly = piece.start === "reuse" && !piece.request;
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
    return { motion, remarks, model };
  }

  /** Asks, checks by really rendering, and sends concrete faults back to the author. */
  private async untilValid(
    task: "compose" | "place",
    schema: Record<string, unknown>,
    prompt: string,
    images: Buffer[],
    sheets: Sheets,
    run: Run,
    build: (value: unknown) => Motion,
  ): Promise<{ motion: Motion; frames: Buffer[]; model: string }> {
    let correction = "";
    let problems: string[] = [];
    for (let attempt = 0; attempt <= MAX_CORRECTIONS; attempt++) {
      run.progress = { step: "write", done: null };
      const answer = await this.agent.ask({
        task,
        schema,
        images,
        signal: run.abort.signal,
        prompt: prompt + correction,
      });
      run.progress = { step: "check", done: null };
      const checked = await this.tryMotion(
        () => build(answer.value),
        sheets,
        run.abort.signal,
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
  ): Promise<{ motion?: Motion; frames: Buffer[] | null; problems: string[] }> {
    let motion: Motion;
    try {
      motion = build();
    } catch (error) {
      return {
        frames: null,
        problems: [error instanceof Error ? error.message : String(error)],
      };
    }
    return { motion, ...(await this.check(motion, sheets, signal)) };
  }

  private async check(
    motion: Motion,
    sheets: Sheets,
    signal: AbortSignal,
  ): Promise<{ frames: Buffer[] | null; problems: string[] }> {
    const problems = motionProblems(motion);
    if (problems.length) return { frames: null, problems };
    const holds = [motion.seconds - 1.4, motion.seconds - 0.05];
    try {
      const all = await this.alone(() =>
        this.renderer.stills(
          motion,
          sheets,
          [...reviewTimes(motion), ...holds],
          signal,
        ),
      );
      const photos = motion.pictures.filter((p) => p.source === "photo");
      for (const [i, frame] of all.slice(-holds.length).entries()) {
        const apart = Math.min(
          ...(await Promise.all(
            photos.map((p) => difference(frame, sheets[p.name]!)),
          )),
        );
        if (apart > SAME_PICTURE)
          problems.push(
            `At ${holds[i]!.toFixed(2)} s the screen must be exactly the whole photo (zoom 1, no tint, no grain), but it differs by ${apart.toFixed(1)} of 255 on average.`,
          );
      }
      return {
        frames: problems.length ? null : all.slice(0, -holds.length),
        problems,
      };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof MotionRenderError)
        return { frames: null, problems: [error.message] };
      throw error;
    }
  }
}

/** Evenly spread moments, from just after the start to just before the end. */
export function reviewTimes(motion: Motion): number[] {
  return Array.from(
    { length: REVIEW_FRAMES },
    (_, i) =>
      Math.round(((i + 0.5) / REVIEW_FRAMES) * motion.seconds * 100) / 100,
  );
}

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
    photosNeeded: photosNeeded(motion),
    previewUrl: saved.hasPreview ? file("preview.mp4") : null,
    posterUrl: saved.hasPreview ? file("preview.jpg") : null,
  };
}
