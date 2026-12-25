import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createGeneratedImage,
  createGenerationRequest,
  createPhotoAsset,
  createProject,
  createScene,
  createStoryboard,
  motionCore,
  type Motion,
  type MotionRealPhotos,
} from "@gen-story/domain";
import {
  MotionLibrary,
  MotionRenderError,
  type MotionShot,
} from "@gen-story/infrastructure/motion";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedLocalPrincipal } from "../auth/local-auth";
import { createSqliteRepositories, migrateDatabase, openDatabase } from "../db";
import { buildRouter } from "../http/routes";
import { createInMemoryApplicationDependencies } from "../test-support/in-memory-application";
import type { MotionAgent, MotionQuestion } from "./agent";
import { photoRect } from "./pictures";
import { SqliteMotionPieceRepository } from "./repository";
import { MotionService, type DrawImage, type MotionRenderer } from "./service";

// The measuring aids are only pictures for the AI; the stand-in agent does not look at them.
vi.mock("./pictures", async (original) => ({
  ...(await original<typeof import("./pictures")>()),
  gridSheet: async () => Buffer.from("grid"),
  placementSheet: async () => Buffer.from("placement"),
  frameSheet: async () => Buffer.from("frames"),
}));
vi.setConfig({ testTimeout: 30_000 });

const at = "2026-12-25T00:00:00.000Z";
const stamps = { createdAt: at, updatedAt: at };
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

const plain = (background: string, width = 300, height = 400) =>
  sharp({ create: { width, height, channels: 3, background } })
    .jpeg()
    .toBuffer();

/** Answers every question with a usable result; single tests replace what they examine. */
function answers(once: Motion, film: Motion) {
  const texts = {
    slug: "new-look",
    title: "題",
    feeling: "気持ち",
    style: "画風",
    motion: "動き",
    sound: "音",
  };
  const params = film.params
    .filter((p) => p.picture !== null || p.kind === "track")
    .map(({ name, values }) => ({ name, values }));
  return {
    plan: { ...texts, pictures: once.pictures },
    filmPlan: {
      ...texts,
      scenes: ["山", "川"].map((anchor) => ({
        anchor,
        variation: `${anchor}が動く`,
        prompt: `watercolor ${anchor}`,
      })),
    },
    compose: film,
    place: {
      params: [
        {
          name: once.params.find((p) => p.kind === "point")!.name,
          values: [[111, 222]],
        },
      ],
    },
    scene: {
      anchor: "測った場所",
      variation: "草だけ",
      params: params.map((p) =>
        p.name === "focus"
          ? { ...p, values: [[111, 222]] }
          : p.name === "lamps"
            ? { ...p, values: [] }
            : p,
      ),
    },
    review: { good: true, remarks: "", motion: null as unknown, params: [] },
    filmReview: {
      good: true,
      remarks: "",
      motion: null as unknown,
      scenes: [] as unknown[],
    },
  };
}
const kindOf = ({ task, schema }: MotionQuestion) => {
  const film = "scenes" in (schema.properties as object);
  if (task === "plan") return film ? "filmPlan" : "plan";
  if (task === "review") return film ? "filmReview" : "review";
  if (task === "place" && "anchor" in (schema.properties as object))
    return "scene";
  return task;
};

async function fixture() {
  const deps = createInMemoryApplicationDependencies();
  await seedLocalPrincipal(deps);
  const project = createProject({
    id: "project",
    name: "Motion",
    organizationId: "local-org-1",
    ownerUserId: "local-user-1",
    ...stamps,
  });
  await deps.projects.save(project);
  for (const [i, id] of ["a", "b"].entries()) {
    const storageKey = `data/uploads/${id}.jpg`;
    await deps.photoAssets.save(
      createPhotoAsset({
        id,
        projectId: "project",
        name: id,
        usage: "candidate",
        storageKey,
        mimeType: "image/jpeg",
        size: 1,
        width: 300,
        height: 400,
        checksum: id,
        sourceKind: "upload",
        ...stamps,
      }),
    );
    await deps.objectStorage.putObject({
      key: storageKey,
      body: await plain(i ? "#305080" : "#806030"),
      contentType: "image/jpeg",
    });
  }
  await deps.storyboards.save(
    createStoryboard({
      id: "board",
      projectId: "project",
      status: "ready",
      tone: "warm",
      stylePresetId: null,
      ...stamps,
    }),
  );
  await deps.scenes.save(
    createScene({
      id: "scene",
      projectId: "project",
      storyboardId: "board",
      orderIndex: 0,
      status: "ready",
      title: "",
      description: "",
      imagePrompt: "",
      emotion: "",
      cameraDirection: "",
      lightingDirection: "",
      notes: "",
      photoAssets: [{ photoAssetId: "a", role: "primary" }],
      adoptedGeneratedImageId: null,
      ...stamps,
    }),
  );
  await deps.generationRequests.save(
    createGenerationRequest({
      id: "request",
      projectId: "project",
      storyboardId: "board",
      sceneId: "scene",
      status: "succeeded",
      inputJson: {},
      ...stamps,
    }),
  );
  await deps.generatedImages.save(
    createGeneratedImage({
      id: "earlier",
      projectId: "project",
      storyboardId: "board",
      sceneId: "scene",
      generationRequestId: "request",
      storageKey: "data/uploads/earlier.jpg",
      mimeType: "image/jpeg",
      size: 1,
      width: 300,
      height: 400,
      checksum: "e",
      adoptedAt: null,
      ...stamps,
    }),
  );
  await deps.objectStorage.putObject({
    key: "data/uploads/earlier.jpg",
    body: await plain("#aa8866"),
    contentType: "image/jpeg",
  });

  const db = openDatabase(":memory:");
  migrateDatabase(db.db);
  const repos = createSqliteRepositories(db.db);
  await seedLocalPrincipal(repos);
  await repos.projects.save(project);
  const root = mkdtempSync(join(tmpdir(), "motion-api-"));
  cleanups.push(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  const library = new MotionLibrary(root);
  const base = (await library.get("ink-eyes-open"))!.motion;
  const film = (await library.get("watercolor-relay"))!.motion;
  const say = answers(base, film);
  const ask = vi.fn<MotionAgent["ask"]>(async (question) => ({
    value: structuredClone(say[kindOf(question)]),
    model: "stub",
  }));
  const draw = vi.fn<DrawImage>(async () => plain("#445566"));
  const renderer = {
    // The real page starts on the earlier picture and ends on the photo.
    stills: vi.fn<MotionRenderer["stills"]>(async (m, sheets, times) =>
      times.map((t) =>
        Buffer.from(
          sheets[
            m.pictures.find((p) => p.source === (t === 0 ? "before" : "photo"))!
              .name
          ]!,
        ),
      ),
    ),
    clip: vi.fn<MotionRenderer["clip"]>(async () => ({
      video: Buffer.from("clip"),
      poster: Buffer.from("poster"),
    })),
    join: vi.fn<MotionRenderer["join"]>(async () => Buffer.from("0123456789")),
  };
  const repository = new SqliteMotionPieceRepository(db.db);
  const service = new MotionService(
    deps,
    repository,
    library,
    { ask },
    draw,
    () => true,
    renderer,
  );
  const settled = (id: string, state: string) =>
    vi.waitFor(
      async () => {
        const piece = (await service.studio("project")).pieces.find(
          (p) => p.id === id,
        )!;
        expect(piece.progress).toBeNull();
        expect(`${piece.state} ${piece.error ?? ""}`).toContain(state);
        return piece;
      },
      { timeout: 15_000, interval: 25 },
    );
  const create = (
    start: "new" | "reuse" | "develop",
    from = "ink-eyes-open",
    realPhotos: MotionRealPhotos = "none",
  ) =>
    service.create("project", {
      realPhotos,
      start,
      from: start === "new" ? null : from,
      photoIds: ["a", "b"],
      line: "目が合った",
    });
  /** From nothing to a finished film. */
  /** The pictures of every turn of the film made last. */
  const turns = () =>
    (renderer.join.mock.calls.at(-1)![1] as MotionShot[]).map(
      (shot) => shot.pictures,
    );
  const finish = async (...how: Parameters<typeof create>) => {
    const { id } = await create(...how);
    await settled(id, "planned");
    await service.approve("project", id, {});
    return settled(id, "ready");
  };
  return {
    deps,
    library,
    base,
    film,
    say,
    ask,
    draw,
    renderer,
    repository,
    service,
    settled,
    create,
    finish,
    turns,
  };
}

const prompts = (ask: { mock: { calls: [MotionQuestion][] } }, task: string) =>
  ask.mock.calls.filter(([q]) => q.task === task).map(([q]) => q.prompt);

describe("reusing a saved motion", () => {
  it("keeps shaders, maps and sounds identical and only moves the placement", async () => {
    const f = await fixture();
    const { id } = await f.create("reuse");
    const planned = await f.settled(id, "planned");
    // Nothing is drawn before the creator agrees, and earlier artwork is offered.
    expect(f.draw).not.toHaveBeenCalled();
    const first = planned.plan!.drawings.find((d) => d.photoId === "a")!;
    expect(first.existing.map((e) => e.id)).toEqual(["earlier"]);

    await f.service.approve("project", id, { [first.name]: "earlier" });
    const ready = await f.settled(id, "ready");
    const made = f.repository.find("project", id)!.motion!;
    expect(motionCore(made)).toEqual(motionCore(f.base));
    expect(made.params.find((p) => p.kind === "point")!.values).toEqual([
      [111, 222],
    ]);
    expect(ready).toMatchObject({ imagesMade: 1, canSave: false });
    expect(f.draw).toHaveBeenCalledTimes(1);
    expect(prompts(f.ask, "compose")).toEqual([]);
    await expect(f.service.saveMotion("project", id)).rejects.toThrow(
      /already/,
    );
  });

  it("asks for the right number of photos", async () => {
    const f = await fixture();
    await expect(
      f.service.create("project", {
        start: "reuse",
        from: "ink-eyes-open",
        photoIds: ["a"],
        line: "",
        realPhotos: "none",
      }),
    ).rejects.toThrow(/needs 2/);
    await expect(
      f.service.create("project", {
        start: "reuse",
        from: "../x",
        photoIds: ["a"],
        line: "",
        realPhotos: "none",
      }),
    ).rejects.toThrow(/Choose a saved motion/);
  });
});

describe("making a new motion", () => {
  it("shows the AI what exists, and saves the result for later reuse", async () => {
    const f = await fixture();
    const piece = await f.finish("new");
    expect(prompts(f.ask, "plan")[0]).toContain("目が合った");
    for (const { motion } of await f.library.list())
      expect(prompts(f.ask, "plan")[0]).toContain(motion.style);
    const saved = await f.service.saveMotion("project", piece.id);
    expect(saved).toMatchObject({ slug: "new-look", parent: null });
    const studio = await f.service.studio("project");
    expect(studio.motions[0]!.slug).toBe("new-look");
    expect(studio.pieces[0]).toMatchObject({
      savedAs: "new-look",
      canSave: false,
    });
  });

  it("records the motion it was developed from", async () => {
    const f = await fixture();
    const piece = await f.finish("develop");
    const saved = await f.service.saveMotion("project", piece.id);
    expect(saved.parent).toBe("ink-eyes-open");
  });

  it("returns concrete faults to the AI until the film really runs", async () => {
    const f = await fixture();
    f.renderer.stills
      .mockRejectedValueOnce(
        new MotionRenderError('Pass "screen" line 3: syntax error'),
      )
      .mockImplementationOnce(async (_m, _s, times) => {
        const black = await plain("#000000");
        return times.map(() => black);
      });
    await f.finish("new");
    const asked = prompts(f.ask, "compose");
    expect(asked).toHaveLength(3);
    expect(asked[1]).toContain("line 3: syntax error");
    expect(asked[2]).toContain("must be exactly the photo, whole");
  });

  it("stops after a few corrections and never draws an image twice", async () => {
    const f = await fixture();
    f.say.compose = { ...f.film, sounds: [] };
    const { id } = await f.create("new");
    await f.settled(id, "planned");
    await f.service.approve("project", id, {});
    const failed = await f.settled(id, "failed");
    expect(failed).toMatchObject({ failedAt: "composing", imagesMade: 2 });
    expect(prompts(f.ask, "compose")).toHaveLength(4);
    f.say.compose = f.film;
    await f.service.retry("project", id);
    await f.settled(id, "ready");
    expect(f.draw).toHaveBeenCalledTimes(2);
  });

  it("allows one film at a time in a project", async () => {
    const f = await fixture();
    const both = await Promise.allSettled([f.create("new"), f.create("new")]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await f.settled(f.repository.list("project")[0]!.id, "planned");
  });

  it("can be stopped, and keeps a drawing that arrives afterwards", async () => {
    const f = await fixture();
    const { id } = await f.create("new");
    await f.settled(id, "planned");
    f.draw.mockImplementationOnce(async () => {
      f.service.cancel("project", id);
      return plain("#445566");
    });
    await f.service.approve("project", id, {});
    const piece = await f.settled(id, "failed Stopped.");
    expect(piece).toMatchObject({ failedAt: "drawing", imagesMade: 1 });
  });
});

describe("one motion for the whole film", () => {
  const shared = (m: Motion) => ({
    ...motionCore(m),
    fixed: m.params.filter((p) => p.picture === null && p.kind !== "track"),
  });

  it("differs from photo to photo only in what was measured there", async () => {
    const f = await fixture();
    const { film, id } = await f.finish("new");
    // Written once, on the second photo, then placed on the other one.
    expect(prompts(f.ask, "compose")).toHaveLength(1);
    expect(prompts(f.ask, "place")).toHaveLength(1);
    const shots = f.renderer.clip.mock.calls.map(([shot]) => shot);
    expect(shots).toHaveLength(2);
    expect(shared(shots[0]!.motion)).toEqual(shared(f.film));
    expect(shared(shots[1]!.motion)).toEqual(shared(f.film));
    expect(film!.scenes.map((s) => [s.photoId, s.anchor, s.focus])).toEqual([
      ["a", "測った場所", [111, 222]],
      ["b", "川", f.film.params.find((p) => p.name === "focus")!.values[0]],
    ]);
    // A switch is offered only for what the photo has.
    const parts = film!.scenes.map((s) => s.parts.map((p) => p.label));
    expect(parts[0]).not.toContain("灯り");
    expect(parts[1]).toContain("灯り");
    // Each turn starts from the photo before it, so there is no cut.
    expect(shots[1]!.pictures.earlier).toEqual(shots[0]!.pictures.photo);
    expect(f.repository.find("project", id)!.scenes).toHaveLength(2);
  });

  it("refuses a photo that wants its own timing or leaves something unmeasured", async () => {
    const f = await fixture();
    const good = f.say.scene;
    f.ask.mockImplementationOnce(async () => ({
      value: f.say.filmPlan,
      model: "stub",
    }));
    const { id } = await f.create("reuse", "watercolor-relay");
    await f.settled(id, "planned");
    f.say.scene = {
      ...good,
      params: [
        ...good.params.filter((p) => p.name !== "sway"),
        { name: "arrive", values: [[2]] },
      ],
    };
    await f.service.approve("project", id, {});
    const failed = await f.settled(id, "failed");
    expect(failed.error).toMatch(/"arrive" is the same for the whole film/);
    expect(failed.error).toMatch(/"sway" is missing/);
  });

  it("renders only the scene a person changed, without the AI", async () => {
    const f = await fixture();
    const { id, film } = await f.finish("reuse", "watercolor-relay");
    expect(prompts(f.ask, "compose")).toEqual([]);
    const asked = f.ask.mock.calls.length;
    const plainAdjust = film!.scenes.map((s) => s.adjust);
    const { settings } = film!;
    f.renderer.clip.mockClear();

    const moved = [
      plainAdjust[0]!,
      { strength: 0.5, length: 1.5, focus: [500, 600], off: ["sway"] },
    ] as typeof plainAdjust;
    await f.service.adjust("project", id, { settings, scenes: moved });
    const ready = await f.settled(id, "ready");
    expect(f.ask).toHaveBeenCalledTimes(asked);
    expect(f.renderer.clip).toHaveBeenCalledTimes(1);
    const [{ motion, seconds }] = f.renderer.clip.mock.calls[0]!;
    const value = (name: string) =>
      motion.params.find((p) => p.name === name)!.values;
    expect([value("focus"), value("strength"), value("sway")]).toEqual([
      [[500, 600]],
      [[0.5]],
      [],
    ]);
    expect(seconds).toBeCloseTo(f.film.seconds * 1.5);
    expect(ready.film!.scenes[1]!.adjust).toEqual(moved[1]);
    expect(ready.canSave).toBe(false);

    // A setting of the whole film reaches every scene.
    f.renderer.clip.mockClear();
    await f.service.adjust("project", id, {
      settings: { strength: 1.4, length: 1, realPhotos: "none" },
      scenes: moved,
    });
    await f.settled(id, "ready");
    expect(f.renderer.clip).toHaveBeenCalledTimes(2);

    await expect(
      f.service.adjust("project", id, {
        settings: { strength: 9, length: 1, realPhotos: "none" },
        scenes: moved,
      }),
    ).rejects.toThrow(/out of range/);
  });

  it("stays drawn unless the creator wants the real photos", async () => {
    const f = await fixture();
    const { id, film } = await f.finish("reuse", "watercolor-relay");
    const ends = () =>
      f
        .turns()
        .map(({ photo, drawing }) =>
          Buffer.compare(photo!, drawing!) === 0 ? "drawing" : "photo",
        );
    const show = async (realPhotos: MotionRealPhotos) => {
      f.renderer.clip.mockClear();
      const asked = f.ask.mock.calls.length;
      await f.service.adjust("project", id, {
        settings: { ...film!.settings, realPhotos },
        scenes: film!.scenes.map((s) => s.adjust),
      });
      await f.settled(id, "ready");
      expect(f.ask).toHaveBeenCalledTimes(asked);
      return [ends(), f.renderer.clip.mock.calls.length];
    };
    expect(ends()).toEqual(["drawing", "drawing"]);
    // The next turn begins with whatever the one before it ended on.
    const [first, second] = f.turns();
    expect(second!.earlier).toEqual(first!.drawing);
    expect(await show("last")).toEqual([["drawing", "photo"], 1]);
    expect(await show("each")).toEqual([["photo", "photo"], 2]);
  });

  it("a motion written for a drawn film must still arrive at a real photo", async () => {
    const f = await fixture();
    const real = f.renderer.stills.getMockImplementation()!;
    // Ends on the drawing whatever the last picture is.
    let faulty = true;
    f.renderer.stills.mockImplementation(async (m, sheets, times, signal) =>
      real(
        m,
        faulty ? { ...sheets, photo: sheets.drawing! } : sheets,
        times,
        signal,
      ),
    );
    f.ask.mockImplementation(async (question) => {
      if (question.prompt.includes("It was rejected")) faulty = false;
      return { value: structuredClone(f.say[kindOf(question)]), model: "stub" };
    });
    await f.finish("new");
    const asked = prompts(f.ask, "compose");
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain("must be exactly pic_photo");
  });

  it("a motion that is played once can end on its drawing too", async () => {
    const f = await fixture();
    const last = async (choice: MotionRealPhotos) => {
      await f.finish("reuse", "ink-eyes-open", choice);
      return f.turns()[0]!;
    };
    const drawn = await last("none");
    expect(drawn.real).toEqual(drawn.second);
    const photo = await last("last");
    expect(photo.real).not.toEqual(photo.second);
  });

  it("keeps the film and its settings when an adjustment fails", async () => {
    const f = await fixture();
    const before = await f.finish("new");
    f.renderer.clip.mockRejectedValueOnce(new Error("no space"));
    await f.service.adjust("project", before.id, {
      settings: { ...before.film!.settings, strength: 0.5 },
      scenes: before.film!.scenes.map((s) => s.adjust),
    });
    const after = await f.settled(before.id, "ready no space");
    expect(after.film).toEqual(before.film);
    expect(after.videoUrl).toBe(before.videoUrl);
  });
});

describe("changing a finished film", () => {
  it("applies the request and offers the result as its own motion", async () => {
    const f = await fixture();
    const { id, videoUrl } = await f.finish("reuse");
    f.say.review = {
      good: true,
      remarks: "",
      motion: { ...f.base, seconds: f.base.seconds + 1 },
      params: [],
    };
    await f.service.revise("project", id, "最後を長く");
    const ready = await f.settled(id, "ready");
    expect(prompts(f.ask, "review").at(-1)).not.toBe(undefined);
    expect(prompts(f.ask, "review").some((p) => p.includes("最後を長く"))).toBe(
      true,
    );
    expect(f.repository.find("project", id)!.motion!.seconds).toBe(
      f.base.seconds + 1,
    );
    expect(ready.videoUrl).not.toBe(videoUrl);
  });

  it("keeps the finished film when the change fails", async () => {
    const f = await fixture();
    const before = await f.finish("new");
    f.renderer.join.mockRejectedValueOnce(new Error("no space"));
    f.say.filmReview = {
      ...{ good: true, remarks: "x", scenes: [] },
      motion: { ...f.film, common: `${f.film.common}\n// calmer` },
    };
    await f.service.revise("project", before.id, "もっと静かに");
    const after = await f.settled(before.id, "ready no space");
    expect(after).toMatchObject({
      videoUrl: before.videoUrl,
      remarks: before.remarks,
      request: null,
    });
  });
});

it("an interrupted film can be continued after a restart", async () => {
  const f = await fixture();
  const { id } = await f.create("new");
  await f.settled(id, "planned");
  f.repository.save({
    ...f.repository.find("project", id)!,
    state: "drawing",
  });
  f.repository.failInterrupted();
  await f.service.retry("project", id);
  await f.settled(id, "ready");
});

it("lays a photo of another shape on the sheet as a whole", () => {
  const sheet = { width: 1080, height: 1440 };
  expect(photoRect({ width: 4000, height: 3000 }, sheet)).toEqual({
    width: 1080,
    height: 810,
    left: 0,
    top: 315,
  });
  expect(photoRect({ width: 3024, height: 4032 }, sheet)).toEqual({
    ...sheet,
    left: 0,
    top: 0,
  });
});

it("serves the film in ranges and only inside its own project", async () => {
  const f = await fixture();
  const piece = await f.finish("new");
  const router = buildRouter({ ...f.deps, motion: f.service } as never);
  const server = createServer((req, res) => void router.handle(req, res));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  cleanups.push(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const part = await fetch(url + piece.videoUrl, {
    headers: { range: "bytes=2-4" },
  });
  expect([part.status, await part.text()]).toEqual([206, "234"]);
  const elsewhere = piece.videoUrl!.replace("/project/", "/other/");
  expect((await fetch(url + elsewhere)).status).toBe(404);
  expect((await fetch(`${url}/api/motions/..%2Fx/preview.mp4`)).status).toBe(
    404,
  );
  const approve = await fetch(
    `${url}/api/projects/project/motion/${piece.id}/approve`,
    { method: "POST", body: "{}" },
  );
  expect(approve.status).toBe(422);
});
