import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import type { PersonFilmDto } from "@gen-story/shared";
import { apiUrl } from "../../lib/api-client";
import motion from "./Motion.module.css";
import styles from "./PersonCast.module.css";

type Cast = NonNullable<PersonFilmDto["cast"]>;
type Poses = NonNullable<Cast["poses"]>;
/** Walking shows the feet of its two drawings in turn; every other movement is one drawing. */
const MOVES = {
  stand: ["stand"],
  walk: ["walkA", "walkB"],
  lookUp: ["lookUp"],
  lookAside: ["lookAside"],
} as const satisfies Record<string, readonly (keyof Poses)[]>;
type Move = keyof typeof MOVES;
/** Must match the size of `.stage`. */
const STAGE = { width: 240, ground: 310, person: 270 };
/** Height of a person of whom only the feet are seen, as in the film. */
const NEAR = 900;

/** The person before the first page is drawn: the drawing sheet, and how they move. */
export function PersonCast({ cast, who }: { cast: Cast; who: string }) {
  const t = useTranslations("motion.person");
  const [move, setMove] = useState<Move>("stand");
  const group = useId();
  const { poses } = cast;
  return (
    <div className={styles.cast}>
      <img
        className={styles.sheet}
        src={apiUrl(cast.sheetUrl)}
        alt={t("sheet", { who })}
        width={1536}
        height={1024}
      />
      {poses && (
        <fieldset className={styles.moves}>
          <legend>{t("moves")}</legend>
          <div className={styles.stage} data-move={move}>
            {MOVES[move].map((name, i) => {
              const { url, width, height, x, y, tall } = poses[name];
              const scale = (move === "walk" ? NEAR : STAGE.person) / tall;
              return (
                <img
                  key={name}
                  src={apiUrl(url)}
                  alt={i === 0 ? t(`move.${move}`) : ""}
                  width={width}
                  height={height}
                  style={{
                    left: STAGE.width / 2 - x * scale,
                    top: STAGE.ground - y * scale,
                    width: width * scale,
                    height: height * scale,
                  }}
                />
              );
            })}
          </div>
          <div className={motion.parts}>
            {(Object.keys(MOVES) as Move[]).map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name={group}
                  checked={move === option}
                  onChange={() => setMove(option)}
                />
                {t(`move.${option}`)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
