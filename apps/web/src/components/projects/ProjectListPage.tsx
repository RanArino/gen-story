"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import type { FilmResumeDto, ProjectDto } from "@gen-story/shared";
import {
  deleteProject,
  filmArtifactUrl,
  listFilmResume,
  listProjects,
  restoreProject,
} from "../../lib/api-client";
import { AppShell } from "../AppShell";
import { ErrorAlert } from "../ErrorAlert";
import styles from "./ProjectListPage.module.css";

function ResumeActions({
  projectId,
  resume,
}: {
  projectId: string;
  resume: FilmResumeDto;
}) {
  const t = useTranslations("projects.resume");
  if (resume.kind === "none") return null;
  if (resume.kind === "watch")
    return (
      <div className={styles.resume}>
        <a
          className="btn btn-primary"
          href={filmArtifactUrl(projectId, resume.jobId)}
          target="_blank"
          rel="noreferrer"
        >
          {t("watch")}
        </a>
        <a
          className="btn btn-secondary"
          href={filmArtifactUrl(projectId, resume.jobId, true)}
        >
          {t("download")}
        </a>
      </div>
    );
  return (
    <div className={styles.resume}>
      <Link
        href={`/projects/${projectId}/film${"jobId" in resume ? "?job=" + encodeURIComponent(resume.jobId) : ""}`}
        className="btn btn-secondary"
      >
        {t(resume.kind)}
      </Link>
    </div>
  );
}

export function ProjectListPage() {
  const t = useTranslations("projects");
  const tCommon = useTranslations("common");
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resume, setResume] = useState<Record<string, FilmResumeDto>>({});

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    // Resume actions are an enhancement; the list works without them.
    listFilmResume()
      .then(setResume)
      .catch(() => setResume({}));
    listProjects(true)
      .then(setProjects)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleDelete(projectId: string) {
    try {
      await deleteProject(projectId);
      load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("deleteFailed"));
    }
  }

  async function handleRestore(projectId: string) {
    try {
      await restoreProject(projectId);
      load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("restoreFailed"));
    }
  }

  const activeProjects = projects.filter((p) => p.deletedAt === null);
  const deletedProjects = projects.filter((p) => p.deletedAt !== null);

  return (
    <AppShell>
      <div className="screen-header">
        <h2>{t("title")}</h2>
        <p>{t("subtitle")}</p>
      </div>

      <div className={styles.toolbar}>
        <Link href="/projects/new" className="btn btn-primary">
          {t("newProject")}
        </Link>
      </div>

      {loading && <p className={styles.hint}>{tCommon("loading")}</p>}
      {error && <ErrorAlert message={error} onRetry={load} />}

      {!loading &&
        activeProjects.length === 0 &&
        deletedProjects.length === 0 && (
          <div className={`card ${styles.empty}`}>
            <p>{t("emptyTitle")}</p>
            <Link href="/projects/new" className="btn btn-primary">
              {t("newProject")}
            </Link>
          </div>
        )}

      <div className={styles.grid}>
        {activeProjects.map((p) => (
          <div key={p.id} className={`card ${styles.projectCard}`}>
            <Link href={`/projects/${p.id}/photos`} className={styles.cardLink}>
              <div className={styles.cardHeader}>
                <h3>{p.name}</h3>
                <span
                  className={`${styles.badge} ${styles[`status_${p.status}`] ?? styles.badge}`}
                >
                  {p.status}
                </span>
              </div>
              <p className={styles.meta}>
                {t("updated", {
                  date: new Date(p.updatedAt).toLocaleDateString(),
                })}
              </p>
            </Link>
            <ResumeActions
              projectId={p.id}
              resume={resume[p.id] ?? { kind: "none" }}
            />
            <button
              className={styles.deleteBtn}
              onClick={() => handleDelete(p.id)}
              title={t("deleteTitle")}
            >
              {t("delete")}
            </button>
          </div>
        ))}
      </div>

      {deletedProjects.length > 0 && (
        <section className={styles.deletedSection}>
          <h3 className={styles.deletedTitle}>{t("deletedSectionTitle")}</h3>
          <p className={styles.deletedHint}>{t("deletedSectionHint")}</p>
          <div className={styles.grid}>
            {deletedProjects.map((p) => (
              <div
                key={p.id}
                className={`card ${styles.projectCard} ${styles.projectCardDeleted}`}
              >
                <div className={styles.cardHeader}>
                  <h3>{p.name}</h3>
                </div>
                <p className={styles.meta}>
                  {t("deletedAt", {
                    date: new Date(p.deletedAt!).toLocaleDateString(),
                  })}
                </p>
                <button
                  className="btn btn-secondary"
                  style={{ fontSize: 12, padding: "4px 10px", marginTop: 4 }}
                  onClick={() => handleRestore(p.id)}
                >
                  {t("restore")}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </AppShell>
  );
}
