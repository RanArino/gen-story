"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GenerationRequestDto, SceneDto } from "@gen-story/shared";
import {
  cancelGenerationRequest,
  createGenerationRequest,
  listGenerationRequests,
  listScenes,
  listStoryboards,
  previewScenePrompt,
  retryGenerationRequest,
  type ComposedPromptPreview,
} from "../../lib/api-client";
import { AppShell } from "../AppShell";
import { ImageModelSelect, useImageModel } from "../common/ImageModelSelect";
import { ErrorAlert } from "../ErrorAlert";
import styles from "./GeneratePage.module.css";

type GenStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "canceled"
  | "none";

type SceneProgress = {
  scene: SceneDto;
  latestRequest: GenerationRequestDto | null;
  lastSuccessfulRequest: GenerationRequestDto | null;
  status: GenStatus;
};

function latestRequest(
  requests: GenerationRequestDto[],
): GenerationRequestDto | null {
  if (requests.length === 0) return null;
  return requests.reduce((latest, r) =>
    new Date(r.createdAt) > new Date(latest.createdAt) ? r : latest,
  );
}

function getStatus(req: GenerationRequestDto | null): GenStatus {
  if (!req) return "none";
  return req.status as GenStatus;
}

function isActive(status: GenStatus) {
  return status === "queued" || status === "running";
}

function isTerminal(status: GenStatus) {
  return status === "succeeded" || status === "failed" || status === "canceled";
}

function hasChangedPrompt(
  request: GenerationRequestDto | null,
  current: ComposedPromptPreview | undefined,
) {
  const saved = request?.inputJson;
  return (
    current != null &&
    typeof saved?.prompt === "string" &&
    (saved.prompt !== current.prompt ||
      (typeof saved.negativePrompt === "string" &&
        saved.negativePrompt !== current.negativePrompt))
  );
}

export function GeneratePage({ projectId }: { projectId: string }) {
  const t = useTranslations("generate");
  const tCommon = useTranslations("common");
  const [progress, setProgress] = useState<SceneProgress[]>([]);
  const [currentPrompts, setCurrentPrompts] = useState(
    new Map<string, ComposedPromptPreview>(),
  );
  const [stylePresetId, setStylePresetId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageModel, setImageModel] = useImageModel();
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  const pollAll = useCallback(
    async (scenes: SceneDto[]) => {
      const updated = await Promise.all(
        scenes.map(async (scene) => {
          const requests = await listGenerationRequests(scene.id);
          const req = latestRequest(requests);
          const lastSuccessfulRequest =
            requests.reduce<GenerationRequestDto | null>((last, request) => {
              if (request.status !== "succeeded") return last;
              return last == null ||
                (request.completedAt ?? request.createdAt) >
                  (last.completedAt ?? last.createdAt)
                ? request
                : last;
            }, null);
          return {
            scene,
            latestRequest: req,
            lastSuccessfulRequest,
            status: getStatus(req),
          };
        }),
      );
      setProgress(updated);
      const allDone = updated.every(
        (p) => isTerminal(p.status) || p.status === "none",
      );
      if (allDone) stopPolling();
      return updated;
    },
    [stopPolling],
  );

  const refreshAndPoll = useCallback(
    async (scenes: SceneDto[]) => {
      stopPolling();
      const updated = await pollAll(scenes);
      if (updated.some((p) => isActive(p.status))) {
        pollIntervalRef.current = setInterval(() => {
          pollAll(scenes).catch(() => stopPolling());
        }, 2000);
      }
      return updated;
    },
    [pollAll, stopPolling],
  );

  const loadAndPoll = useCallback(async () => {
    const storyboards = await listStoryboards(projectId);
    if (storyboards.length === 0) return;
    const sb = storyboards[0]!;
    setStylePresetId(sb.stylePresetId);
    const scenes = await listScenes(sb.id);
    if (scenes.length === 0) return;

    const initial = await refreshAndPoll(scenes);
    const prompts = await Promise.all(
      initial
        .filter(
          (p) => typeof p.lastSuccessfulRequest?.inputJson?.prompt === "string",
        )
        .map(
          async ({ scene }) =>
            [scene.id, await previewScenePrompt(scene.id)] as const,
        ),
    );
    setCurrentPrompts(new Map(prompts));
  }, [projectId, refreshAndPoll]);

  useEffect(() => {
    loadAndPoll()
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
    return stopPolling;
  }, [loadAndPoll, stopPolling]);

  async function startGeneration(scenesToQueue: SceneProgress[]) {
    setLaunching(true);
    setError(null);
    try {
      for (const { scene } of scenesToQueue) {
        try {
          await createGenerationRequest(scene.id, {
            sceneId: scene.id,
            storyboardId: scene.storyboardId,
            projectId: scene.projectId,
            model: imageModel,
          });
        } catch (e: unknown) {
          setError(e instanceof Error ? e.message : t("errors.start"));
        }
      }
      await refreshAndPoll(progress.map((p) => p.scene));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("errors.start"));
    } finally {
      setLaunching(false);
    }
  }

  async function retryScene(sceneProgress: SceneProgress) {
    if (!sceneProgress.latestRequest) return;
    setError(null);
    try {
      await retryGenerationRequest(sceneProgress.latestRequest.id);
      const scenes = progress.map((p) => p.scene);
      const updated = await pollAll(scenes);
      const hasActive = updated.some((p) => isActive(p.status));
      if (hasActive && !pollIntervalRef.current) {
        pollIntervalRef.current = setInterval(() => {
          pollAll(scenes).catch(() => stopPolling());
        }, 2000);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("errors.retry"));
    }
  }

  async function cancelScene(sceneProgress: SceneProgress) {
    if (!sceneProgress.latestRequest) return;
    setError(null);
    try {
      await cancelGenerationRequest(sceneProgress.latestRequest.id);
      const scenes = progress.map((p) => p.scene);
      await pollAll(scenes);
      setProgress((prev) =>
        prev.map((p) =>
          p.scene.id === sceneProgress.scene.id
            ? { ...p, status: "canceled" as GenStatus }
            : p,
        ),
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("errors.cancel"));
    }
  }

  const succeeded = progress.filter((p) => p.status === "succeeded").length;
  const failed = progress.filter((p) => p.status === "failed").length;
  const total = progress.length;
  const allDone =
    total > 0 &&
    progress.every((p) => isTerminal(p.status) || p.status === "none");
  const anyActive = progress.some((p) => isActive(p.status));
  const unstarted = progress.filter((p) => p.status === "none").length;
  const noneStarted = progress.every((p) => p.status === "none");
  const editedScenes = progress.filter(
    (p) =>
      !isActive(p.status) &&
      hasChangedPrompt(p.lastSuccessfulRequest, currentPrompts.get(p.scene.id)),
  );
  const editedSceneIds = new Set(editedScenes.map((p) => p.scene.id));

  if (loading) {
    return (
      <AppShell projectId={projectId}>
        <p style={{ color: "#8898aa" }}>{tCommon("loading")}</p>
      </AppShell>
    );
  }

  if (progress.length === 0) {
    return (
      <AppShell projectId={projectId}>
        <div className="screen-header">
          <h2>{t("title")}</h2>
        </div>
        <div className="card">
          <p>{t("noScenes")}</p>
          <Link
            href={`/projects/${projectId}/storyboard`}
            className="btn btn-primary"
            style={{ marginTop: 12 }}
          >
            {t("goToStoryboard")}
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell projectId={projectId}>
      <div className="screen-header">
        <h2>{t("title")}</h2>
        <p>{t("subtitle")}</p>
      </div>

      {error && <ErrorAlert message={error} />}

      {/* Progress summary */}
      <div className={`card ${styles.progressCard}`}>
        <div className={styles.progressHeader}>
          <div>
            <span className={styles.progressCount}>
              {t("progress.completed", { done: succeeded, total })}
            </span>
            {failed > 0 && (
              <span className={styles.failedCount}>
                {t("progress.failed", { count: failed })}
              </span>
            )}
          </div>
          {anyActive && (
            <div className={styles.spinner} title={t("progress.generating")} />
          )}
        </div>
        {total > 0 && (
          <div className={styles.progressBar}>
            <div
              className={styles.progressFill}
              style={{ width: `${(succeeded / total) * 100}%` }}
            />
          </div>
        )}
      </div>

      {/* Actions */}
      <div className={styles.actions}>
        <ImageModelSelect
          value={imageModel}
          onChange={setImageModel}
          disabled={launching}
          stylePresetId={stylePresetId}
        />
        {unstarted > 0 && (
          <button
            className="btn btn-primary"
            onClick={() =>
              startGeneration(progress.filter((p) => p.status === "none"))
            }
            disabled={launching}
          >
            {launching
              ? t("actions.starting")
              : noneStarted
                ? t("actions.start")
                : t("actions.startUnstarted")}
          </button>
        )}
        {failed > 0 && (
          <button
            className="btn btn-secondary"
            onClick={() =>
              startGeneration(
                progress.filter(
                  (p) => p.status === "failed" || p.status === "canceled",
                ),
              )
            }
            disabled={launching}
          >
            {launching ? t("actions.starting") : t("actions.retryFailed")}
          </button>
        )}
        {editedScenes.length > 0 && (
          <button
            className="btn btn-primary"
            onClick={() => startGeneration(editedScenes)}
            disabled={launching}
          >
            {launching
              ? t("actions.starting")
              : t("actions.regenerateEdited", { count: editedScenes.length })}
          </button>
        )}
        {allDone && succeeded > 0 && (
          <Link
            href={`/projects/${projectId}/review`}
            className="btn btn-primary"
          >
            {t("actions.reviewImages")}
          </Link>
        )}
      </div>

      {/* Per-scene list */}
      <div className={styles.sceneList}>
        {progress.map((p) => (
          <div key={p.scene.id} className={`card ${styles.sceneRow}`}>
            <div className={styles.sceneInfo}>
              <span className={styles.sceneName}>{p.scene.title}</span>
              {editedSceneIds.has(p.scene.id) && (
                <span className={styles.promptChanged}>
                  {t("row.promptChanged")}
                </span>
              )}
              {p.latestRequest?.errorMessage && (
                <span className={styles.errorReason}>
                  {p.latestRequest.errorMessage}
                </span>
              )}
            </div>
            <div className={styles.sceneRight}>
              <StatusBadge status={p.status} />
              {p.status === "failed" && (
                <button
                  className="btn btn-secondary"
                  style={{ fontSize: 12, padding: "4px 10px" }}
                  onClick={() => retryScene(p)}
                  disabled={launching}
                >
                  {t("row.retry")}
                </button>
              )}
              {(p.status === "queued" || p.status === "running") && (
                <button
                  className="btn btn-secondary"
                  style={{ fontSize: 12, padding: "4px 10px" }}
                  onClick={() => cancelScene(p)}
                >
                  {t("row.cancel")}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </AppShell>
  );
}

function StatusBadge({ status }: { status: GenStatus }) {
  const t = useTranslations("generate");
  return (
    <span className={`${styles.badge} ${styles[`badge_${status}`]}`}>
      {t(`status.${status}`)}
    </span>
  );
}
