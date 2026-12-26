import {
  changedWork,
  missingImages,
  storyProblems,
  type PersonFilm,
  type Story,
} from "@gen-story/domain";
import { castPerson, knownPerson, savePerson, takeSaved } from "./person-cast";
import { composePages, renderPages } from "./person-pages";
import { drawNear, drawPlaces } from "./person-pictures";
import {
  changeFilmPrompt,
  comparePrompt,
  readerPrompt,
  revisePrompt,
  storyPrompt,
  type KnownPerson,
} from "./person-prompts";
import { personPlan, type PersonRun } from "./person-run";
import { frameSheet, seenByAi } from "./pictures";
import {
  CHANGED_FILM_SCHEMA,
  COMPARE_SCHEMA,
  READER_SCHEMA,
  REVISED_STORY_SCHEMA,
  STORY_SCHEMA,
} from "./response-schemas";

const MAX_STORY_ATTEMPTS = 3;
type Answer = Story & { question: string | null };
type Asked = {
  prompt: string;
  schema: Record<string, unknown>;
  images: Buffer[];
  /** The photos among the images. */
  photos: number;
  person: KnownPerson | null;
};

const storyOf = (value: Story): Story => {
  const { title, message, change, look, who, technique, figure, pages } = value;
  return { title, message, change, look, who, technique, figure, pages };
};

/** The steps of a film in which an invented person appears. */
export async function makePersonFilm(run: PersonRun): Promise<void> {
  const state = () => run.piece.state;
  if (state() === "planning") {
    await (run.piece.videoKey ? changeFilm(run) : tellStory(run));
    if (state() !== "composing") return;
  }
  if (state() === "casting") {
    await castPerson(run);
    // The creator looks at a person before the first film is drawn with them.
    if (!run.piece.videoKey) return run.settle({ state: "cast", error: null });
    run.save({ state: "drawing" });
  }
  if (state() === "drawing") {
    if (!run.film.pending) await savePerson(run);
    await drawPlaces(run);
    await drawNear(run);
    run.save({ state: "composing" });
  }
  if (state() === "composing") {
    await composePages(run);
    run.save({ state: "rendering" });
  }
  await renderPages(run);
}

/** Asks until the answer is a story that fits, and sends concrete faults back. */
async function askStory<T>(
  run: PersonRun,
  { prompt, schema, images, photos, person }: Asked,
  read: (value: T) => Story | null = (value) => value as unknown as Story,
): Promise<{ value: T; story: Story | null }> {
  let correction = "";
  let problems: string[] = [];
  for (let attempt = 0; attempt < MAX_STORY_ATTEMPTS; attempt++) {
    const value = await run.ask<T>(
      "story",
      schema,
      prompt + correction,
      images,
    );
    const given = read(value);
    const story = given && {
      ...storyOf(given),
      ...(person && { who: person.who, figure: person.figure }),
    };
    problems = story ? storyProblems(story, photos) : [];
    if (!problems.length) return { value, story };
    correction = `\n\nYour last version:\n${JSON.stringify(value)}\n\nCorrect exactly these problems and return it complete again:\n${problems.join("\n")}`;
  }
  throw new Error(`The story could not be used: ${problems.join(" ")}`);
}

/** Someone who is not told the message says what the pages tell. */
async function hear(run: PersonRun, story: Story, images: Buffer[]) {
  run.progress("read-story");
  const { tells } = await run.ask<{ tells: string }>(
    "read",
    READER_SCHEMA,
    readerPrompt(story, images.length),
    images,
  );
  return tells.trim();
}

const photosOf = async (run: PersonRun) =>
  Promise.all((await run.tools.photos(run.piece)).map((p) => seenByAi(p)));

async function tellStory(run: PersonRun): Promise<void> {
  const { film, piece } = run;
  const images = await photosOf(run);
  const person = await knownPerson(run);
  const about = {
    ...{ photos: images.length, line: piece.line },
    ...{ expression: film.expression, person },
  };
  const ask = { images, photos: images.length, person };
  const save = async (slug: string, told: Partial<PersonFilm>) => {
    const story = told.story!;
    const { story: earlier, cast } = film;
    run.save({
      plan: personPlan(slug, story, images.length),
      person: {
        ...film,
        ...told,
        cast: earlier
          ? changedWork({ ...film, story: earlier, drawings: {}, cast }, story)
              .cast
          : null,
      },
    });
    await takeSaved(run);
    run.save({ state: "planned", request: null, error: null });
  };

  run.progress("story");
  if (piece.request && film.story) {
    const { value, story } = await askStory<Answer & { said: string }>(run, {
      ...ask,
      schema: REVISED_STORY_SCHEMA,
      prompt: revisePrompt({
        ...{ ...about, story: film.story, talk: film.talk },
        ...{ heardAs: film.heardAs, request: piece.request },
      }),
    });
    return save(piece.plan!.slug, {
      story,
      heardAs: await hear(run, story!, images),
      talk: [
        ...film.talk,
        { by: "creator", text: piece.request },
        { by: "ai", text: replyOf(value) },
      ],
    });
  }

  const first = await askStory<Answer & { slug: string }>(run, {
    ...ask,
    schema: STORY_SCHEMA,
    prompt: storyPrompt(about),
  });
  let story = first.story!;
  let heardAs = await hear(run, story, images);
  run.progress("story");
  const compared = await askStory<{ same: boolean; story: Story | null }>(
    run,
    {
      ...ask,
      schema: COMPARE_SCHEMA,
      prompt: comparePrompt(story, heardAs, images.length),
    },
    (value) => (value.same ? null : value.story),
  );
  if (compared.story) {
    story = compared.story;
    heardAs = await hear(run, story, images);
  }
  const { slug, question } = first.value;
  await save(slug, {
    ...{ story, heardAs },
    talk: question ? [{ by: "ai", text: question }] : [],
  });
}
const replyOf = ({ said, question }: { said: string } & Answer) =>
  [said, question].filter(Boolean).join(" ");

/** A wish for the finished film. It is prepared beside the film; new images wait for a yes. */
async function changeFilm(run: PersonRun): Promise<void> {
  const { film, piece, work } = run;
  const request = piece.request!;
  const photos = await photosOf(run);
  const ends = await Promise.all(
    (film.places ?? []).flatMap((p) =>
      p.clip ? [run.tools.read(p.clip.posterKey)] : [],
    ),
  );
  run.progress("story");
  const saved = await knownPerson(run);
  const { value, story } = await askStory<
    Answer & { said: string; places: { page: number; wish: string }[] }
  >(run, {
    images: [
      ...photos,
      ...(ends.length ? [await frameSheet(ends, ends.length)] : []),
    ],
    photos: photos.length,
    // The creator may also want another person, so the saved one is not forced on the answer.
    person: null,
    schema: CHANGED_FILM_SCHEMA,
    prompt: changeFilmPrompt({
      ...{ photos: photos.length, expression: film.expression },
      person: saved?.figure === work.story.figure ? saved : null,
      ...{ story: work.story, talk: film.talk, seenAs: film.seenAs },
      ...{ request, hasFrames: ends.length > 0 },
    }),
  });
  const wishes = value.places.filter(
    ({ page, wish }) => story!.pages[page] && wish.trim(),
  );
  const reply = replyOf(value);
  if (!wishes.length && JSON.stringify(story) === JSON.stringify(work.story))
    // Only an answer or a question.
    return run.save({
      ...{ state: "ready", request: null, error: null },
      person: {
        ...film,
        talk: [
          ...film.talk,
          { by: "creator", text: request },
          { by: "ai", text: reply },
        ],
      },
    });
  run.saveFilm({
    pending: { ...changedWork(work, story!), request, reply, wishes },
  });
  await takeSaved(run);
  const { cast, film: rest } = missingImages(run.work, photos.length);
  run.save(
    cast.needed + rest.needed
      ? { state: "ready", request: null, error: null }
      : { state: "composing" },
  );
}
