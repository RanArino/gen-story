import type { FilmRepositoryPort } from "@gen-story/application";
import { randomUUID } from "node:crypto";
import {
  createTemplateScene,
  type FilmJob,
  type FilmTreatment,
} from "@gen-story/domain";
import { eq, and, desc, isNull } from "drizzle-orm";
import type { GenStoryDatabase } from "../db/client";
import {
  filmTreatments,
  filmJobs,
  projects,
  storyboards,
  photoAssets,
  scenes,
  scenePhotoAssets,
} from "../db/schema";

export class SqliteFilmRepository implements FilmRepositoryPort {
  constructor(private db: GenStoryDatabase) {}
  createFirstCut(
    projectId: string,
    photoIds: string[],
  ): "created" | "existing" {
    return this.db.transaction(
      (tx) => {
        const saved = tx
          .select({ revision: filmTreatments.revision })
          .from(filmTreatments)
          .where(eq(filmTreatments.projectId, projectId))
          .get();
        if (saved) return "existing";
        const project = tx
          .select()
          .from(projects)
          .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
          .get();
        if (!project) throw new Error("Project not found.");
        const candidates = tx
          .select({
            id: photoAssets.id,
            name: photoAssets.name,
            notes: photoAssets.notes,
            noteUse: photoAssets.noteUse,
          })
          .from(photoAssets)
          .where(
            and(
              eq(photoAssets.projectId, projectId),
              eq(photoAssets.usage, "candidate"),
              isNull(photoAssets.deletedAt),
            ),
          )
          .orderBy(photoAssets.position, photoAssets.createdAt, photoAssets.id)
          .all();
        if (
          candidates.length !== photoIds.length ||
          candidates.some((photo, i) => photo.id !== photoIds[i])
        )
          throw new Error(
            "The candidate photos changed. Reload Photos and preview the current selection.",
          );
        const now = new Date().toISOString();
        const board = tx
          .select({ id: storyboards.id })
          .from(storyboards)
          .where(
            and(
              eq(storyboards.projectId, projectId),
              isNull(storyboards.deletedAt),
            ),
          )
          .orderBy(storyboards.createdAt, storyboards.id)
          .get();
        const storyboardId = board?.id ?? randomUUID();
        if (!board)
          tx.insert(storyboards)
            .values({
              id: storyboardId,
              projectId,
              status: "draft",
              tone: "",
              createdAt: now,
              updatedAt: now,
            })
            .run();
        const existing = tx
          .select({
            id: scenes.id,
            position: scenes.orderIndex,
            photoId: scenePhotoAssets.photoAssetId,
          })
          .from(scenes)
          .leftJoin(
            scenePhotoAssets,
            and(
              eq(scenePhotoAssets.sceneId, scenes.id),
              eq(scenePhotoAssets.role, "primary"),
            ),
          )
          .where(
            and(
              eq(scenes.storyboardId, storyboardId),
              isNull(scenes.deletedAt),
            ),
          )
          .orderBy(scenes.orderIndex, scenes.id)
          .all();
        let position = (existing.at(-1)?.position ?? -1) + 1;
        const entries = candidates.map((photo) => {
          const match = existing.find((scene) => scene.photoId === photo.id);
          if (match) return { sceneId: match.id };
          const scene = createTemplateScene({
            id: randomUUID(),
            projectId,
            storyboardId,
            photoAssetId: photo.id,
            orderIndex: position++,
            createdAt: now,
            updatedAt: now,
          });
          tx.insert(scenes)
            .values({ ...scene, title: photo.name, legacyMotion: "" })
            .run();
          tx.insert(scenePhotoAssets)
            .values({
              sceneId: scene.id,
              photoAssetId: photo.id,
              role: "primary",
              orderIndex: 0,
              createdAt: now,
            })
            .run();
          return { sceneId: scene.id };
        });
        const treatment: FilmTreatment = {
          projectId,
          revision: 1,
          originalPhotoCut: true,
          title: project.name,
          recipe: "quiet-cinema",
          reducedMotion: true,
          backgroundMusic: false,
          sceneCaptions: Object.fromEntries(
            entries.map((s, index) => [
              s.sceneId,
              {
                ja:
                  candidates[index]!.noteUse === "caption"
                    ? (candidates[index]!.notes ?? "")
                    : "",
                en: "",
              },
            ]),
          ),
          chapters: [
            {
              id: randomUUID(),
              title: project.name,
              limitMs: null,
              scenes: entries.map((s) => ({ ...s, durationMs: 3000 })),
              durationMs: entries.length * 3000,
            },
          ],
        };
        tx.insert(filmTreatments)
          .values({
            projectId,
            revision: 1,
            document: JSON.stringify(treatment),
          })
          .run();
        return "created";
      },
      { behavior: "immediate" },
    );
  }
  async get(projectId: string): Promise<FilmTreatment | null> {
    const row = this.db
      .select()
      .from(filmTreatments)
      .where(eq(filmTreatments.projectId, projectId))
      .get();
    return row ? (JSON.parse(row.document) as FilmTreatment) : null;
  }
  async save(
    treatment: FilmTreatment,
    expectedRevision: number,
  ): Promise<boolean> {
    if (expectedRevision === 0) {
      return (
        this.db
          .insert(filmTreatments)
          .values({
            projectId: treatment.projectId,
            revision: treatment.revision,
            document: JSON.stringify(treatment),
          })
          .onConflictDoNothing()
          .run().changes === 1
      );
    }
    return (
      this.db
        .update(filmTreatments)
        .set({
          revision: treatment.revision,
          document: JSON.stringify(treatment),
        })
        .where(
          and(
            eq(filmTreatments.projectId, treatment.projectId),
            eq(filmTreatments.revision, expectedRevision),
          ),
        )
        .run().changes === 1
    );
  }
  async jobs(projectId: string): Promise<FilmJob[]> {
    return this.db
      .select({ document: filmJobs.document })
      .from(filmJobs)
      .where(eq(filmJobs.projectId, projectId))
      .orderBy(desc(filmJobs.createdAt))
      .all()
      .map((r) => JSON.parse(r.document) as FilmJob);
  }
  async saveJob(job: FilmJob, snapshot: string): Promise<void> {
    this.db
      .insert(filmJobs)
      .values({
        id: job.id,
        projectId: job.projectId,
        createdAt: job.createdAt,
        document: JSON.stringify(job),
        snapshot,
      })
      .onConflictDoUpdate({
        target: filmJobs.id,
        set: { document: JSON.stringify(job) },
      })
      .run();
  }
  attachSnapshot(id: string, snapshot: string): void {
    this.db.update(filmJobs).set({ snapshot }).where(eq(filmJobs.id, id)).run();
  }
  snapshot(id: string): string | null {
    return (
      this.db.select().from(filmJobs).where(eq(filmJobs.id, id)).get()
        ?.snapshot ?? null
    );
  }
  async failInterrupted(): Promise<void> {
    for (const row of this.db.select().from(filmJobs).all()) {
      const job = JSON.parse(row.document) as FilmJob;
      if (job.status === "running" || job.status === "queued")
        await this.saveJob(
          {
            ...job,
            status: "failed",
            error: "Rendering was interrupted. Render again to retry.",
          },
          row.snapshot,
        );
    }
  }
}
