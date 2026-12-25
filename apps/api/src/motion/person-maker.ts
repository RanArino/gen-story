import {
  storyProblems,
  type MotionPiece,
  type MotionPlan,
  type PersonFilm,
  type Story,
} from "@gen-story/domain";
import type { MotionAgent } from "./agent";
import { seenByAi } from "./pictures";
import {
  comparePrompt,
  readerPrompt,
  revisePrompt,
  storyPrompt,
  type KnownPerson,
} from "./person-prompts";
import {
  COMPARE_SCHEMA,
  READER_SCHEMA,
  REVISED_STORY_SCHEMA,
  STORY_SCHEMA,
} from "./response-schemas";
import type { MotionStep } from "./service";

const MAX_STORY_ATTEMPTS = 3;

/** What one run of the service gives to the steps of a film with a person. */
export type PersonRun = {
  signal: AbortSignal;
  progress(step: MotionStep, done?: number | null): void;
  save(change: Partial<MotionPiece>): MotionPiece;
};
type Tools = {
  agent: MotionAgent;
  /** The chosen photos, upright and whole. */
  photos(piece: MotionPiece): Promise<Buffer[]>;
};
type StoryAnswer = Story & { question: string | null };

/** The parts of a plan that every film has: its name, and one drawing per photo. */
export function personPlan(
  slug: string,
  story: Story,
  photos: number,
): MotionPlan {
  return {
    slug,
    title: story.title,
    feeling: story.message,
    style: story.look,
    motion: "",
    sound: "",
    pictures: Array.from({ length: photos }, (_, photo) => ({
      name: `photo${photo + 1}`,
      source: "drawing",
      photo,
      prompt: story.technique,
    })),
    scenes: null,
  };
}
const storyOf = (value: Story): Story => {
  const { title, message, change, look, who, technique, figure, pages } = value;
  return { title, message, change, look, who, technique, figure, pages };
};

/** The steps of a film in which an invented person appears. */
export class PersonMaker {
  constructor(private readonly tools: Tools) {}

  async work(piece: MotionPiece, run: PersonRun): Promise<void> {
    if (piece.state === "planning") await this.tellStory(piece, run);
  }

  /** Asks until the answer is a story that fits, and sends concrete faults back. */
  private async askStory(input: {
    prompt: string;
    schema: Record<string, unknown>;
    images: Buffer[];
    signal: AbortSignal;
    person: KnownPerson | null;
    read: (value: unknown) => Story | null;
  }): Promise<{ value: unknown; story: Story | null; model: string }> {
    let correction = "";
    let problems: string[] = [];
    for (let attempt = 0; attempt < MAX_STORY_ATTEMPTS; attempt++) {
      const answer = await this.tools.agent.ask({
        task: "story",
        schema: input.schema,
        images: input.images,
        signal: input.signal,
        prompt: input.prompt + correction,
      });
      const given = input.read(answer.value);
      const story = given && {
        ...storyOf(given),
        ...(input.person && {
          who: input.person.who,
          figure: input.person.figure,
        }),
      };
      problems = story ? storyProblems(story, input.images.length) : [];
      if (!problems.length) return { ...answer, story };
      correction = `\n\nYour last version:\n${JSON.stringify(answer.value)}\n\nCorrect exactly these problems and return it complete again:\n${problems.join("\n")}`;
    }
    throw new Error(`The story could not be used: ${problems.join(" ")}`);
  }

  /** Someone who is not told the message says what the pages tell. */
  private async hear(
    story: Story,
    images: Buffer[],
    signal: AbortSignal,
  ): Promise<string> {
    const { value } = await this.tools.agent.ask({
      task: "read",
      schema: READER_SCHEMA,
      images,
      signal,
      prompt: readerPrompt(story, images.length),
    });
    return (value as { tells: string }).tells.trim();
  }

  private async tellStory(piece: MotionPiece, run: PersonRun) {
    const { signal } = run;
    const film = piece.person!;
    const images = await Promise.all(
      (await this.tools.photos(piece)).map((p) => seenByAi(p)),
    );
    const person: KnownPerson | null = null;
    const base = {
      ...{ photos: images.length, line: piece.line },
      ...{ expression: film.expression, person },
    };
    const ask = { images, signal, person };
    run.progress("story");
    if (piece.request && film.story) {
      const answer = await this.askStory({
        ...ask,
        schema: REVISED_STORY_SCHEMA,
        prompt: revisePrompt({
          ...base,
          story: film.story,
          talk: film.talk,
          heardAs: film.heardAs,
          request: piece.request,
        }),
        read: (value) => value as Story,
      });
      const { said, question } = answer.value as StoryAnswer & { said: string };
      const story = answer.story!;
      run.progress("read-story");
      const heardAs = await this.hear(story, images, signal);
      return this.saveStory(piece, run, answer.model, piece.plan!.slug, {
        ...film,
        story,
        heardAs,
        talk: [
          ...film.talk,
          { by: "creator", text: piece.request },
          { by: "ai", text: [said, question].filter(Boolean).join(" ") },
        ],
      });
    }

    const first = await this.askStory({
      ...ask,
      schema: STORY_SCHEMA,
      prompt: storyPrompt(base),
      read: (value) => value as Story,
    });
    let story = first.story!;
    run.progress("read-story");
    let heardAs = await this.hear(story, images, signal);
    run.progress("story");
    const compared = await this.askStory({
      ...ask,
      schema: COMPARE_SCHEMA,
      prompt: comparePrompt(story, heardAs, images.length),
      read: (value) => {
        const { same, story: better } = value as {
          same: boolean;
          story: Story | null;
        };
        return same ? null : better;
      },
    });
    if (compared.story) {
      story = compared.story;
      run.progress("read-story");
      heardAs = await this.hear(story, images, signal);
    }
    const { slug, question } = first.value as StoryAnswer & { slug: string };
    this.saveStory(piece, run, compared.model, slug, {
      ...film,
      story,
      heardAs,
      talk: question ? [{ by: "ai", text: question }] : [],
    });
  }

  private saveStory(
    piece: MotionPiece,
    run: PersonRun,
    model: string,
    slug: string,
    person: PersonFilm,
  ) {
    run.save({
      plan: personPlan(slug, person.story!, piece.photoIds.length),
      ...{ model, person, state: "planned", request: null },
    });
  }
}
