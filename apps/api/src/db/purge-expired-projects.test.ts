import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it, expect } from "vitest";
import { digestOf } from "@gen-story/infrastructure/film";
import { seedLocalPrincipal } from "../auth/local-auth";
import { createPhotoAsset, createProject } from "@gen-story/domain";
import {
  migrateDatabase,
  openDatabase,
  createSqliteRepositories,
} from "./index";
import { purgeExpiredProjects } from "./purge-expired-projects";

it("retains recoverable projects and purges only an expired project's database and files", async () => {
  const root = mkdtempSync(join(tmpdir(), "gen-story-expiry-"));
  const client = openDatabase(":memory:");
  try {
    migrateDatabase(client.db);
    const repos = createSqliteRepositories(client.db);
    await seedLocalPrincipal(repos);
    const paths = {
      uploads: [join(root, "uploads")],
      film: join(root, "film"),
      exports: join(root, "exports"),
    };
    const cutoff = "2026-12-04T00:00:00.000Z";
    for (const id of ["expired", "restorable"]) {
      await repos.projects.save(
        createProject({
          id,
          organizationId: "local-org-1",
          ownerUserId: "local-user-1",
          name: id,
          createdAt: cutoff,
          updatedAt: cutoff,
        }),
      );
      client.sqlite
        .prepare("INSERT INTO film_treatments VALUES (?, 1, '{}')")
        .run(id);
      client.sqlite
        .prepare(
          "INSERT INTO storyboards (id,project_id,status,tone,created_at,updated_at) VALUES (?,?, 'draft','','now','now')",
        )
        .run(id + "-board", id);
      for (const label of [id, "shared"]) {
        await repos.photoAssets.save(
          createPhotoAsset({
            id: id + "-" + label,
            projectId: id,
            name: label,
            storageKey: "data/uploads/legacy/" + label + ".jpg",
            mimeType: "image/jpeg",
            size: 1,
            checksum: label,
            sourceKind: "upload",
            createdAt: cutoff,
            updatedAt: cutoff,
          }),
        );
      }
      client.sqlite
        .prepare("INSERT INTO motion_pieces VALUES (?, ?, ?, '{}')")
        .run(`piece-${id}`, id, cutoff);
      await repos.projects.softDelete(
        id,
        id === "expired" ? "2026-12-03" : "2026-12-05",
      );
    }
    function files(id: string) {
      return [
        join(root, "uploads", "legacy", id + ".jpg"),
        join(paths.film, digestOf(id).slice(7), "cache", "frame.jpg"),
        join(root, "uploads", "films", id, "result.mp4"),
        join(root, "uploads", "motions", id, "piece", "film.mp4"),
        join(root, "uploads", "previews/projects", id, "preview.jpg"),
        join(
          paths.exports,
          "storyboard-" + id + "-board-123",
          "assets",
          "1.jpg",
        ),
      ];
    }
    for (const file of [...files("expired"), ...files("restorable")]) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, "fixture");
    }
    const shared = join(root, "uploads", "legacy", "shared.jpg");
    writeFileSync(shared, "shared");
    expect(purgeExpiredProjects(client.sqlite, cutoff, paths, true)).toEqual([
      "expired",
    ]);
    expect(files("expired").every(existsSync)).toBe(true);
    expect(purgeExpiredProjects(client.sqlite, cutoff, paths, false)).toEqual([
      "expired",
    ]);
    expect(files("expired").some(existsSync)).toBe(false);
    expect(files("restorable").every(existsSync)).toBe(true);
    expect(existsSync(shared)).toBe(true);
    expect(
      client.sqlite.prepare("SELECT project_id FROM film_treatments").all(),
    ).toEqual([{ project_id: "restorable" }]);
    expect(
      client.sqlite.prepare("SELECT project_id FROM motion_pieces").all(),
    ).toEqual([{ project_id: "restorable" }]);
    expect(purgeExpiredProjects(client.sqlite, cutoff, paths, false)).toEqual(
      [],
    );
  } finally {
    client.close();
    rmSync(root, { force: true, recursive: true });
  }
});
