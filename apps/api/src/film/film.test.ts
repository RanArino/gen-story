import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createProject,
  createStoryboard,
  createScene,
  createPhotoAsset,
  createGeneratedImage,
  createGenerationRequest,
  createTestGenerationBatch,
  type FilmTreatment,
} from "@gen-story/domain";
import {
  upsertScenes,
  markOriginalImageAdopted,
  type FilmDirectionPlannerPort,
  type FilmDirectionPlanRequest,
} from "@gen-story/application";
import type { FilmDetailDto } from "@gen-story/shared";
import * as filmRuntime from "@gen-story/infrastructure/film";
import { digestBytes, digestOf } from "@gen-story/infrastructure/film";
import { createInMemoryApplicationDependencies } from "../test-support/in-memory-application";
import { seedLocalPrincipal } from "../auth/local-auth";
import { openDatabase, migrateDatabase, createSqliteRepositories } from "../db";
import { buildRouter } from "../http/routes";
import { SqliteFilmRepository } from "./repository";
import { SqliteFilmDirectionRepository } from "./direction-repository";
import { FilmService } from "./service";

/** A deterministic stand-in for the Agent: only these tests may use it; it is not integration. */
const stubContent = (
  chapter: FilmDirectionPlanRequest["chapters"][number],
) => ({
  chapterName: "AI chapter name",
  nameReason: "Stub",
  music: {
    mood: "calm",
    tempoBpm: 72,
    key: "D",
    mode: "minor",
    instruments: ["pad", "koto-pluck"],
    melody: "sparse",
    arc: "rise",
    fromPrevious: "continue",
  },
  scenes: chapter.scenes.map((scene) => ({
    sceneId: scene.sceneId,
    observation: "Stub observation",
    camera: {
      move: "climb",
      focus: { x: 0.5, y: 0.3 },
      speed: 0.6,
      reason: "Stub",
    },
    effects: { rays: 0.3, motes: 0.2, leaves: 0, warmth: 0.2 },
    footsteps: "stair",
    ambience: { wind: 0.3, stream: 0 },
    sounds: [{ sound: "bird-chirp", at: 0.5, gain: 0.5 }],
    captions: { ja: "AIの字幕", en: "AI caption" },
  })),
});
const stubPlanner = () => {
  const plan = vi.fn<FilmDirectionPlannerPort["plan"]>(async (request) => ({
    model: "stub",
    chapters: request.chapters.map((chapter) => ({
      chapterId: chapter.chapterId,
      content: stubContent(chapter),
    })),
  }));
  return { plan };
};
/** Requests whole-film direction, waits for it and approves every Chapter. */
async function approveAll(service: FilmService) {
  const requested = await service.requestDirection("project", {
    scope: "film",
    regenerate: false,
  });
  await vi.waitFor(async () => {
    const list = await service.direction.repository.list("project");
    for (const p of requested)
      expect(list.find((x) => x.id === p.id)?.status).not.toBe("generating");
  });
  for (const p of requested)
    await service.approveDirection(
      "project",
      p.id,
      (await service.get("project")).revision,
    );
  return service.get("project");
}

const now = "2026-10-31T00:00:00.000Z";
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
async function fixture() {
  const deps = createInMemoryApplicationDependencies();
  await seedLocalPrincipal(deps);
  const project = createProject({
    id: "project",
    name: "Film test",
    organizationId: "local-org-1",
    ownerUserId: "local-user-1",
    createdAt: now,
    updatedAt: now,
  });
  await deps.projects.save(project);
  const board = createStoryboard({
    id: "board",
    projectId: project.id,
    status: "ready",
    tone: "warm",
    stylePresetId: null,
    createdAt: now,
    updatedAt: now,
  });
  await deps.storyboards.save(board);
  const photo = createPhotoAsset({
    id: "photo",
    projectId: project.id,
    name: "Original",
    usage: "candidate",
    storageKey: "data/uploads/original.png",
    mimeType: "image/png",
    size: 1,
    width: 1,
    height: 1,
    checksum: "hash",
    sourceKind: "upload",
    createdAt: now,
    updatedAt: now,
  });
  await deps.photoAssets.save(photo);
  const scene = createScene({
    id: "scene",
    projectId: project.id,
    storyboardId: board.id,
    orderIndex: 0,
    status: "ready",
    title: "Opening",
    description: "",
    imagePrompt: "",
    emotion: "",
    cameraDirection: "",
    lightingDirection: "",
    notes: "",
    photoAssets: [{ photoAssetId: photo.id, role: "primary" }],
    adoptedGeneratedImageId: "image",
    createdAt: now,
    updatedAt: now,
  });
  await deps.scenes.save(scene);
  const image = createGeneratedImage({
    id: "image",
    projectId: project.id,
    storyboardId: board.id,
    sceneId: scene.id,
    generationRequestId: "request",
    storageKey: "data/uploads/generated.png",
    mimeType: "image/png",
    size: 1,
    width: 1,
    height: 1,
    checksum: "imagehash",
    adoptedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await deps.generatedImages.save(image);
  const db = openDatabase(":memory:");
  migrateDatabase(db.db);
  const repos = createSqliteRepositories(db.db);
  await seedLocalPrincipal(repos);
  await repos.projects.save(project);
  const repository = new SqliteFilmRepository(db.db);
  const directory = mkdtempSync(join(tmpdir(), "film-api-"));
  cleanups.push(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const planner = stubPlanner();
  const service = new FilmService(deps, repository, directory, {
    repository: new SqliteFilmDirectionRepository(db.db),
    planner,
  });
  return {
    deps,
    repository,
    service,
    db,
    project,
    scene,
    photo,
    directory,
    planner,
  };
}
const treatment = (): FilmTreatment => ({
  projectId: "project",
  revision: 0,
  title: "Film",
  recipe: "quiet-cinema",
  reducedMotion: false,
  chapters: [
    {
      id: "77777777-7777-4777-8777-777777777777",
      title: "Opening",
      limitMs: 60000,
      scenes: [{ sceneId: "scene" }],
    },
  ],
});

describe("Film persistence and image selection", () => {
  it("saves only the previewed candidate order and preserves an existing edit on retry", async () => {
    const { db, repository, photo, deps, scene } = await fixture();
    const repos = createSqliteRepositories(db.db);
    await repos.photoAssets.save(photo);
    const board = await deps.storyboards.findById(scene.storyboardId);
    await repos.storyboards.save(board!);
    await repos.scenes.save(scene);
    await repos.photoAssets.save({
      ...photo,
      id: "second",
      position: 1,
      checksum: "second",
    });
    await repos.photoAssets.save({
      ...photo,
      id: "ref",
      usage: "reference",
      checksum: "ref",
    });
    expect(() =>
      repository.createFirstCut("project", ["second", "photo"]),
    ).toThrow(/changed/);
    expect(await repository.get("project")).toBeNull();
    expect(repository.createFirstCut("project", ["photo", "second"])).toBe(
      "created",
    );
    const cut = (await repository.get("project"))!;
    expect(cut.originalPhotoCut).toBe(true);
    expect(cut.chapters[0]!.scenes.map((s) => s.sceneId)[0]).toBe(scene.id);
    expect(cut.chapters[0]!.durationMs).toBe(6000);
    const edited = { ...cut, title: "My edit", revision: 2 };
    expect(await repository.save(edited, 1)).toBe(true);
    expect(repository.createFirstCut("project", ["photo", "second"])).toBe(
      "existing",
    );
    expect(await repository.get("project")).toEqual(edited);
    expect(await repos.scenes.findByStoryboardId(board!.id)).toHaveLength(2);
  });

  it("renders the original locally while preserving the Storyboard adoption", async () => {
    const { service, deps, photo, scene, planner } = await fixture();
    const bytes = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#2871ac" },
    })
      .png()
      .toBuffer();
    await deps.objectStorage.putObject({
      key: photo.storageKey,
      body: bytes,
      contentType: "image/png",
    });
    const saved = await service.save(
      { ...treatment(), originalPhotoCut: true },
      0,
    );
    const prepared = await service.prepare(saved);
    expect(prepared.compiled[0]?.directionSource).toBe(
      "original-photo-template",
    );
    expect(prepared.timing[0]?.blocked).toBeNull();
    expect(
      (await deps.scenes.findById(scene.id))?.adoptedGeneratedImageId,
    ).toBe("image");
    await expect(
      service.requestDirection("project", { scope: "film", regenerate: false }),
    ).rejects.toThrow(/original-photo mode/);
    expect(planner.plan).not.toHaveBeenCalled();
  });

  it("drops caption overrides for deleted scenes from the editable treatment", async () => {
    const { service, deps } = await fixture();
    const draft = treatment();
    draft.sceneCaptions = { scene: { ja: "Saved words", en: "" } };
    await service.save(draft, 0);
    await deps.scenes.softDelete("scene", now);
    const loaded = await service.get("project");
    expect(loaded.sceneCaptions).toEqual({});
    loaded.chapters = [];
    await expect(service.save(loaded, loaded.revision)).resolves.toMatchObject({
      revision: 2,
    });
  });

  it("binds saved Film captions to render snapshots without editing Storyboard titles", async () => {
    const { service, deps } = await fixture();
    const bytes = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#adc5bb" },
    })
      .png()
      .toBuffer();
    await deps.objectStorage.putObject({
      key: "data/uploads/generated.png",
      body: bytes,
      contentType: "image/png",
    });
    const draft = treatment();
    draft.sceneCaptions = {
      scene: { ja: "Our departure", en: "A new day" },
    };
    await service.save(draft, 0);
    const saved = await approveAll(service);
    // The user's own words are locks: approval keeps them instead of the AI's captions.
    expect(saved.sceneCaptions?.scene).toEqual({
      ja: "Our departure",
      en: "A new day",
    });
    const original = await service.prepare({
      ...saved,
      sceneCaptions: { scene: { ja: "Other", en: "" } },
    });
    const prepared = await service.prepare(await service.get("project"));
    expect(prepared.compiled[0]).toHaveProperty(
      "direction.schema",
      "film.cinematic-direction@1",
    );
    expect(
      prepared.compiled[0]!.direction.captions.flatMap((t) => [t.text, t.sub]),
    ).toEqual(expect.arrayContaining(["Our departure", "A new day"]));
    expect(prepared.compiled[0]!.fingerprint).not.toBe(
      original.compiled[0]!.fingerprint,
    );
    expect((await deps.scenes.findById("scene"))!.title).toBe("Opening");
    await service.save(
      { ...saved, sceneCaptions: { scene: { ja: "", en: "" } } },
      saved.revision,
    );
    const hidden = await service.prepare(await service.get("project"));
    expect(hidden.compiled[0]!.direction.captions).toEqual([]);
  });
  it("keeps the original playable when the Film-local illustration file disappears", async () => {
    const { service, deps, photo } = await fixture();
    const bytes = await sharp({
      create: { width: 32, height: 32, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    await deps.objectStorage.putObject({
      key: photo.storageKey,
      body: bytes,
      contentType: "image/png",
    });
    const plan = {
      ...treatment(),
      revision: 1,
      originalPhotoCut: true,
      sceneReveals: { scene: { generatedImageId: "image" } },
    };
    const prepared = await service.prepare(plan);
    expect(prepared.skippedReveals).toEqual(["scene"]);
    expect(prepared.compiled[0]!.direction.scenes[0]?.reveal).toBeUndefined();
    expect((await deps.scenes.findById("scene"))?.adoptedGeneratedImageId).toBe(
      "image",
    );
  });

  it.each(["美咲と歩いた港", ""])(
    "preserves a creator caption through repeated AI revisions: %s",
    async (text) => {
      const { service, deps } = await fixture();
      const bytes = await sharp({
        create: { width: 32, height: 32, channels: 3, background: "white" },
      })
        .png()
        .toBuffer();
      await deps.objectStorage.putObject({
        key: "data/uploads/generated.png",
        body: bytes,
        contentType: "image/png",
      });
      await service.save(
        { ...treatment(), sceneCaptions: { scene: { ja: text, en: "" } } },
        0,
      );
      const first = await approveAll(service);
      const [proposal] = await service.requestDirection("project", {
        scope: "film",
        regenerate: true,
      });
      await vi.waitFor(async () =>
        expect(
          (await service.direction.repository.list("project")).find(
            (p) => p.id === proposal!.id,
          )?.status,
        ).toBe("proposed"),
      );
      await service.approveDirection("project", proposal!.id, first.revision);
      expect((await service.get("project")).sceneCaptions?.scene).toEqual({
        ja: text,
        en: "",
      });
    },
  );

  it("starts with unassigned photos instead of a catch-all Chapter", async () => {
    const { service } = await fixture();
    expect((await service.get("project")).chapters).toEqual([]);
    expect(await service.sceneDetails("project")).toHaveLength(1);
  });
  it("persists unfinished organization without enabling rendering", async () => {
    const { service } = await fixture();
    const draft = treatment();
    draft.chapters[0]!.scenes = [];
    const saved = await service.save(draft, 0);
    expect(saved.chapters[0]!.scenes).toEqual([]);
    expect((await service.get("project")).chapters[0]!.scenes).toEqual([]);
    await expect(service.prepare(saved)).rejects.toThrow("at least one scene");
    const cleared = await service.save({ ...saved, chapters: [] }, 1);
    expect((await service.get("project")).chapters).toEqual([]);
    await expect(service.prepare(cleared)).rejects.toThrow(
      "at least one Chapter",
    );
  });
  it("keeps original selection and clears generated adoption", async () => {
    const { deps } = await fixture();
    const result = await markOriginalImageAdopted(deps, { sceneId: "scene" });
    expect(result.ok).toBe(true);
    expect(
      (await deps.scenes.findById("scene"))?.adoptedGeneratedImageId,
    ).toBeNull();
    expect((await deps.scenes.findById("scene"))?.originalImageSelected).toBe(
      true,
    );
    expect(
      (await deps.generatedImages.findById("image"))?.adoptedAt,
    ).toBeNull();
  });
  it("preserves an explicit original choice when Storyboard fields are saved", async () => {
    const { deps } = await fixture();
    await markOriginalImageAdopted(deps, { sceneId: "scene" });
    const scene = (await deps.scenes.findById("scene"))!;
    const saved = await upsertScenes(deps, {
      projectId: "project",
      storyboardId: "board",
      scenes: [{ ...scene, sceneId: scene.id, title: "Edited title" }],
    });
    expect(saved.ok).toBe(true);
    expect((await deps.scenes.findById("scene"))?.originalImageSelected).toBe(
      true,
    );
  });
  it("exposes only confirmed samples in the Film image picker", async () => {
    const { deps, service } = await fixture();
    await deps.generationRequests.save(
      createGenerationRequest({
        id: "request",
        projectId: "project",
        storyboardId: "board",
        sceneId: "scene",
        status: "succeeded",
        inputJson: {},
        testGenerationBatchId: "batch",
        createdAt: now,
        updatedAt: now,
      }),
    );
    const batch = createTestGenerationBatch({
      id: "batch",
      storyboardId: "board",
      status: "completed",
      createdAt: now,
    });
    await deps.testGenerationBatches.save(batch);
    expect((await service.sceneDetails("project"))[0]?.images).toEqual([]);
    await deps.testGenerationBatches.save({
      ...batch,
      confirmedGenerationRequestId: "request",
    });
    expect(
      (await service.sceneDetails("project"))[0]?.images.map((i) => i.id),
    ).toEqual(["image"]);
  });
  it("retains legacy Motion bytes while persisting original selection and current scene fields", async () => {
    const { db, deps, scene, photo } = await fixture();
    const repos = createSqliteRepositories(db.db);
    await repos.storyboards.save((await deps.storyboards.findById("board"))!);
    await repos.photoAssets.save(photo);
    await repos.scenes.save({
      ...scene,
      originalImageSelected: true,
      adoptedGeneratedImageId: null,
    });
    db.sqlite
      .prepare("UPDATE scenes SET motion_direction = ? WHERE id = ?")
      .run("legacy pan", scene.id);
    const loaded = (await repos.scenes.findById(scene.id))!;
    expect(loaded.originalImageSelected).toBe(true);
    expect(loaded).not.toHaveProperty("motionDirection");
    await repos.scenes.save({ ...loaded, title: "Updated" });
    expect(
      db.sqlite
        .prepare("SELECT motion_direction FROM scenes WHERE id = ?")
        .get(scene.id),
    ).toEqual({ motion_direction: "legacy pan" });
    expect((await repos.scenes.findById(scene.id))?.photoAssets).toEqual(
      scene.photoAssets,
    );
  });
  it("uses revision checks and restores saved state through another repository instance", async () => {
    const { service, db } = await fixture();
    const saved = await service.save(treatment(), 0);
    expect(saved.revision).toBe(1);
    expect(await new SqliteFilmRepository(db.db).get("project")).toEqual(saved);
    await expect(service.save(treatment(), 0)).rejects.toThrow(
      "another editor",
    );
    await expect(
      service.save(
        {
          ...saved,
          chapters: [
            { ...saved.chapters[0]!, scenes: [{ sceneId: "foreign" }] },
          ],
        },
        1,
      ),
    ).rejects.toThrow("unavailable");
  });
  it("fails interrupted queued/running jobs while preserving terminal history", async () => {
    const { repository } = await fixture();
    const job = {
      id: "job",
      projectId: "project",
      revision: 1,
      chapterId: "chapter",
      fingerprint: "hash",
      status: "running" as const,
      error: null,
      artifactKey: null,
      artifactDigest: null,
      runtimeMs: null,
      createdAt: now,
    };
    await repository.saveJob(job, "snapshot");
    await repository.failInterrupted();
    expect((await repository.jobs("project"))[0]?.status).toBe("failed");
    expect(repository.snapshot("job")).toBe("snapshot");
  });
});

describe("Film artifact HTTP boundary", () => {
  async function serverFixture() {
    const f = await fixture();
    const router = buildRouter({ ...f.deps, film: f.service });
    const server: Server = createServer((req, res) => {
      void router.handle(req, res).then((handled) => {
        if (!handled) {
          res.writeHead(404);
          res.end();
        }
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    cleanups.push(
      () =>
        new Promise<void>((resolve, reject) =>
          server.close((e) => (e ? reject(e) : resolve())),
        ),
    );
    const address = server.address() as { port: number };
    return { ...f, base: `http://127.0.0.1:${address.port}` };
  }
  it("saves a 20-second Chapter and gives its ten photos two seconds each", async () => {
    const { base, service, scene, deps } = await serverFixture();
    const img = await sharp({
      create: { width: 64, height: 96, channels: 3, background: "#adc5bb" },
    })
      .png()
      .toBuffer();
    for (const key of ["generated", "original"])
      await deps.objectStorage.putObject({
        key: `data/uploads/${key}.png`,
        body: img,
        contentType: "image/png",
      });
    const additionalScenes = Array.from({ length: 9 }, (_, i) => ({
      ...scene,
      id: `scene-${i + 1}`,
      orderIndex: i + 1,
      adoptedGeneratedImageId: null,
    }));
    for (const extra of additionalScenes) await deps.scenes.save(extra);
    const draft = treatment();
    const chapter = draft.chapters[0]!;
    chapter.scenes = [scene, ...additionalScenes].map(({ id }) => ({
      sceneId: id,
    }));
    chapter.scenes[0]!.durationMs = 7000;
    const url = `${base}/api/projects/project/film`;
    const put = (durationMs: number | undefined, expectedRevision: number) =>
      fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...draft,
          chapters: [{ ...chapter, durationMs }],
          expectedRevision,
        }),
      });
    expect((await put(9999, 0)).status).toBe(422);
    expect((await put(20000, 0)).status).toBe(200);
    const { treatment: saved, preflight } = (await (
      await fetch(url)
    ).json()) as FilmDetailDto;
    expect(saved.chapters[0]!.durationMs).toBe(20000);
    expect(preflight[0]!.runtimeMs).toBe(20000);
    expect(preflight[0]!.durations.map((s) => s.durationMs)).toEqual(
      Array(10).fill(2000),
    );
    const approved = await approveAll(service);
    const prepared = await service.prepare(approved);
    expect(
      prepared.compiled[0]!.direction.scenes.map(({ t0, t1 }) => [t0, t1]),
    ).toEqual(Array.from({ length: 10 }, (_, i) => [i * 2, i * 2 + 2]));
    expect(prepared.compiled[0]!.direction.titleCard).toMatchObject({
      display: approved.chapters[0]!.title,
      show: { in: 0, fadeIn: 0.35, out: 1.65, fadeOut: 0.35 },
    });
    const changed = await put(20001, approved.revision);
    expect(changed.status).toBe(200);
    const uneven = (await changed.json()) as FilmDetailDto;
    expect(uneven.preflight[0]!.runtimeMs).toBe(20001);
    expect(
      uneven.preflight[0]!.durations.map((s) => s.durationMs).sort(
        (a, b) => a - b,
      ),
    ).toEqual([...Array(9).fill(2000), 2001]);
    const cleared = await put(undefined, uneven.treatment.revision);
    expect(cleared.status).toBe(200);
    const automatic = (await cleared.json()) as FilmDetailDto;
    expect(automatic.preflight[0]!.durations[0]!.durationMs).toBe(7000);
  });

  it("hides Pulse Cut from offered choices and preserves saved Pulse Cut exports", async () => {
    const { base, repository, service, deps } = await serverFixture();
    const url = `${base}/api/projects/project/film`;
    const catalog = (await (await fetch(`${url}/recipes`)).json()) as {
      id: string;
      offered: boolean;
    }[];
    expect(
      catalog
        .filter(({ offered }) => offered)
        .map(({ id }) => id)
        .sort(),
    ).toEqual(["memory-board", "quiet-cinema"]);
    const draft = { ...treatment(), recipe: "pulse-cut" };
    const put = (expectedRevision: number) =>
      fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, expectedRevision }),
      });
    expect((await put(0)).status).toBe(400);
    await repository.save({ ...draft, revision: 1 }, 0);
    expect((await put(1)).status).toBe(200);
    const bytes = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#adc5bb" },
    })
      .png()
      .toBuffer();
    await deps.objectStorage.putObject({
      key: "data/uploads/generated.png",
      body: bytes,
      contentType: "image/png",
    });
    const saved = await approveAll(service);
    expect(saved.recipe).toBe("pulse-cut");
    const prepared = await service.prepare(saved);
    expect(prepared.compiled[0]!.direction.scenes[0]!.bob).toBeGreaterThan(0);
  });

  it("round-trips Film settings through HTTP and rejects stale, foreign and oversized edits", async () => {
    const { base, repository } = await serverFixture();
    const draft = {
      ...treatment(),
      backgroundMusic: false,
      sceneCaptions: {
        scene: { ja: "Before we leave", en: "A new day" },
      },
    };
    const put = (body: unknown) =>
      fetch(`${base}/api/projects/project/film`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await put({ ...draft, expectedRevision: 0 })).status).toBe(200);
    const detail = (await (
      await fetch(`${base}/api/projects/project/film`)
    ).json()) as { treatment: FilmTreatment };
    expect(detail.treatment.sceneCaptions).toEqual(draft.sceneCaptions);
    expect(detail.treatment.backgroundMusic).toBe(false);
    expect((await repository.get("project"))?.sceneCaptions).toEqual(
      draft.sceneCaptions,
    );
    expect((await put({ ...draft, expectedRevision: 0 })).status).toBe(409);
    expect(
      (
        await put({
          ...draft,
          expectedRevision: 1,
          sceneCaptions: { foreign: { ja: "No", en: "" } },
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await put({
          ...draft,
          expectedRevision: 1,
          sceneCaptions: { scene: { ja: "x".repeat(121), en: "" } },
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await put({
          ...draft,
          expectedRevision: 1,
          sceneCaptions: { scene: { ja: "", en: "" } },
        })
      ).status,
    ).toBe(200);
    expect((await repository.get("project"))?.sceneCaptions?.scene?.ja).toBe(
      "",
    );
  });
  it("accepts empty organization drafts through HTTP and keeps render validation", async () => {
    const { base } = await serverFixture();
    const draft = treatment();
    draft.chapters[0]!.scenes = [];
    const response = await fetch(`${base}/api/projects/project/film`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...draft, expectedRevision: 0 }),
    });
    expect(response.status).toBe(200);
    const value = (await response.json()) as { treatment: FilmTreatment };
    expect(value.treatment.chapters[0]!.scenes).toEqual([]);
    const cleared = await fetch(`${base}/api/projects/project/film`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...draft, chapters: [], expectedRevision: 1 }),
    });
    expect(cleared.status).toBe(200);
    const render = await fetch(
      `${base}/api/projects/project/film/assembly-renders`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: 2 }),
      },
    );
    expect(render.status).toBe(422);
  });
  it("supports seeking and downloads and rejects corrupt output", async () => {
    const { deps, repository, base } = await serverFixture();
    const data = Buffer.from("verified test bytes");
    await deps.objectStorage.putObject({
      key: "data/uploads/film.mp4",
      body: data,
      contentType: "video/mp4",
    });
    await repository.saveJob(
      {
        id: "job",
        projectId: "project",
        revision: 1,
        chapterId: "chapter",
        fingerprint: "hash",
        status: "succeeded",
        error: null,
        artifactKey: "data/uploads/film.mp4",
        artifactDigest: digestBytes(data),
        runtimeMs: 1000,
        createdAt: now,
      },
      "{}",
    );
    const url = `${base}/api/projects/project/film/artifacts/job`;
    const ranged = await fetch(url, { headers: { Range: "bytes=1-4" } });
    expect(ranged.status).toBe(206);
    expect(await ranged.text()).toBe(data.subarray(1, 5).toString());
    expect(
      (await fetch(`${url}?download=1`)).headers.get("content-disposition"),
    ).toContain("attachment");
    expect(
      (await fetch(url, { headers: { Range: "bytes=999-" } })).status,
    ).toBe(416);
    await deps.objectStorage.putObject({
      key: "data/uploads/film.mp4",
      body: Buffer.from("damaged"),
      contentType: "video/mp4",
    });
    expect((await fetch(url)).status).toBe(422);
  });
  it("rejects foreign projects, jobs, and image changes", async () => {
    const { deps, base } = await serverFixture();
    await deps.projects.save(
      createProject({
        id: "foreign",
        name: "Other",
        organizationId: "other-org",
        ownerUserId: "other-user",
        createdAt: now,
        updatedAt: now,
      }),
    );
    expect((await fetch(`${base}/api/projects/foreign/film`)).status).toBe(403);
    expect(
      (await fetch(`${base}/api/projects/project/film/jobs/unknown`)).status,
    ).toBe(404);
    expect(
      (
        await fetch(
          `${base}/api/projects/project/film/scenes/foreign-scene/original`,
          { method: "POST" },
        )
      ).status,
    ).toBe(404);
  });
});

it("generates missing cinematic Chapters in one complete-film job and reuses unchanged Chapters", async () => {
  const { service, repository, deps, directory } = await fixture();
  const bytes = await sharp({
    create: { width: 60, height: 120, channels: 3, background: "#adc5bb" },
  })
    .png()
    .toBuffer();
  await deps.objectStorage.putObject({
    key: "data/uploads/generated.png",
    body: bytes,
    contentType: "image/png",
  });
  const file = join(directory, "rendered.mp4");
  writeFileSync(file, "encoded fixture");
  vi.spyOn(filmRuntime, "prepareCinematicScore").mockImplementation(
    async (_paths, d) => ({
      music: {
        path: "sounds/music.wav",
        kind: "sound",
        sha256: digestOf("music"),
        durationMs: Math.round(d.duration * 1000),
      },
      stem: {
        path: "sounds/stem.wav",
        kind: "sound",
        sha256: digestOf("stem"),
        durationMs: Math.round(d.duration * 1000),
      },
      gainDb: 0,
      sourceDigest: digestOf("audio"),
      scoreDigest: digestOf(d.score),
    }),
  );
  vi.spyOn(filmRuntime, "lockCinematicMedia").mockImplementation(() => {});
  const capture = vi.spyOn(filmRuntime, "renderFilmChapter").mockImplementation(
    async (_paths, plan) =>
      ({
        file,
        cache: "miss",
        artifact: {
          runtimeMs: plan.timing.proposal.runtimeMs,
          frames: 240,
          verified: true,
          files: {
            mp4: { sha256: digestBytes(readFileSync(file)) },
            stem: { sha256: digestOf("stem") },
          },
        },
      }) as Awaited<ReturnType<typeof filmRuntime.renderFilmChapter>>,
  );
  const assemble = vi
    .spyOn(filmRuntime, "renderFilmAssembly")
    .mockResolvedValue({ file, cache: "miss", runtimeMs: 11000 });
  await service.save(treatment(), 0);
  await expect(service.render("project", null, 1)).rejects.toThrow(
    /Approve the AI direction for every Chapter/,
  );
  const saved = await approveAll(service);
  const job = await service.render("project", null, saved.revision);
  await vi.waitFor(async () =>
    expect(
      (await repository.jobs("project")).find((j) => j.id === job.id)?.status,
    ).toBe("succeeded"),
  );
  const renderedPlan = capture.mock.calls[0]![1];
  expect(renderedPlan.layers[0]!.type).toBe("cinematic");
  expect(renderedPlan.audio.events.map((e) => e.asset)).toEqual([
    "sounds/music.wav",
    "sounds/stem.wav",
  ]);
  expect(assemble.mock.calls[0]![2][0]!.plan.fingerprint).toBe(
    renderedPlan.fingerprint,
  );
  expect(
    assemble.mock.calls[0]![4]?.capabilities.some(
      (c) => c.slot === "typography",
    ),
  ).toBe(true);
  const renamed = await service.save(
    { ...saved, title: "New overall title" },
    saved.revision,
  );
  const next = await service.render("project", null, renamed.revision);
  await vi.waitFor(async () =>
    expect(
      (await repository.jobs("project")).find((j) => j.id === next.id)?.status,
    ).toBe("succeeded"),
  );
  expect(
    (await repository.jobs("project")).filter((j) => j.chapterId !== null),
  ).toHaveLength(1);
  const withoutMusic = await service.save(
    { ...renamed, backgroundMusic: false },
    renamed.revision,
  );
  const musicOff = await service.render("project", null, withoutMusic.revision);
  expect(musicOff.id).not.toBe(next.id);
  await vi.waitFor(async () =>
    expect(
      (await repository.jobs("project")).find((j) => j.id === musicOff.id)
        ?.status,
    ).toBe("succeeded"),
  );
  const effectsOnlyPlan = assemble.mock.lastCall![2][0]!.plan;
  expect(effectsOnlyPlan.audio.bgm.gain).toBe(0);
  expect(effectsOnlyPlan.audio.events).toEqual(
    renderedPlan.audio.events.slice(1),
  );
  const changed = await service.save(
    {
      ...withoutMusic,
      sceneCaptions: { scene: { ja: "Changed words", en: "" } },
    },
    withoutMusic.revision,
  );
  capture.mockRejectedValueOnce(new Error("Capture failed"));
  const failed = await service.render("project", null, changed.revision);
  await vi.waitFor(async () =>
    expect(
      (await repository.jobs("project")).find((j) => j.id === failed.id)
        ?.status,
    ).toBe("failed"),
  );
  expect(
    (await repository.jobs("project")).find((j) => j.id === failed.id)
      ?.artifactKey,
  ).toBeNull();
  expect(
    (await repository.jobs("project")).find((j) => j.id === job.id)?.status,
  ).toBe("succeeded");
});

describe("AI film direction", () => {
  async function ready() {
    const context = await fixture();
    const bytes = await sharp({
      create: { width: 64, height: 96, channels: 3, background: "#adc5bb" },
    })
      .png()
      .toBuffer();
    await context.deps.objectStorage.putObject({
      key: "data/uploads/generated.png",
      body: bytes,
      contentType: "image/png",
    });
    const draft = treatment();
    draft.chapters[0]!.title = "チャプター 1";
    await context.service.save(draft, 0);
    return context;
  }
  const settledList = async (service: FilmService) => {
    await vi.waitFor(async () =>
      expect(
        (await service.direction.repository.list("project")).some(
          (p) => p.status === "generating",
        ),
      ).toBe(false),
    );
    return service.direction.repository.list("project");
  };

  it("proposes a new title for a named Chapter and keeps it pending until approval", async () => {
    const { service, planner } = await ready();
    const film = await service.get("project");
    const chapter = film.chapters[0]!;
    chapter.title = "My Chapter";
    await service.save(film, film.revision);
    const [request] = await service.requestDirection("project", {
      scope: "film",
      regenerate: false,
    });
    const [proposal] = await settledList(service);
    expect(
      planner.plan.mock.calls[0]![0].chapters[0]!.locks.chapterName,
    ).toBeNull();
    expect(proposal?.content?.chapterName).toBe("AI chapter name");
    expect((await service.get("project")).chapters[0]!.title).toBe(
      "My Chapter",
    );

    const edited = await service.get("project");
    edited.chapters[0]!.title = "New manual title";
    const saved = await service.save(edited, edited.revision);
    await service.requestDirection("project", {
      scope: "chapter",
      chapterId: chapter.id,
      sceneId: chapter.scenes[0]!.sceneId,
      regenerate: true,
    });
    const [revised] = await settledList(service);
    expect(planner.plan.mock.calls[1]![0].chapters[0]!.locks.chapterName).toBe(
      "AI chapter name",
    );
    expect(revised!.id).not.toBe(request!.id);
    await expect(
      service.approveDirection("project", revised!.id, saved.revision),
    ).rejects.toMatchObject({
      conflicts: [
        {
          field: "chapterName",
          mine: "New manual title",
          draft: "AI chapter name",
        },
      ],
    });
    await service.approveDirection("project", revised!.id, saved.revision, {
      chapterName: "draft",
    });
    expect((await service.get("project")).chapters[0]!.title).toBe(
      "AI chapter name",
    );
  });

  it("clamps planned direction and rejects a manual move outside the current template", async () => {
    const { service } = await ready();
    await service.requestDirection("project", {
      scope: "film",
      regenerate: false,
    });
    const [proposal] = await settledList(service);
    expect(proposal!.content!.scenes[0]!.camera).toMatchObject({
      move: "hold",
      speed: 0.55,
    });
    const invalid = structuredClone(proposal!.content!);
    invalid.scenes[0]!.camera.move = "climb";
    await expect(
      service.updateDirection("project", proposal!.id, invalid),
    ).rejects.toThrow(/outside the selected Film template/);
    expect(
      (await service.direction.repository.list("project"))[0]!.content,
    ).toEqual(proposal!.content);
  });

  it("reuses a direction for unchanged photos and calls the Agent again only on regenerate", async () => {
    const { service, planner } = await ready();
    const first = await service.requestDirection("project", {
      scope: "film",
      regenerate: false,
    });
    await settledList(service);
    const again = await service.requestDirection("project", {
      scope: "film",
      regenerate: false,
    });
    expect(again.map((p) => p.id)).toEqual(first.map((p) => p.id));
    expect(planner.plan).toHaveBeenCalledTimes(1);
    const request = planner.plan.mock.calls[0]![0];
    expect(request.template?.bounds.cameraMoves).not.toContain("climb");
    expect(request.chapters[0]!.locks.chapterName).toBeNull();
    expect(request.chapters[0]!.scenes[0]!.imageKey).toBe(
      "data/uploads/generated.png",
    );
    await service.requestDirection("project", {
      scope: "chapter",
      chapterId: treatment().chapters[0]!.id,
      regenerate: true,
    });
    const list = await settledList(service);
    expect(planner.plan).toHaveBeenCalledTimes(2);
    expect(list.filter((p) => p.status === "proposed")).toHaveLength(1);
    expect(list.find((p) => p.id === first[0]!.id)!.status).toBe("superseded");
  });

  it("shows planner failures and invalid output instead of rendering generic direction", async () => {
    const { service, planner } = await ready();
    planner.plan.mockRejectedValueOnce(new Error("runtime unavailable"));
    await service.requestDirection("project", {
      scope: "film",
      regenerate: false,
    });
    let [latest] = await settledList(service);
    expect(latest).toMatchObject({ status: "failed" });
    expect(latest!.error).toMatch(/runtime unavailable/);
    planner.plan.mockResolvedValueOnce({
      model: "stub",
      chapters: [
        {
          chapterId: treatment().chapters[0]!.id,
          content: { chapterName: "x", scenes: [] },
        },
      ],
    });
    await service.requestDirection("project", {
      scope: "film",
      regenerate: true,
    });
    [latest] = await settledList(service);
    expect(latest).toMatchObject({ status: "failed" });
    expect(latest!.error).toMatch(/invalid/);
    const detail = await service.detail("project");
    expect(detail.preflight[0]!.error).toMatch(/Approve the AI direction/);
    expect(detail.currentAssemblyFingerprint).toBeNull();
  });

  it("names a default-named Chapter, then goes stale when the video size changes", async () => {
    const { service } = await ready();
    const approved = await approveAll(service);
    expect(approved.chapters[0]!.title).toBe("AI chapter name");
    expect(approved.sceneCaptions?.scene).toEqual({
      ja: "AIの字幕",
      en: "AI caption",
    });
    const before = await service.detail("project");
    expect(before.preflight[0]!.error).toBeNull();
    expect(before.directions[0]!.inputDigest).toBe(
      before.directionInputDigests[approved.chapters[0]!.id],
    );
    const portrait = await service.save(
      { ...approved, outputAspect: "9:16" },
      approved.revision,
    );
    const after = await service.detail("project");
    expect(after.preflight[0]!.error).toMatch(/Approve the AI direction/);
    expect(after.directions[0]!.inputDigest).not.toBe(
      after.directionInputDigests[portrait.chapters[0]!.id],
    );
    await expect(
      service.render("project", portrait.chapters[0]!.id, portrait.revision),
    ).rejects.toThrow(/Approve the AI direction/);
  });

  it("binds the export subtitle mode into Chapter fingerprints and burned-in lines", async () => {
    const { service } = await ready();
    const approved = await approveAll(service);
    const modes = ["both", "ja", "en", "none"] as const;
    const prints = new Set<string>();
    for (const mode of modes) {
      const prepared = await service.prepare(approved, mode);
      prints.add(prepared.compiled[0]!.fingerprint);
      const lines = prepared.compiled[0]!.direction.captions.map((c) => [
        c.text,
        c.sub,
      ]);
      expect(lines).toEqual(
        {
          both: [["AIの字幕", "AI caption"]],
          ja: [["AIの字幕", ""]],
          en: [["AI caption", ""]],
          none: [],
        }[mode],
      );
    }
    expect(prints.size).toBe(4);
    const detail = await service.detail("project", "en");
    expect(detail.preflight[0]!.fingerprint).toBe(
      (await service.prepare(approved, "en")).compiled[0]!.fingerprint,
    );
  });

  it("reports a manual edit made after the request as a conflict instead of overwriting it", async () => {
    const { service, deps } = await ready();
    const router = buildRouter({ ...deps, film: service });
    const server: Server = createServer((req, res) => {
      void router.handle(req, res).then((handled) => {
        if (!handled) {
          res.writeHead(404);
          res.end();
        }
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    cleanups.push(
      () =>
        new Promise<void>((resolve, reject) =>
          server.close((e) => (e ? reject(e) : resolve())),
        ),
    );
    const address = server.address() as { port: number };
    const url = `http://127.0.0.1:${address.port}/api/projects/project/film`;
    const [requested] = await service.requestDirection("project", {
      scope: "film",
      regenerate: false,
    });
    await settledList(service);
    // The user names the Chapter and blanks the subtitle while the draft waits for review.
    const current = await service.get("project");
    await service.save(
      {
        ...current,
        chapters: [{ ...current.chapters[0]!, title: "私の章" }],
        sceneCaptions: { scene: { ja: "", en: "" } },
      },
      current.revision,
    );
    const approve = (body: unknown) =>
      fetch(`${url}/directions/${requested!.id}/approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const refused = await approve({ expectedRevision: current.revision + 1 });
    expect(refused.status).toBe(409);
    const error = (
      (await refused.json()) as {
        error: { code: string; conflicts: { field: string }[] };
      }
    ).error;
    expect(error.code).toBe("direction_conflict");
    expect(error.conflicts.map((c) => c.field)).toEqual([
      "chapterName",
      "caption:scene",
    ]);
    expect((await service.get("project")).chapters[0]!.title).toBe("私の章");
    const resolved = await approve({
      expectedRevision: current.revision + 1,
      resolutions: { chapterName: "mine", "caption:scene": "mine" },
    });
    expect(resolved.status).toBe(200);
    const saved = await service.get("project");
    expect(saved.chapters[0]!.title).toBe("私の章");
    expect(saved.sceneCaptions?.scene).toEqual({ ja: "", en: "" });
  });
  it("requests, edits and approves direction over HTTP and refuses unapproved renders", async () => {
    const { service, deps } = await ready();
    const router = buildRouter({ ...deps, film: service });
    const server: Server = createServer((req, res) => {
      void router.handle(req, res).then((handled) => {
        if (!handled) {
          res.writeHead(404);
          res.end();
        }
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    cleanups.push(
      () =>
        new Promise<void>((resolve, reject) =>
          server.close((e) => (e ? reject(e) : resolve())),
        ),
    );
    const address = server.address() as { port: number };
    const base = `http://127.0.0.1:${address.port}/api/projects/project/film`;
    const post = (path: string, body: unknown, method = "POST") =>
      fetch(`${base}${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect(
      (
        await post(`/chapters/${treatment().chapters[0]!.id}/renders`, {
          revision: 1,
          subtitles: "en",
        })
      ).status,
    ).toBe(409);
    expect((await post("/directions", { scope: "chapter" })).status).toBe(422);
    const requested = await post("/directions", {
      scope: "chapter",
      chapterId: treatment().chapters[0]!.id,
    });
    expect(requested.status).toBe(202);
    const [proposal] = (await requested.json()) as { id: string }[];
    const [settled] = await settledList(service);
    const edited = structuredClone(settled!.content!);
    edited.scenes[0]!.captions.en = "Edited by me";
    edited.scenes[0]!.camera.move = "pan-left";
    expect(
      (
        await post(
          `/directions/${proposal!.id}`,
          { content: { ...edited, scenes: [] } },
          "PATCH",
        )
      ).status,
    ).toBe(422);
    expect(
      (await post(`/directions/${proposal!.id}`, { content: edited }, "PATCH"))
        .status,
    ).toBe(200);
    const approved = await post(`/directions/${proposal!.id}/approve`, {
      expectedRevision: 1,
    });
    expect(approved.status).toBe(200);
    const detail = (await approved.json()) as {
      treatment: FilmTreatment;
      directions: {
        status: string;
        content: { scenes: { camera: { move: string } }[] };
      }[];
    };
    expect(detail.treatment.sceneCaptions?.scene?.en).toBe("Edited by me");
    expect(detail.directions[0]!.status).toBe("approved");
    expect(detail.directions[0]!.content.scenes[0]!.camera.move).toBe(
      "pan-left",
    );
    expect(
      (
        await post(`/directions/${proposal!.id}/approve`, {
          expectedRevision: 1,
        })
      ).status,
    ).toBe(409);
  });
});
