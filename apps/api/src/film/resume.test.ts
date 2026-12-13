import type { FilmJob, FilmTreatment } from "@gen-story/shared";
import { describe, expect, it } from "vitest";

import { resolveFilmResume } from "./resume";

const job = (over: Partial<FilmJob>): FilmJob => ({
  id: "job",
  projectId: "p",
  revision: 2,
  chapterId: null,
  fingerprint: "f",
  status: "succeeded",
  error: null,
  artifactKey: "k",
  artifactDigest: "d",
  runtimeMs: 1,
  createdAt: "2026-12-11T00:00:00.000Z",
  ...over,
});

function repo(treatment: { revision: number } | null, jobs: FilmJob[]) {
  return {
    get: async () => treatment as FilmTreatment | null,
    jobs: async () => jobs,
  };
}

describe("resolveFilmResume", () => {
  it("has nothing to resume without a saved film", async () => {
    expect(await resolveFilmResume(repo(null, []), "p")).toEqual({
      kind: "none",
    });
  });
  it("continues a saved cut that was never exported", async () => {
    expect(await resolveFilmResume(repo({ revision: 2 }, []), "p")).toEqual({
      kind: "edit",
    });
  });
  it("reports a running export, even for a chapter", async () => {
    const jobs = [job({ status: "running", chapterId: "c" })];
    expect(await resolveFilmResume(repo({ revision: 2 }, jobs), "p")).toEqual({
      kind: "rendering",
      jobId: "job",
    });
  });
  it("links the finished film of the current revision", async () => {
    const jobs = [job({ id: "done" })];
    expect(await resolveFilmResume(repo({ revision: 2 }, jobs), "p")).toEqual({
      kind: "watch",
      jobId: "done",
    });
  });
  it("sends back to editing when the film changed after its export", async () => {
    const jobs = [job({ revision: 1 })];
    expect(await resolveFilmResume(repo({ revision: 2 }, jobs), "p")).toEqual({
      kind: "edit",
    });
  });
  it("surfaces an interrupted or failed export", async () => {
    const jobs = [job({ id: "bad", status: "failed", artifactKey: null })];
    expect(await resolveFilmResume(repo({ revision: 2 }, jobs), "p")).toEqual({
      kind: "export_failed",
      jobId: "bad",
    });
  });
});
