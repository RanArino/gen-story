import type { FilmResumeDto } from "@gen-story/shared";
import type { SqliteFilmRepository } from "./repository";

/**
 * Where a creator should land from Projects: the film in progress, the
 * finished film, a failed export, or the saved cut. Reads saved rows only,
 * so it never starts a render job or calls a provider.
 */
export async function resolveFilmResume(
  repository: Pick<SqliteFilmRepository, "get" | "jobs">,
  projectId: string,
): Promise<FilmResumeDto> {
  const treatment = await repository.get(projectId);
  if (!treatment) return { kind: "none" };
  const jobs = await repository.jobs(projectId); // newest first
  const running = jobs.filter(
    (j) => j.status === "queued" || j.status === "running",
  );
  const active = running.find((j) => !j.chapterId) ?? running[0];
  if (active) return { kind: "rendering", jobId: active.id };
  const latest = jobs.find((j) => j.chapterId === null);
  if (latest && latest.revision === treatment.revision) {
    if (latest.status === "succeeded" && latest.artifactKey)
      return { kind: "watch", jobId: latest.id };
    if (latest.status === "failed")
      return { kind: "export_failed", jobId: latest.id };
  }
  const interrupted = jobs[0];
  if (
    interrupted?.status === "failed" &&
    interrupted.revision === treatment.revision
  )
    return { kind: "export_failed", jobId: interrupted.id };
  return { kind: "edit" };
}
