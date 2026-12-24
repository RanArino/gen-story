import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { digestOf } from "@gen-story/infrastructure/film";
import { assertValidStorageKey } from "../storage/local-object-storage";
import type { GenStorySqliteClient } from "./client";

type Client = GenStorySqliteClient["sqlite"];

const indirectChildren = [
  ["change_proposal_choices", "change_proposal_id", "change_proposals"],
  ["change_proposal_items", "change_proposal_id", "change_proposals"],
  ["agent_conversation_messages", "conversation_id", "agent_conversations"],
  ["agent_conversation_turns", "conversation_id", "agent_conversations"],
  ["agent_provider_bindings", "conversation_id", "agent_conversations"],
  ["test_generation_batches", "storyboard_id", "storyboards"],
  ["scene_photo_assets", "scene_id", "scenes"],
] as const;

const projectChildren = [
  "generated_images",
  "generation_requests",
  "scenes",
  "photo_assets",
  "storyboards",
  "project_photo_analyses",
  "ai_jobs",
  "agent_conversations",
  "change_proposals",
  "mcp_tool_call_audits",
  "film_jobs",
  "film_directions",
  "film_treatments",
  "motion_pieces",
];

export function purgeExpiredProjects(
  sqlite: Client,
  cutoff: string,
  paths: { uploads: string[]; film: string; exports: string },
  dryRun: boolean,
): string[] {
  const projects = sqlite
    .prepare("SELECT id FROM projects WHERE deleted_at < ?")
    .all(cutoff) as { id: string }[];
  if (dryRun) return projects.map(({ id }) => id);
  const removed: string[] = [];
  for (const { id } of projects) {
    sqlite
      .transaction(() => {
        if (
          !sqlite
            .prepare("SELECT id FROM projects WHERE id = ? AND deleted_at < ?")
            .get(id, cutoff)
        )
          return;
        if (!id || id === "." || id === ".." || /[/\\\0]/.test(id))
          throw new Error("Invalid stored project ID.");
        // Older assets may predate project-scoped object keys. Keep shared legacy objects
        // until the last project referencing the key expires.
        const files = sqlite
          .prepare(
            `
          WITH objects AS (
            SELECT project_id, storage_key FROM photo_assets
            UNION ALL SELECT project_id, storage_key FROM generated_images
          )
          SELECT storage_key FROM objects WHERE project_id = ?
          EXCEPT SELECT storage_key FROM objects WHERE project_id != ?
        `,
          )
          .all(id, id) as { storage_key: string }[];
        for (const { storage_key } of files) assertValidStorageKey(storage_key);
        const folders = [join(paths.film, digestOf(id).slice(7))];
        for (const uploads of paths.uploads) {
          for (const prefix of [
            "originals/projects",
            "previews/projects",
            "generated/images/projects",
            "generated/character-sheets/projects",
            "films",
            "motions",
          ]) {
            folders.push(join(uploads, prefix, id));
          }
        }
        if (existsSync(paths.exports)) {
          const boards = sqlite
            .prepare("SELECT id FROM storyboards WHERE project_id = ?")
            .all(id) as { id: string }[];
          const boardIds = new Set(boards.map((board) => board.id));
          for (const entry of readdirSync(paths.exports, {
            withFileTypes: true,
          })) {
            const match = /^storyboard-(.+)-[0-9]+$/.exec(entry.name);
            if (entry.isDirectory() && match && boardIds.has(match[1]!))
              folders.push(join(paths.exports, entry.name));
          }
        }
        for (const [table, column, owner] of indirectChildren) {
          sqlite
            .prepare(
              `DELETE FROM ${table} WHERE ${column} IN (SELECT id FROM ${owner} WHERE project_id = ?)`,
            )
            .run(id);
        }
        for (const table of projectChildren) {
          sqlite.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(id);
        }
        sqlite.prepare("DELETE FROM projects WHERE id = ?").run(id);
        for (const { storage_key } of files) {
          for (const root of paths.uploads) {
            rmSync(join(root, storage_key.slice("data/uploads/".length)), {
              force: true,
            });
          }
        }
        for (const path of folders)
          rmSync(path, { recursive: true, force: true });
        removed.push(id);
      })
      .immediate();
  }
  return removed;
}
