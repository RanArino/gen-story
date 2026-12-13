"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type {
  GeneratedImageDto,
  PhotoAssetDto,
  SceneDto,
} from "@gen-story/shared";
import { exportStoryPanel } from "../../lib/api-client";
import { storageKeyToUrl } from "../../lib/image-url";
import styles from "./StoryPanelExport.module.css";

type PanelScene = {
  scene: SceneDto;
  generatedImages: GeneratedImageDto[];
  primaryPhoto: PhotoAssetDto | null;
};

/** The image the panel uses: the adopted illustration, else the source photo. */
function panelImageKey(review: PanelScene): string | null {
  const adopted = review.generatedImages.find(
    (image) => image.id === review.scene.adoptedGeneratedImageId,
  );
  return adopted?.storageKey ?? review.primaryPhoto?.storageKey ?? null;
}

export function StoryPanelExport({
  storyboardId,
  reviews,
  onError,
}: {
  storyboardId: string;
  reviews: PanelScene[];
  onError: (message: string) => void;
}) {
  const t = useTranslations("review.storyPanel");
  const eligible = reviews.filter((r) => panelImageKey(r) != null);
  const [picked, setPicked] = useState<string[]>([]);
  const [captions, setCaptions] = useState(true);
  const [busy, setBusy] = useState(false);

  // Start from the first, middle and last scene; keep the creator's choice
  // while it is still valid after a reload of the scenes.
  const eligibleKey = eligible.map((r) => r.scene.id).join("|");
  useEffect(() => {
    const ids = eligibleKey === "" ? [] : eligibleKey.split("|");
    setPicked((current) => {
      if (current.length === 3 && current.every((id) => ids.includes(id)))
        return current;
      if (ids.length < 3) return [];
      return [ids[0]!, ids[Math.floor((ids.length - 1) / 2)]!, ids.at(-1)!];
    });
  }, [eligibleKey]);

  if (eligible.length < 3) {
    return (
      <section className={styles.panel} aria-labelledby="story-panel-title">
        <h3 id="story-panel-title">{t("title")}</h3>
        <p className={styles.hint}>{t("needThree")}</p>
      </section>
    );
  }

  const distinct = new Set(picked).size === 3;

  async function download() {
    setBusy(true);
    try {
      const blob = await exportStoryPanel(storyboardId, picked, captions);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "story-panel.png";
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      onError(e instanceof Error ? e.message : t("failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="story-panel-title">
      <h3 id="story-panel-title">{t("title")}</h3>
      <p className={styles.hint}>{t("hint")}</p>
      <div className={styles.slots}>
        {[0, 1, 2].map((slot) => {
          const chosen = eligible.find((r) => r.scene.id === picked[slot]);
          const key = chosen ? panelImageKey(chosen) : null;
          return (
            <div key={slot} className={styles.slot}>
              <label>
                {t("panelLabel", { n: slot + 1 })}
                <select
                  value={picked[slot] ?? ""}
                  onChange={(event) =>
                    setPicked((current) =>
                      current.map((id, i) =>
                        i === slot ? event.target.value : id,
                      ),
                    )
                  }
                >
                  {eligible.map((r) => (
                    <option key={r.scene.id} value={r.scene.id}>
                      {r.scene.orderIndex + 1}. {r.scene.title}
                    </option>
                  ))}
                </select>
              </label>
              {key && (
                <img
                  className={styles.thumb}
                  style={{ aspectRatio: captions ? "984 / 456" : "984 / 576" }}
                  src={storageKeyToUrl(key)}
                  alt={chosen?.scene.title ?? ""}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className={styles.actions}>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={captions}
            onChange={(event) => setCaptions(event.target.checked)}
          />
          {t("captions")}
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !distinct}
          onClick={download}
        >
          {busy ? t("rendering") : t("download")}
        </button>
        {!distinct && <span className={styles.hint}>{t("distinct")}</span>}
      </div>
    </section>
  );
}
