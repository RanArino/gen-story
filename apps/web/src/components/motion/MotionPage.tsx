"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MotionStudioDto, PhotoAssetDto } from "@gen-story/shared";
import {
  createMotion,
  getMotionStudio,
  listPhotoAssets,
} from "../../lib/api-client";
import { AppShell } from "../AppShell";
import { ErrorAlert } from "../ErrorAlert";
import { MotionPiece } from "./MotionPiece";
import { MotionStarter, type MotionDraft } from "./MotionStarter";
import styles from "./Motion.module.css";

const POLL_MS = 3000;

export function MotionPage({ projectId }: { projectId: string }) {
  const t = useTranslations("motion");
  const [studio, setStudio] = useState<MotionStudioDto | null>(null);
  const [photos, setPhotos] = useState<PhotoAssetDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const worksRef = useRef<HTMLElement>(null);

  const refresh = useCallback(async () => {
    try {
      setStudio(await getMotionStudio(projectId));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [projectId]);

  useEffect(() => {
    void refresh();
    listPhotoAssets(projectId)
      .then(setPhotos)
      .catch((e: Error) => setError(e.message));
  }, [projectId, refresh]);

  const busy = studio?.pieces.some((p) => p.progress !== null) ?? false;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [busy, refresh]);

  /** Runs one action, then shows what the server has. */
  const act = async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      await refresh();
      return true;
    } catch (e) {
      await refresh();
      setError((e as Error).message);
      return false;
    }
  };
  const start = async (draft: MotionDraft) => {
    const started = await act(() => createMotion(projectId, draft));
    if (started) worksRef.current?.focus();
    return started;
  };

  return (
    <AppShell projectId={projectId}>
      <div className={styles.page}>
        <header className="screen-header">
          <h2>{t("title")}</h2>
          <p>{t("subtitle")}</p>
        </header>
        {error && <ErrorAlert message={error} onRetry={() => void refresh()} />}
        {!studio && !error && <p role="status">{t("loading")}</p>}
        {studio && !studio.ready && (
          <p className={styles.notice} role="note">
            {t("needsRuntime")}
          </p>
        )}
        {studio && studio.pieces.length > 0 && (
          <section
            ref={worksRef}
            tabIndex={-1}
            className={styles.section}
            aria-labelledby="motion-works"
          >
            <h3 id="motion-works">{t("works")}</h3>
            {studio.pieces.map((piece, i) => (
              <MotionPiece
                key={piece.id}
                projectId={projectId}
                piece={piece}
                source={studio.motions.find((m) => m.slug === piece.from)}
                photos={photos}
                open={i === 0}
                locked={busy || !studio.ready}
                act={act}
              />
            ))}
          </section>
        )}
        {studio && (
          <MotionStarter
            motions={studio.motions}
            characters={studio.characters}
            photos={photos}
            locked={busy || !studio.ready}
            busy={busy}
            onStart={start}
          />
        )}
      </div>
    </AppShell>
  );
}
