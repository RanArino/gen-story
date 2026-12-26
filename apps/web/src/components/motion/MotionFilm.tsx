"use client";

import { useTranslations } from "next-intl";
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import type { MotionAdjustDto, MotionFilmDto } from "@gen-story/shared";
import { apiUrl } from "../../lib/api-client";
import styles from "./Motion.module.css";
import { RealPhotosChoice } from "./RealPhotosChoice";

export type FilmAdjustment = {
  settings: MotionFilmDto["settings"];
  scenes: MotionAdjustDto[];
};
type Point = [x: number, y: number];
const KEYS: Record<string, Point> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** Must match the range the server accepts. */
const RANGE = { strength: [0, 2], length: [0.6, 1.6] } as const;
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** What the AI decided for the whole film and for each photo, with small manual changes. */
export function MotionFilm({
  film,
  inBars,
  disabled,
  onApply,
}: {
  film: MotionFilmDto;
  /** Every photo takes whole bars of a song, as long as its length is left alone. */
  inBars: boolean;
  disabled: boolean;
  onApply: (change: FilmAdjustment) => void;
}) {
  const t = useTranslations("motion.film");
  const [settings, setSettings] = useState(film.settings);
  const [adjusts, setAdjusts] = useState(film.scenes.map((s) => s.adjust));
  const change = (i: number, next: Partial<MotionAdjustDto>) =>
    setAdjusts((all) => all.map((a, n) => (n === i ? { ...a, ...next } : a)));

  const secondsOf = (i: number) =>
    film.scenes[i]!.seconds * settings.length * adjusts[i]!.length;
  const total = film.scenes.reduce((sum, _, i) => sum + secondsOf(i), 0);
  const wholeChanged =
    settings.strength !== film.settings.strength ||
    settings.length !== film.settings.length;
  /** The picture photo `i` ends on, which is also what the next one begins with. */
  const endChanged = (i: number) =>
    [settings, film.settings]
      .map(
        ({ realPhotos }) =>
          realPhotos === "each" ||
          (realPhotos === "last" && i === film.scenes.length - 1),
      )
      .reduce((now, before) => now !== before);
  const changed = film.scenes.filter(
    (s, i) =>
      wholeChanged ||
      !same(adjusts[i], s.adjust) ||
      endChanged(i) ||
      (i > 0 && endChanged(i - 1)),
  ).length;

  const sliders = (
    value: { strength: number; length: number },
    seconds: number,
    set: (next: Partial<{ strength: number; length: number }>) => void,
  ) => (
    <>
      <label className={styles.slider}>
        {t("strength")}
        <span>{Math.round(value.strength * 100)}%</span>
        <input
          type="range"
          min={RANGE.strength[0]}
          max={RANGE.strength[1]}
          step={0.1}
          value={value.strength}
          onChange={(e) => set({ strength: Number(e.target.value) })}
        />
      </label>
      <label className={styles.slider}>
        {t("length")}
        <span>{t("seconds", { value: seconds.toFixed(1) })}</span>
        <input
          type="range"
          min={RANGE.length[0]}
          max={RANGE.length[1]}
          step={0.05}
          value={value.length}
          onChange={(e) => set({ length: Number(e.target.value) })}
        />
      </label>
    </>
  );

  return (
    <form
      className={styles.adjust}
      onSubmit={(e) => {
        e.preventDefault();
        onApply({ settings, scenes: adjusts });
      }}
    >
      <fieldset className={styles.whole}>
        <legend>{t("whole")}</legend>
        <p className={styles.hint}>{t("wholeHint")}</p>
        {inBars && <p className={styles.hint}>{t("inBars")}</p>}
        {sliders(settings, total, (next) =>
          setSettings((s) => ({ ...s, ...next })),
        )}
        <RealPhotosChoice
          legend={t("realPhotos")}
          value={settings.realPhotos}
          onChange={(realPhotos) => setSettings((s) => ({ ...s, realPhotos }))}
        />
      </fieldset>

      <h4>{t("perPhoto")}</h4>
      <p className={styles.hint}>{t("perPhotoHint")}</p>
      <ol className={styles.scenes}>
        {film.scenes.map((scene, i) => {
          const adjust = adjusts[i]!;
          const untouched = same(adjust, {
            ...{ strength: 1, length: 1, focus: null, off: [] },
          });
          return (
            <li key={scene.photoId}>
              <fieldset>
                <legend>{t("photo", { number: i + 1 })}</legend>
                <FocusPicker
                  film={film}
                  imageUrl={scene.imageUrl}
                  value={adjust.focus ?? scene.focus}
                  onChange={(focus) => change(i, { focus })}
                />
                <div className={styles.sceneText}>
                  <p>
                    <strong>{t("anchor")}</strong>{" "}
                    {adjust.focus ? t("moved") : scene.anchor}
                  </p>
                  <p>
                    <strong>{t("variation")}</strong> {scene.variation}
                  </p>
                  {scene.parts.length > 0 && (
                    <div
                      role="group"
                      aria-label={t("parts")}
                      className={styles.parts}
                    >
                      {scene.parts.map((part) => (
                        <label key={part.name}>
                          <input
                            type="checkbox"
                            checked={!adjust.off.includes(part.name)}
                            onChange={(e) =>
                              change(i, {
                                off: e.target.checked
                                  ? adjust.off.filter((n) => n !== part.name)
                                  : [...adjust.off, part.name],
                              })
                            }
                          />
                          {part.label}
                        </label>
                      ))}
                    </div>
                  )}
                  {sliders(adjust, secondsOf(i), (next) => change(i, next))}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={untouched}
                    onClick={() =>
                      change(i, {
                        strength: 1,
                        length: 1,
                        focus: null,
                        off: [],
                      })
                    }
                  >
                    {t("reset")}
                  </button>
                </div>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <div className={styles.actions}>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={disabled || changed === 0}
        >
          {t("apply", { count: changed })}
        </button>
        <span className={styles.hint}>{t("applyHint")}</span>
      </div>
    </form>
  );
}

/** The point the motion works from: drag it, click a new place, or use the arrow keys. */
function FocusPicker({
  film: { width, height },
  imageUrl,
  value: [x, y],
  onChange,
}: {
  film: MotionFilmDto;
  imageUrl: string | null;
  value: Point;
  onChange: (point: Point) => void;
}) {
  const t = useTranslations("motion.film");
  const move = (nextX: number, nextY: number) =>
    onChange([
      Math.round(Math.min(width, Math.max(0, nextX))),
      Math.round(Math.min(height, Math.max(0, nextY))),
    ]);
  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    move(
      ((event.clientX - box.left) / box.width) * width,
      ((event.clientY - box.top) / box.height) * height,
    );
  };
  const nudge = (event: KeyboardEvent) => {
    const step = KEYS[event.key];
    if (!step) return;
    event.preventDefault();
    const by = event.shiftKey ? 60 : 15;
    move(x + step[0] * by, y + step[1] * by);
  };
  return (
    <div
      className={styles.focus}
      style={{ aspectRatio: `${width} / ${height}` }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        follow(e);
      }}
      onPointerMove={(e) =>
        e.currentTarget.hasPointerCapture(e.pointerId) && follow(e)
      }
    >
      {imageUrl && <img src={apiUrl(imageUrl)} alt="" draggable={false} />}
      <button
        type="button"
        aria-label={t("focus")}
        title={t("focus")}
        style={{
          left: `${(x / width) * 100}%`,
          top: `${(y / height) * 100}%`,
        }}
        onKeyDown={nudge}
      />
    </div>
  );
}
