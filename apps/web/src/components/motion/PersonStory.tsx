import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import type { PersonFilmDto } from "@gen-story/shared";
import styles from "./PersonStory.module.css";

type Story = NonNullable<PersonFilmDto["story"]>;

/** What the film tells, and what someone who was not told it takes from it. */
export function PersonMessage({
  story,
  heard,
}: {
  story: Story;
  heard: { label: string; text: string } | null;
}) {
  const t = useTranslations("motion.person");
  const heading = useId();
  return (
    <section className={styles.story} aria-labelledby={heading}>
      <div>
        <h4 id={heading}>{t("message")}</h4>
        <p className={styles.message}>{story.message}</p>
        <p className={styles.change}>{story.change}</p>
      </div>
      {heard && (
        <dl className={styles.heard}>
          <dt>{heard.label}</dt>
          <dd>{heard.text}</dd>
        </dl>
      )}
    </section>
  );
}

/** The pages in words, with the photo each one is set in. */
export function PersonPages({
  story,
  saved,
  photoUrl,
}: {
  story: Story;
  /** The person can be chosen again for another film. */
  saved: boolean;
  photoUrl: (id: string) => string | undefined;
}) {
  const t = useTranslations("motion.person");
  return (
    <div className={styles.story}>
      <ol className={styles.pages}>
        {story.pages.map((page, i) => (
          <li key={i}>
            <div className={styles.picture}>
              <img
                src={photoUrl(page.photoId)}
                alt={t("placeOfPage", { number: i + 1 })}
                width={150}
                height={200}
                loading="lazy"
              />
              {page.words.length > 0 && (
                <p className={styles.words} lang="ja">
                  {page.words.map((line, k) => (
                    <span key={k}>{line}</span>
                  ))}
                </p>
              )}
            </div>
            <p>
              <strong>{t("page", { number: i + 1 })}</strong>{" "}
              {t(`action.${page.action}`)}
            </p>
            {page.says && (
              <p className={styles.says}>
                {t("says", { text: page.says.join("") })}
              </p>
            )}
            <p className={styles.adds}>{page.adds}</p>
          </li>
        ))}
      </ol>
      <dl className={styles.facts}>
        <div>
          <dt>{t("who")}</dt>
          <dd>
            {story.who}
            {saved && <span className={styles.saved}>{t("savedPerson")}</span>}
          </dd>
        </div>
        <div>
          <dt>{t("look")}</dt>
          <dd>{story.look}</dd>
        </div>
      </dl>
    </div>
  );
}

/** The conversation, and one more thing to say. */
export function PersonTalk({
  talk,
  label,
  placeholder,
  hint,
  button,
  disabled,
  onSay,
}: {
  talk: PersonFilmDto["talk"];
  label: string;
  placeholder: string;
  hint?: string;
  button: string;
  disabled: boolean;
  /** Resolves to true when the words were accepted. */
  onSay: (text: string) => Promise<boolean>;
}) {
  const t = useTranslations("motion.person");
  const [text, setText] = useState("");
  const hintId = useId();
  return (
    <section className={styles.talk} aria-label={t("talk")}>
      {talk.length > 0 && (
        <ul>
          {talk.map((said, i) => (
            <li key={i} data-by={said.by}>
              <strong>{t(`by.${said.by}`)}</strong>
              <span>{said.text}</span>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onSay(text).then((sent) => sent && setText(""));
        }}
      >
        <label>
          {label}
          <textarea
            rows={2}
            maxLength={400}
            value={text}
            placeholder={placeholder}
            aria-describedby={hint && hintId}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <button
          type="submit"
          className="btn btn-secondary"
          disabled={disabled || !text.trim()}
        >
          {button}
        </button>
        {hint && (
          <p id={hintId} className={styles.hint}>
            {hint}
          </p>
        )}
      </form>
    </section>
  );
}
