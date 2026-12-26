import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createGeneratedImage,
  createGenerationRequest,
  createPhotoAsset,
  createProject,
  createScene,
  createStoryboard,
} from "@gen-story/domain";
import sharp from "sharp";
import { seedLocalPrincipal } from "../auth/local-auth";
import { createSqliteRepositories, migrateDatabase, openDatabase } from "../db";
import { createInMemoryApplicationDependencies } from "../test-support/in-memory-application";

const at = "2026-12-25T00:00:00.000Z";
const stamps = { createdAt: at, updatedAt: at };

export const plain = (background: string, width = 300, height = 400) =>
  sharp({ create: { width, height, channels: 3, background } })
    .jpeg()
    .toBuffer();

/** A project with two photos and an earlier illustration of the first one. */
export async function motionProject() {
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
  const close = () => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  };
  return { deps, db: db.db, root, close };
}
