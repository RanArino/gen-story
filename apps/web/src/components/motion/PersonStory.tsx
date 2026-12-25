import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import type { MotionPieceDto } from "@gen-story/shared";
import styles from "./PersonStory.module.css";

/** The story of a film with a person, and the conversation in which it is worked out. */
export function PersonStory({
  piece,
  photoUrl,
  disabled,
  onSay,
}: {
  piece: MotionPieceDto;
  photoUrl: (id: string) => string | undefined;
  disabled: boolean;
  /** Resolves to true when the words were accepted. */
  onSay: (text: string) => Promise<boolean>;
}) {
  const t = useTranslations("motion.person");
  const heading = useId();
  const { story, heardAs, talk } = piece.person!;
  if (!story) return null;
  return (
    <div className={styles.story}>
      <section aria-labelledby={heading}>
        <h4 id={heading}>{t("message")}</h4>
        <p className={styles.message}>{story.message}</p>
        <p className={styles.change}>{story.change}</p>
      </section>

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
        {heardAs && (
          <div className={styles.heard}>
            <dt>{t("heardAs")}</dt>
            <dd>{heardAs}</dd>
          </div>
        )}
        <div>
          <dt>{t("who")}</dt>
          <dd>{story.who}</dd>
        </div>
        <div>
          <dt>{t("look")}</dt>
          <dd>{story.look}</dd>
        </div>
      </dl>

      {piece.state === "planned" && (
        <Talk
          talk={talk}
          label={t("answer")}
          placeholder={t("answerPlaceholder")}
          button={t("sendAnswer")}
          disabled={disabled}
          onSay={onSay}
        />
      )}
    </div>
  );
}

function Talk({
  talk,
  label,
  placeholder,
  button,
  disabled,
  onSay,
}: {
  talk: { by: "creator" | "ai"; text: string }[];
  label: string;
  placeholder: string;
  button: string;
  disabled: boolean;
  onSay: (text: string) => Promise<boolean>;
}) {
  const t = useTranslations("motion.person");
  const [text, setText] = useState("");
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
      </form>
    </section>
  );
}
