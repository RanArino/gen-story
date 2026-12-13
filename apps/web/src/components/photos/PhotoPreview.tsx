"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { PhotoAssetDto } from "@gen-story/shared";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveFirstCut } from "../../lib/api-client";
import { storageKeyToUrl } from "../../lib/image-url";
import styles from "./PhotosPage.module.css";

export function PhotoPreview({
  photos,
  onClose,
}: {
  photos: PhotoAssetDto[];
  onClose: () => void;
}) {
  const t = useTranslations("photos.preview");
  const common = useTranslations("common");
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [ended, setEnded] = useState(false);
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState(false);
  const [saveError, setSaveError] = useState("");
  const filmUrl = `/projects/${photos[0]!.projectId}/film`;
  async function save() {
    setSaving(true);
    setPlaying(false);
    setSaveError("");
    try {
      const result = await saveFirstCut(
        photos[0]!.projectId,
        photos.map((p) => p.id),
      );
      if (result.status === "existing") setExisting(true);
      else router.push(filmUrl);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : common("retry"));
    } finally {
      setSaving(false);
    }
  }
  const photo = photos[index]!;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (!playing || failed || loaded !== photo.id) return;
    const timer = window.setTimeout(() => {
      if (index + 1 < photos.length) setIndex(index + 1);
      else {
        setPlaying(false);
        setEnded(true);
      }
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [index, photo.id, loaded, playing, failed, photos.length]);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-label={t("title")}
      className={styles.preview}
    >
      <header>
        <strong>{t("title")}</strong>
        <button
          className="btn btn-secondary"
          onClick={() => dialog.current?.close()}
        >
          {common("close")}
        </button>
      </header>
      {failed ? (
        <p role="alert">{t("failed", { name: photo.name })}</p>
      ) : (
        <img
          key={photo.id}
          src={storageKeyToUrl(photo.storageKey)}
          alt={photo.name}
          onLoad={() => setLoaded(photo.id)}
          onError={() => setFailed(true)}
        />
      )}
      {photo.noteUse === "caption" && photo.notes && <p>{photo.notes}</p>}
      <footer>
        <span>
          {index + 1} / {photos.length}
        </span>
        {failed ? (
          <button
            className="btn btn-secondary"
            onClick={() => setFailed(false)}
          >
            {common("retry")}
          </button>
        ) : (
          <button
            className="btn btn-secondary"
            onClick={() => {
              if (ended) {
                setIndex(0);
                setEnded(false);
              }
              setPlaying(!playing);
            }}
          >
            {t(ended ? "replay" : playing ? "pause" : "resume")}
          </button>
        )}
        {existing ? (
          <Link href={filmUrl} className="btn btn-secondary">
            {t("openExisting")}
          </Link>
        ) : (
          <button
            type="button"
            disabled={saving}
            className="btn btn-primary"
            onClick={() => void save()}
          >
            {t("saveFilm")}
          </button>
        )}
      </footer>
      {existing && <p role="status">{t("existing")}</p>}
      {saveError && <p role="alert">{saveError}</p>}
    </dialog>
  );
}
