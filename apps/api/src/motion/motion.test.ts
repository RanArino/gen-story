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
} from "@gen-story/domain";
import {
  MotionLibrary,
  MotionRenderError,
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
function answers(base: Motion): Record<MotionQuestion["task"], unknown> {
  const pictures = base.pictures.map((p) => ({ ...p }));
  return {
    plan: {
      slug: "new-look",
      title: "題",
      feeling: "気持ち",
      style: "画風",
      motion: "動き",
      sound: "音",
      pictures,
    },
    compose: base,
    place: {
      params: [
        {
          name: base.params.find((p) => p.kind === "point")!.name,
          values: [[111, 222]],
        },
      ],
    },
    review: { good: true, remarks: "", motion: null, params: [] },
  };
}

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
  const say = answers(base);
  const ask = vi.fn<MotionAgent["ask"]>(async ({ task }) => ({
    value: structuredClone(say[task]),
    model: "stub",
  }));
  const draw = vi.fn<DrawImage>(async () => plain("#445566"));
  const renderer = {
    // The real page ends on the photo, so the stand-in shows it throughout.
    stills: vi.fn<MotionRenderer["stills"]>(async (m, sheets, times) =>
      times.map(() =>
        Buffer.from(
          sheets[m.pictures.find((p) => p.source === "photo")!.name]!,
        ),
      ),
    ),
    video: vi.fn<MotionRenderer["video"]>(async () => ({
      video: Buffer.from("0123456789"),
      poster: Buffer.from("poster"),
      last: Buffer.from("last"),
    })),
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
  const create = (start: "new" | "reuse" | "develop") =>
    service.create("project", {
      start,
      from: start === "new" ? null : "ink-eyes-open",
      photoIds: ["a", "b"],
      line: "目が合った",
    });
  /** From nothing to a finished film. */
  const finish = async (start: "new" | "reuse" | "develop") => {
    const { id } = await create(start);
    await settled(id, "planned");
    await service.approve("project", id, {});
    return settled(id, "ready");
  };
  return {
    deps,
    library,
    base,
    say,
    ask,
    draw,
    renderer,
    repository,
    service,
    settled,
    create,
    finish,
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
      }),
    ).rejects.toThrow(/needs 2/);
    await expect(
      f.service.create("project", {
        start: "reuse",
        from: "../x",
        photoIds: ["a"],
        line: "",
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
    expect(asked[2]).toContain("must be exactly the whole photo");
  });

  it("stops after a few corrections and never draws an image twice", async () => {
    const f = await fixture();
    f.say.compose = { ...f.base, sounds: [] };
    const { id } = await f.create("new");
    await f.settled(id, "planned");
    await f.service.approve("project", id, {});
    const failed = await f.settled(id, "failed");
    expect(failed).toMatchObject({ failedAt: "composing", imagesMade: 2 });
    expect(prompts(f.ask, "compose")).toHaveLength(4);
    f.say.compose = f.base;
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
    f.renderer.video.mockRejectedValueOnce(new Error("no space"));
    f.say.review = { good: true, remarks: "x", motion: f.base, params: [] };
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
