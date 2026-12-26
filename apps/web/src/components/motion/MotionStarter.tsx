"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import type {
  MotionRealPhotosDto,
  PhotoAssetDto,
  SavedCharacterDto,
  SavedMotionDto,
} from "@gen-story/shared";
import { apiUrl } from "../../lib/api-client";
import { storageKeyToUrl } from "../../lib/image-url";
import styles from "./Motion.module.css";
import { RealPhotosChoice } from "./RealPhotosChoice";

export type PlaceDraft = {
  mode: "place";
  start: "new" | "reuse" | "develop";
  from: string | null;
  photoIds: string[];
  line: string;
  song: string;
  realPhotos: MotionRealPhotosDto;
};
export type PersonDraft = {
  mode: "person";
  photoIds: string[];
  line: string;
  expression: "show" | "hide";
  /** A saved person, or null for a new one. */
  character: string | null;
};
export type MotionDraft = PlaceDraft | PersonDraft;
const MAX_PHOTOS = { place: 12, person: 5 };

export function MotionStarter({
  motions,
  characters,
  photos,
  locked,
  busy,
  onStart,
}: {
  motions: SavedMotionDto[];
  characters: SavedCharacterDto[];
  photos: PhotoAssetDto[];
  locked: boolean;
  busy: boolean;
  onStart: (draft: MotionDraft) => Promise<boolean>;
}) {
  const t = useTranslations("motion");
  const [mode, setMode] = useState<MotionDraft["mode"]>("place");
  const [expression, setExpression] =
    useState<PersonDraft["expression"]>("show");
  const [character, setCharacter] = useState<string | null>(null);
  const [start, setStart] = useState<PlaceDraft["start"]>("new");
  const [from, setFrom] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [line, setLine] = useState("");
  const [song, setSong] = useState("");
  const [wanted, setWanted] = useState<MotionRealPhotosDto | null>(null);
  const [sending, setSending] = useState(false);
  const photosRef = useRef<HTMLFieldSetElement>(null);

  const base = motions.find((m) => m.slug === from) ?? null;
  const person = mode === "person";
  const exact = !person && start === "reuse" && base ? base.photosNeeded : null;
  // The motions that play once were written around the photo they end on.
  const realPhotos = wanted ?? (exact === null ? "none" : "last");
  const limit = exact ?? MAX_PHOTOS[mode];
  const enough = exact ? chosen.length === exact : chosen.length > 0;

  const change = (next: MotionDraft["mode"]) => {
    setMode(next);
    setChosen((c) => c.slice(0, MAX_PHOTOS[next]));
  };
  const choose = (next: PlaceDraft["start"], slug: string | null) => {
    setStart(next);
    setFrom(slug);
    const needed = motions.find((m) => m.slug === slug)?.photosNeeded;
    if (next === "reuse" && needed) setChosen((c) => c.slice(0, needed));
    if (slug) photosRef.current?.focus();
  };
  const toggle = (id: string) =>
    setChosen((c) =>
      c.includes(id)
        ? c.filter((x) => x !== id)
        : // One free place acts like a radio button.
          limit === 1
          ? [id]
          : [...c, id].slice(0, limit),
    );
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    const photoIds = chosen;
    const draft: MotionDraft = person
      ? { mode, photoIds, line, expression, character }
      : { mode, start, from, photoIds, line, song, realPhotos };
    if (await onStart(draft)) {
      setChosen([]);
      setLine("");
      setSong("");
    }
    setSending(false);
  };

  return (
    <form className={styles.section} onSubmit={(e) => void submit(e)}>
      <h3>{t("make")}</h3>

      <fieldset className={styles.modes}>
        <legend>{t("chooseMode")}</legend>
        {(["place", "person"] as const).map((option) => (
          <label key={option}>
            <input
              type="radio"
              name="motion-mode"
              checked={mode === option}
              onChange={() => change(option)}
            />
            <strong>{t(`mode.${option}`)}</strong>
            <span>{t(`modeHint.${option}`)}</span>
          </label>
        ))}
      </fieldset>

      {!person && (
        <div role="group" aria-labelledby="motion-step-start">
          <h4 id="motion-step-start">{t("chooseStart")}</h4>
          <button
            type="button"
            className={styles.newStart}
            aria-pressed={start === "new"}
            onClick={() => choose("new", null)}
          >
            <strong>{t("startNew")}</strong>
            <span>{t("startNewHint")}</span>
          </button>
          <ul className={styles.library}>
            {motions.map((m) => (
              <li
                key={m.slug}
                className={from === m.slug ? styles.selectedCard : undefined}
              >
                {m.previewUrl ? (
                  <video
                    controls
                    playsInline
                    preload="none"
                    {...{ loading: "lazy" }}
                    width={m.format === "portrait" ? 270 : 360}
                    height={m.format === "portrait" ? 360 : 270}
                    poster={m.posterUrl ? apiUrl(m.posterUrl) : undefined}
                    src={apiUrl(m.previewUrl)}
                    aria-label={t("previewOf", { title: m.title })}
                  />
                ) : (
                  <div className={styles.noPreview}>{t("noPreview")}</div>
                )}
                <div className={styles.cardText}>
                  <strong>{m.title}</strong>
                  <span>{m.feeling}</span>
                  <small>
                    {m.style} ·{" "}
                    {m.photosNeeded === null
                      ? t("anyPhotos")
                      : t("photoCount", { count: m.photosNeeded })}
                  </small>
                  {m.parent && (
                    <small>
                      {t("developedFrom", {
                        title:
                          motions.find((x) => x.slug === m.parent)?.title ??
                          m.parent,
                      })}
                    </small>
                  )}
                </div>
                <div className={styles.cardActions}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    aria-pressed={from === m.slug && start === "reuse"}
                    onClick={() => choose("reuse", m.slug)}
                  >
                    {t("reuse")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    aria-pressed={from === m.slug && start === "develop"}
                    onClick={() => choose("develop", m.slug)}
                  >
                    {t("develop")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <fieldset ref={photosRef} tabIndex={-1} className={styles.photos}>
        <legend>
          {exact
            ? t("choosePhotosExact", { count: exact })
            : t(person ? "person.choosePhotos" : "choosePhotos", {
                max: limit,
              })}
        </legend>
        <p className={styles.hint}>
          {person
            ? t("person.photosHint")
            : base
              ? t(start === "reuse" ? "reuseHint" : "developHint", {
                  title: base.title,
                })
              : t("newHint")}
        </p>
        {photos.length === 0 && (
          <p>
            {t("noPhotos")} <Link href="photos">{t("addPhotos")}</Link>
          </p>
        )}
        <div className={styles.photoGrid}>
          {photos.map((photo) => {
            const place = chosen.indexOf(photo.id);
            return (
              <label key={photo.id} className={styles.photo}>
                <input
                  type="checkbox"
                  checked={place >= 0}
                  disabled={place < 0 && limit > 1 && chosen.length >= limit}
                  onChange={() => toggle(photo.id)}
                />
                <img
                  src={storageKeyToUrl(photo.storageKey)}
                  alt={photo.name}
                  loading="lazy"
                  width={96}
                  height={128}
                />
                {place >= 0 && <span aria-hidden="true">{place + 1}</span>}
              </label>
            );
          })}
        </div>
      </fieldset>

      {person && (
        <fieldset className={styles.modes}>
          <legend>{t("person.chooseCharacter")}</legend>
          {[null, ...characters].map((saved) => (
            <label key={saved?.slug ?? ""}>
              <input
                type="radio"
                name="motion-character"
                checked={character === (saved?.slug ?? null)}
                onChange={() => setCharacter(saved?.slug ?? null)}
              />
              {saved ? (
                <>
                  <img
                    src={apiUrl(saved.sheetUrl)}
                    alt=""
                    loading="lazy"
                    width={1536}
                    height={1024}
                  />
                  <span>{saved.who}</span>
                </>
              ) : (
                <>
                  <strong>{t("person.newCharacter")}</strong>
                  <span>{t("person.newCharacterHint")}</span>
                </>
              )}
            </label>
          ))}
        </fieldset>
      )}

      {person ? (
        <fieldset className={styles.realPhotos}>
          <legend>{t("person.chooseExpression")}</legend>
          <div className={styles.parts}>
            {(["show", "hide"] as const).map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name="motion-expression"
                  checked={expression === option}
                  onChange={() => setExpression(option)}
                />
                {t(`person.expression.${option}`)}
              </label>
            ))}
          </div>
          <p className={styles.hint}>
            {t(`person.expressionHint.${expression}`)}
          </p>
        </fieldset>
      ) : (
        <RealPhotosChoice
          legend={t(exact === null ? "chooseRealPhotos" : "chooseRealPhoto")}
          value={realPhotos}
          once={exact !== null}
          onChange={setWanted}
        />
      )}

      <label className={styles.line}>
        {t(person ? "person.line" : "line")}
        <textarea
          rows={2}
          maxLength={400}
          value={line}
          placeholder={t(person ? "person.linePlaceholder" : "linePlaceholder")}
          onChange={(e) => setLine(e.target.value)}
        />
      </label>

      {!person && (
        <div className={styles.line}>
          <label>
            {t("song.name")}
            <input
              type="text"
              maxLength={120}
              value={song}
              placeholder={t("song.placeholder")}
              aria-describedby="motion-song-hint"
              onChange={(e) => setSong(e.target.value)}
            />
          </label>
          <p id="motion-song-hint" className={styles.hint}>
            {t("song.hint")}
          </p>
        </div>
      )}

      <div className={styles.actions}>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={locked || sending || !enough}
        >
          {t(person ? "person.askStory" : "askPlan")}
        </button>
        <span className={styles.hint}>
          {busy ? t("waitForOther") : t("askPlanHint")}
        </span>
      </div>
    </form>
  );
}
