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
import { DrawingChoice, type ChosenDrawings } from "./DrawingChoice";
import { MotionFilm } from "./MotionFilm";
import { PersonFilm, useImageCount } from "./PersonFilm";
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
  const [existing, setExisting] = useState<ChosenDrawings>({});
  const removeRef = useRef<HTMLDialogElement>(null);
  const { plan, progress, song } = piece;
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
  const imageCount = useImageCount();
  const stateText = (state: MotionPieceDto["state"]) =>
    piece.person && (state === "planning" || state === "planned")
      ? t(`person.state.${state}`)
      : t(`state.${state}`);
  /** What continuing a stopped film with a person may draw. */
  const left = piece.person?.images;
  const more = left && {
    needed: left.cast.needed + left.film.needed,
    max: left.cast.max + left.film.max,
  };

  return (
    <details className={styles.piece} open={open || progress !== null}>
      <summary>
        <strong>{title}</strong>
        <span className={styles.badge} data-state={piece.state}>
          {stateText(piece.state)}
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
          {song && !plan?.song && (
            <p className={styles.hint}>
              {t("song.asked", { name: song.asked })}
            </p>
          )}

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
            <PersonFilm
              // A new story may need other pictures, so earlier choices are dropped.
              key={piece.state}
              projectId={projectId}
              piece={piece}
              photoUrl={photoUrl}
              disabled={off}
              run={run}
            />
          )}

          {plan && !piece.person && (
            <dl className={styles.plan}>
              {song && plan.song && (
                <div>
                  <dt>{t("song.title")}</dt>
                  <dd>
                    {t("song.found", {
                      title: song.title ?? song.asked,
                      artist: song.artist ?? "",
                    })}
                    {song.bpm !== null && (
                      <span className={styles.tempo}>
                        {t("song.tempo", { bpm: Math.round(song.bpm) })}
                      </span>
                    )}
                    <br />
                    {plan.song}
                  </dd>
                </div>
              )}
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
              <DrawingChoice
                pieceId={piece.id}
                drawings={plan.drawings}
                legend={(d) =>
                  t("drawing", { number: plan.drawings.indexOf(d) + 1 })
                }
                chosen={existing}
                photoUrl={photoUrl}
                onChange={setExisting}
              />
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
                        song: song?.asked ?? "",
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
                  ? song && !song.title
                    ? t("song.failed", { name: song.asked })
                    : t("failed", {
                        step: piece.failedAt ? stateText(piece.failedAt) : "",
                      })
                  : t(piece.person ? "person.changeFailed" : "changeFailed")}
              </p>
              <details>
                <summary>{t("reason")}</summary>
                <p>{piece.error}</p>
              </details>
            </div>
          )}

          {piece.state === "ready" && !progress && !piece.person && (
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
              {song && <p className={styles.hint}>{t("song.posting")}</p>}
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
                  {more?.needed
                    ? t("person.continue", { images: imageCount(more) })
                    : t("continue")}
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
            inBars={Boolean(song?.bpm)}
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
