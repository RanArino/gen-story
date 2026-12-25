import { useTranslations } from "next-intl";
import { useId } from "react";
import type { MotionRealPhotosDto } from "@gen-story/shared";
import styles from "./Motion.module.css";

/** Whether the film stays drawn or shows the real photos. */
export function RealPhotosChoice({
  legend,
  value,
  once = false,
  onChange,
}: {
  legend: string;
  value: MotionRealPhotosDto;
  /** The motion plays only once, so "last" and "each" are the same. */
  once?: boolean;
  onChange: (value: MotionRealPhotosDto) => void;
}) {
  const t = useTranslations("motion.realPhotos");
  const name = useId();
  const options = once
    ? (["none", "last"] as const)
    : (["none", "last", "each"] as const);
  const chosen = once && value === "each" ? "last" : value;
  return (
    <fieldset className={styles.realPhotos}>
      <legend>{legend}</legend>
      <div className={styles.parts}>
        {options.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name={name}
              checked={chosen === option}
              onChange={() => onChange(option)}
            />
            {t(once && option === "last" ? "once" : option)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
