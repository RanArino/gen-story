import { fileURLToPath } from "node:url";
import { purgeExpiredProjects } from "../apps/api/src/db/purge-expired-projects.ts";
import { assertValidStorageKey } from "../apps/api/src/storage/local-object-storage.ts";
import { rmSync } from "node:fs";
import {
  buildPhotoAiInputStorageKey,
  buildPhotoPreviewStorageKey,
} from "../apps/api/src/storage/storage-keys.ts";
import { dirname, join, resolve } from "node:path";
import { and, isNotNull, lt } from "drizzle-orm";
import { openDatabase } from "../apps/api/src/db/client.ts";
import {
  generatedImages,
  photoAssets,
  scenes,
  storyboards,
} from "../apps/api/src/db/schema.ts";

const DRY_RUN = process.argv.includes("--dry-run");

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const storageRoots = [
  ...new Set([process.cwd(), repository, join(repository, "apps/api")]),
];

function deleteFile(key: string): void {
  assertValidStorageKey(key);
  for (const root of storageRoots) {
    const filePath = join(root, key);
    if (DRY_RUN) console.log(`  [dry-run] would delete: ${filePath}`);
    else rmSync(filePath, { force: true });
  }
}

async function main() {
  const cutoff = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const { sqlite, db, close } = openDatabase();

  if (DRY_RUN)
    console.log("[cleanup-expired] dry-run — no changes will be made\n");

  try {
    const expiredWhere = (deletedAtCol: Parameters<typeof isNotNull>[0]) =>
      and(isNotNull(deletedAtCol), lt(deletedAtCol, cutoff));

    const expiredProjects = purgeExpiredProjects(
      sqlite,
      cutoff,
      {
        uploads: storageRoots.map((root) => join(root, "data/uploads")),
        film: join(repository, "data/film"),
        exports: join(repository, "data/exports"),
      },
      DRY_RUN,
    );
    if (DRY_RUN)
      expiredProjects.forEach((id) =>
        console.log(`  [dry-run] would delete project and contents: ${id}`),
      );

    const expiredImages = db
      .select({
        id: generatedImages.id,
        storageKey: generatedImages.storageKey,
      })
      .from(generatedImages)
      .where(expiredWhere(generatedImages.deletedAt))
      .all();
    for (const row of expiredImages) {
      sqlite
        .transaction(() => {
          if (
            !sqlite
              .prepare(
                "SELECT id FROM generated_images WHERE id = ? AND deleted_at < ?",
              )
              .get(row.id, cutoff)
          )
            return;
          if (!DRY_RUN) {
            sqlite
              .prepare(
                "UPDATE scenes SET adopted_generated_image_id = NULL WHERE adopted_generated_image_id = ?",
              )
              .run(row.id);
            sqlite
              .prepare(
                "DELETE FROM generated_images WHERE id = ? AND deleted_at < ?",
              )
              .run(row.id, cutoff);
          }
          deleteFile(row.storageKey);
        })
        .immediate();
    }

    const expiredPhotos = db
      .select({
        id: photoAssets.id,
        projectId: photoAssets.projectId,
        storageKey: photoAssets.storageKey,
      })
      .from(photoAssets)
      .where(expiredWhere(photoAssets.deletedAt))
      .all();
    for (const row of expiredPhotos) {
      sqlite
        .transaction(() => {
          if (
            !sqlite
              .prepare(
                "SELECT id FROM photo_assets WHERE id = ? AND deleted_at < ?",
              )
              .get(row.id, cutoff)
          )
            return;
          if (!DRY_RUN) {
            sqlite
              .prepare(
                "DELETE FROM scene_photo_assets WHERE photo_asset_id = ?",
              )
              .run(row.id);
            sqlite
              .prepare(
                "DELETE FROM photo_assets WHERE id = ? AND deleted_at < ?",
              )
              .run(row.id, cutoff);
          }
          const keyInput = { projectId: row.projectId, photoAssetId: row.id };
          deleteFile(row.storageKey);
          deleteFile(buildPhotoAiInputStorageKey(keyInput));
          deleteFile(buildPhotoPreviewStorageKey(keyInput));
        })
        .immediate();
    }

    // scenes
    const expiredScenes = db
      .select({ id: scenes.id })
      .from(scenes)
      .where(expiredWhere(scenes.deletedAt))
      .all();

    if (DRY_RUN)
      expiredScenes.forEach((r) =>
        console.log(`  [dry-run] would delete scene: ${r.id}`),
      );
    else if (expiredScenes.length > 0)
      db.delete(scenes).where(expiredWhere(scenes.deletedAt)).run();

    // storyboards
    const expiredStoryboards = db
      .select({ id: storyboards.id })
      .from(storyboards)
      .where(expiredWhere(storyboards.deletedAt))
      .all();

    if (DRY_RUN)
      expiredStoryboards.forEach((r) =>
        console.log(`  [dry-run] would delete storyboard: ${r.id}`),
      );
    else if (expiredStoryboards.length > 0)
      db.delete(storyboards).where(expiredWhere(storyboards.deletedAt)).run();

    const total =
      expiredImages.length +
      expiredPhotos.length +
      expiredScenes.length +
      expiredStoryboards.length +
      expiredProjects.length;

    if (total === 0) {
      console.log("No expired records found.");
    } else {
      console.log(
        `${DRY_RUN ? "Would purge" : "Purged"} ${expiredProjects.length} project(s), ${expiredStoryboards.length} storyboard(s), ` +
          `${expiredScenes.length} scene(s), ${expiredPhotos.length} photo asset(s), ` +
          `${expiredImages.length} generated image(s).`,
      );
    }
  } finally {
    close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
