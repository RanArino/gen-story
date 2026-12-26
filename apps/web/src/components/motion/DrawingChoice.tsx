import { useTranslations } from "next-intl";
import type { MotionPlanDto } from "@gen-story/shared";
import { apiUrl } from "../../lib/api-client";
import styles from "./Motion.module.css";

/** Drawing name → an existing picture that is used in place of a new one. */
export type ChosenDrawings = Record<string, string>;

/** For each photo: draw it, or use a picture that was already made from it. */
export function DrawingChoice({
  pieceId,
  drawings,
  legend,
  chosen,
  photoUrl,
  onChange,
}: {
  pieceId: string;
  drawings: MotionPlanDto["drawings"];
  legend: (drawing: MotionPlanDto["drawings"][number]) => string;
  chosen: ChosenDrawings;
  photoUrl: (id: string) => string | undefined;
  onChange: (chosen: ChosenDrawings) => void;
}) {
  const t = useTranslations("motion");
  return drawings.map((d) => {
    const { [d.name]: picked, ...others } = chosen;
    return (
      <fieldset key={d.name} className={styles.drawing}>
        <legend>{legend(d)}</legend>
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
            name={`${pieceId}-${d.name}`}
            checked={!picked}
            onChange={() => onChange(others)}
          />
          {t("drawNew")}
        </label>
        {d.existing.map((image) => (
          <label key={image.id} className={styles.option}>
            <input
              type="radio"
              name={`${pieceId}-${d.name}`}
              checked={picked === image.id}
              onChange={() => onChange({ ...chosen, [d.name]: image.id })}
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
    );
  });
}
