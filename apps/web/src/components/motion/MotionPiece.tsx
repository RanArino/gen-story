"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import type {
  MotionPieceDto,
  PhotoAssetDto,
  SavedMotionDto,
} from "@gen-story/shared";
import {
  adjustMotion,
  apiUrl,
  approveMotion,
  controlMotion,
  createMotion,
  deleteMotion,
  reviseMotion,
} from "../../lib/api-client";
import { storageKeyToUrl } from "../../lib/image-url";
import { MotionFilm } from "./MotionFilm";
import { PersonStory } from "./PersonStory";
import styles from "./Motion.module.css";

const STEPS = {
  place: ["planning", "drawing", "composing", "rendering"],
  person: ["planning", "casting", "drawing", "composing", "rendering"],
} as const;

export function MotionPiece({
  projectId,
  piece,
  source,
  photos,
  open,
  locked,
  act,
}: {
  projectId: string;
  piece: MotionPieceDto;
  source: SavedMotionDto | undefined;
  photos: PhotoAssetDto[];
  open: boolean;
  locked: boolean;
  act: (work: () => Promise<unknown>) => Promise<boolean>;
}) {
  const t = useTranslations("motion");
  const [sending, setSending] = useState(false);
  const [change, setChange] = useState("");
  const [existing, setExisting] = useState<Record<string, string>>({});
  const removeRef = useRef<HTMLDialogElement>(null);
  const { plan, progress } = piece;
  const off = locked || sending;

  const run = async (work: () => Promise<unknown>) => {
    setSending(true);
    const done = await act(work);
    setSending(false);
    return done;
  };
  const photoUrl = (id: string) => {
    const photo = photos.find((p) => p.id === id);
    return photo && storageKeyToUrl(photo.storageKey);
  };
  const newImages =
    plan?.drawings.filter((d) => !d.imageUrl && !existing[d.name]).length ?? 0;
  const title = plan?.title ?? t("untitled");

  return (
    <details className={styles.piece} open={open || progress !== null}>
      <summary>
        <strong>{title}</strong>
        <span className={styles.badge} data-state={piece.state}>
          {piece.person &&
          (piece.state === "planning" || piece.state === "planned")
            ? t(`person.state.${piece.state}`)
            : t(`state.${piece.state}`)}
        </span>
        <small>
          {piece.person
            ? t("mode.person")
            : piece.start === "new"
              ? t("startNew")
              : t(`madeBy.${piece.start}`, {
                  title: source?.title ?? piece.from ?? "",
                })}
        </small>
      </summary>

      <div
        className={styles.pieceBody}
        // The pages of the story show the photos already.
        data-single={Boolean(piece.person?.story && !piece.videoUrl)}
      >
        {piece.videoUrl ? (
          <video
            key={piece.videoUrl}
            className={styles.film}
            controls
            playsInline
            preload={open ? "metadata" : "none"}
            width={360}
            height={480}
            poster={piece.posterUrl ? apiUrl(piece.posterUrl) : undefined}
            src={apiUrl(piece.videoUrl)}
            aria-label={title}
          />
        ) : piece.person?.story ? null : (
          <div className={styles.sourcePhotos}>
            {piece.photoIds.map((id) => (
              <img
                key={id}
                src={photoUrl(id)}
                alt={photos.find((p) => p.id === id)?.name ?? ""}
                width={120}
                height={160}
              />
            ))}
          </div>
        )}

        <div className={styles.details}>
          {piece.line && <blockquote>{piece.line}</blockquote>}

          {progress && (
            <div className={styles.progress} role="status">
              {piece.request && <blockquote>{piece.request}</blockquote>}
              <ol>
                {STEPS[piece.mode].map((step) => (
                  <li
                    key={step}
                    aria-current={piece.state === step ? "step" : undefined}
                  >
                    {t(piece.person ? `person.step.${step}` : `step.${step}`)}
                  </li>
                ))}
              </ol>
              <progress max={1} value={progress.done ?? undefined}>
                {t(`working.${progress.step}`)}
              </progress>
              <p>
                {piece.stopping ? t("stopping") : t(`working.${progress.step}`)}
              </p>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={piece.stopping}
                onClick={() =>
                  void act(() => controlMotion(projectId, piece.id, "cancel"))
                }
              >
                {t("stop")}
              </button>
            </div>
          )}

          {piece.person && (
            <PersonStory
              piece={piece}
              photoUrl={photoUrl}
              disabled={off}
              onSay={(text) =>
                run(() => reviseMotion(projectId, piece.id, text))
              }
            />
          )}

          {plan && !piece.person && (
            <dl className={styles.plan}>
              {(["feeling", "style", "motion", "sound"] as const).map((key) => (
                <div key={key}>
                  <dt>{t(`plan.${key}`)}</dt>
                  <dd>{plan[key]}</dd>
                </div>
              ))}
            </dl>
          )}

          {piece.state === "planned" && plan && !piece.person && (
            <>
              {plan.drawings.map((d, i) => (
                <fieldset key={d.name} className={styles.drawing}>
                  <legend>{t("drawing", { number: i + 1 })}</legend>
                  {d.anchor && (
                    <p className={styles.intent}>
                      <strong>{t("film.anchor")}</strong> {d.anchor}
                      <br />
                      <strong>{t("film.variation")}</strong> {d.variation}
                    </p>
                  )}
                  <img
                    src={photoUrl(d.photoId)}
                    alt={t("fromPhoto")}
                    width={72}
                    height={96}
                  />
                  <label className={styles.option}>
                    <input
                      type="radio"
                      name={`${piece.id}-${d.name}`}
                      checked={!existing[d.name]}
                      onChange={() =>
                        setExisting(({ [d.name]: _, ...rest }) => rest)
                      }
                    />
                    {t("drawNew")}
                  </label>
                  {d.existing.map((image) => (
                    <label key={image.id} className={styles.option}>
                      <input
                        type="radio"
                        name={`${piece.id}-${d.name}`}
                        checked={existing[d.name] === image.id}
                        onChange={() =>
                          setExisting((e) => ({ ...e, [d.name]: image.id }))
                        }
                      />
                      <img
                        src={apiUrl(image.imageUrl)}
                        alt={t("useExisting")}
                        width={72}
                        height={96}
                      />
                    </label>
                  ))}
                </fieldset>
              ))}
              <div className={styles.actions}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={off}
                  onClick={() =>
                    void run(() => approveMotion(projectId, piece.id, existing))
                  }
                >
                  {t("approve", { count: newImages })}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={off}
                  onClick={() =>
                    void run(async () => {
                      await createMotion(projectId, {
                        mode: "place",
                        start: piece.start,
                        from: piece.from,
                        photoIds: piece.photoIds,
                        line: piece.line,
                        realPhotos: piece.realPhotos,
                      });
                      await deleteMotion(projectId, piece.id);
                    })
                  }
                >
                  {t("anotherPlan")}
                </button>
              </div>
              <p className={styles.hint}>{t("approveHint")}</p>
            </>
          )}

          {piece.error && !progress && (
            <div className={styles.failure} role="alert">
              <p>
                {piece.state === "failed"
                  ? t("failed", {
                      step: piece.failedAt ? t(`state.${piece.failedAt}`) : "",
                    })
                  : t(piece.person ? "person.changeFailed" : "changeFailed")}
              </p>
              <details>
                <summary>{t("reason")}</summary>
                <p>{piece.error}</p>
              </details>
            </div>
          )}

          {piece.state === "ready" && !progress && (
            <>
              {piece.remarks && (
                <p className={styles.hint}>
                  {t("remarks", { text: piece.remarks })}
                </p>
              )}
              <form
                className={styles.line}
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(() =>
                    reviseMotion(projectId, piece.id, change),
                  ).then((done) => done && setChange(""));
                }}
              >
                <label>
                  {t("change")}
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={change}
                    placeholder={t("changePlaceholder")}
                    onChange={(e) => setChange(e.target.value)}
                  />
                </label>
                <button
                  type="submit"
                  className="btn btn-secondary"
                  disabled={off || !change.trim()}
                >
                  {t("applyChange")}
                </button>
              </form>
            </>
          )}

          {!progress && (
            <div className={styles.actions}>
              {piece.canSave && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={sending}
                  onClick={() =>
                    void run(() => controlMotion(projectId, piece.id, "save"))
                  }
                >
                  {t("save")}
                </button>
              )}
              {piece.savedAs && (
                <span className={styles.saved}>{t("saved")}</span>
              )}
              {piece.state === "failed" && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={off}
                  onClick={() =>
                    void run(() => controlMotion(projectId, piece.id, "retry"))
                  }
                >
                  {t("continue")}
                </button>
              )}
              {piece.videoUrl && (
                <a
                  className="btn btn-secondary"
                  href={apiUrl(`${piece.videoUrl}&download=1`)}
                >
                  {t("download")}
                </a>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                disabled={sending}
                onClick={() => removeRef.current?.showModal()}
              >
                {t("delete")}
              </button>
            </div>
          )}
          {piece.imagesMade > 0 && (
            <p className={styles.hint}>
              {t("imagesMade", { count: piece.imagesMade })}
            </p>
          )}
        </div>
        {piece.film && !progress && (
          <MotionFilm
            key={`film ${piece.videoUrl}`}
            film={piece.film}
            disabled={off}
            onApply={(change) =>
              void run(() => adjustMotion(projectId, piece.id, change))
            }
          />
        )}
      </div>

      <dialog
        ref={removeRef}
        className={styles.dialog}
        aria-labelledby={`remove-${piece.id}`}
      >
        <h3 id={`remove-${piece.id}`}>{t("deleteTitle", { title })}</h3>
        <p>{t(piece.savedAs ? "deleteSavedText" : "deleteText")}</p>
        <form method="dialog" className={styles.actions}>
          <button className="btn btn-secondary" autoFocus>
            {t("keep")}
          </button>
          <button
            className="btn btn-danger"
            onClick={() => void run(() => deleteMotion(projectId, piece.id))}
          >
            {t("delete")}
          </button>
        </form>
      </dialog>
    </details>
  );
}
