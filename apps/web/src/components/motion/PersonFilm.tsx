import { useTranslations } from "next-intl";
import { useState } from "react";
import type { ImageCountDto, MotionPieceDto } from "@gen-story/shared";
import {
  approveMotion,
  controlMotion,
  reviseMotion,
} from "../../lib/api-client";
import { DrawingChoice, type ChosenDrawings } from "./DrawingChoice";
import motion from "./Motion.module.css";
import { PersonCast } from "./PersonCast";
import { PersonMessage, PersonPages, PersonTalk } from "./PersonStory";
import styles from "./PersonStory.module.css";

const both = (a: ImageCountDto, b: ImageCountDto): ImageCountDto => ({
  needed: a.needed + b.needed,
  max: a.max + b.max,
});

/** "2 new images, at most 3": every button that makes images says it. */
export function useImageCount() {
  const t = useTranslations("motion.person.images");
  return ({ needed, max }: ImageCountDto) =>
    t(needed === 0 ? "none" : max > needed ? "range" : "exact", {
      needed,
      max,
    });
}

/** A film with a person, from the story in words to changes after watching it. */
export function PersonFilm({
  projectId,
  piece,
  photoUrl,
  disabled,
  run,
}: {
  projectId: string;
  piece: MotionPieceDto;
  photoUrl: (id: string) => string | undefined;
  disabled: boolean;
  /** Runs one action and resolves to true when it was accepted. */
  run: (work: () => Promise<unknown>) => Promise<boolean>;
}) {
  const tm = useTranslations("motion");
  const t = useTranslations("motion.person");
  const count = useImageCount();
  const [chosen, setChosen] = useState<ChosenDrawings>({});
  const { story, cast, character, heardAs, seenAs, talk, pending, images } =
    piece.person!;
  if (!story) return null;

  const at = piece.progress ? null : piece.state;
  const say = (text: string) =>
    run(() => reviseMotion(projectId, piece.id, text));
  const go = () => void run(() => approveMotion(projectId, piece.id, chosen));
  const reused = Object.keys(chosen).length;
  const film = {
    needed: images.film.needed - reused,
    max: images.film.max - reused,
  };
  const drawings = piece.plan?.drawings ?? [];
  const choices = drawings.filter((d) => d.existing.length > 0);

  const heard = piece.videoUrl
    ? seenAs && { label: t("seenAs"), text: seenAs }
    : heardAs && { label: t("heardAs"), text: heardAs };
  const message = <PersonMessage story={story} heard={heard || null} />;
  const pages = (
    <PersonPages story={story} saved={character !== null} photoUrl={photoUrl} />
  );
  const folded = (
    <details className={styles.folded}>
      <summary>{t("pages")}</summary>
      {pages}
    </details>
  );
  const remarks = piece.remarks && (
    <p className={motion.hint}>{tm("remarks", { text: piece.remarks })}</p>
  );
  const change = pending && (
    <section className={styles.pending} aria-label={t("pending")}>
      <h4>{t("pending")}</h4>
      <blockquote>{pending.request}</blockquote>
      <p>{pending.reply}</p>
      <div className={motion.actions}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={disabled}
          onClick={go}
        >
          {t("applyPending", { images: count(both(images.cast, images.film)) })}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={disabled}
          onClick={() =>
            void run(() => controlMotion(projectId, piece.id, "decline"))
          }
        >
          {t("declinePending")}
        </button>
      </div>
    </section>
  );

  if (at === "planned")
    return (
      <>
        {message}
        {pages}
        <PersonTalk
          talk={talk}
          label={t("answer")}
          placeholder={t("answerPlaceholder")}
          button={t("sendAnswer")}
          disabled={disabled}
          onSay={say}
        />
        {choices.length > 0 && (
          <p className={motion.hint}>{t("existingHint")}</p>
        )}
        <DrawingChoice
          pieceId={piece.id}
          drawings={choices}
          legend={(d) => t("place", { number: drawings.indexOf(d) + 1 })}
          chosen={chosen}
          photoUrl={photoUrl}
          onChange={setChosen}
        />
        <div className={motion.actions}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={disabled}
            onClick={go}
          >
            {images.cast.needed > 0
              ? t("approveStory", { images: count(images.cast) })
              : t("approveFilm", { images: count(film) })}
          </button>
          <span className={motion.hint}>
            {images.cast.needed > 0
              ? t("approveStoryHint", { images: count(film) })
              : tm("approveHint")}
          </span>
        </div>
      </>
    );
  if (at === "cast" && cast)
    return (
      <>
        <PersonCast cast={cast} who={story.who} />
        {remarks}
        {change || (
          <div className={motion.actions}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={disabled}
              onClick={go}
            >
              {t("approveCast", { images: count(film) })}
            </button>
            <span className={motion.hint}>{t("approveCastHint")}</span>
          </div>
        )}
        <PersonTalk
          talk={[]}
          label={t("redraw")}
          placeholder={t("redrawPlaceholder")}
          button={t("sendRedraw", { images: count(images.redraw) })}
          disabled={disabled}
          onSay={say}
        />
        {message}
        {folded}
      </>
    );
  if (at === "ready")
    return (
      <>
        {message}
        {remarks}
        {change}
        <PersonTalk
          talk={talk}
          label={t("change")}
          placeholder={t("changePlaceholder")}
          hint={t("changeHint")}
          button={t("sendAnswer")}
          disabled={disabled}
          onSay={say}
        />
        {folded}
      </>
    );
  return (
    <>
      {message}
      {piece.videoUrl ? folded : pages}
    </>
  );
}
