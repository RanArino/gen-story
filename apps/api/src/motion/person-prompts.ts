import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PERSON_FILM_LIMITS as L,
  type FaceChoice,
  type PersonAction,
  type Story,
} from "@gen-story/domain";

export const personGuide = (name: "STORY.md") =>
  readFileSync(
    fileURLToPath(
      new URL(
        `../../../../packages/infrastructure/assets/motion-guide/${name}`,
        import.meta.url,
      ),
    ),
    "utf8",
  );

/** A saved person the creator chose, with the drawing styles they already exist in. */
export type KnownPerson = { who: string; figure: string; techniques: string[] };

const FACE: Record<FaceChoice, string> = {
  show: "The creator wants the expression to be seen in the close-up.",
  hide: "The creator wants the expression withheld: the eyes are never seen, and the picture is drawn that way. In a close-up only the mouth, the posture or the words carry the feeling.",
};
const FIELDS = `Fields:
- "title": Japanese, within 12 characters. "message": the one sentence, Japanese, within 45 characters. "change": what is different at the end, Japanese, within 45 characters.
- "look": the drawing style in Japanese within 40 characters. "technique": the same in English for the draughtsman: medium, marks, line, colours. It never names an artist, studio or title, and says nothing about places, light or people.
- "who": the person in Japanese within 60 characters. "figure": the same in English for the draughtsman: age, build, hair, every piece of clothing with its colour, what they carry. No name.
- "pages": ${L.minPages} to ${L.maxPages}. "photo" is the number of the photo. "words" are vertical Japanese lines beside the picture: at most ${L.lines} lines of at most ${L.lineLength} characters each, or an empty list. "closeUp" is null or "says" (at most ${L.saysLines} lines of ${L.lineLength} characters) and "endsOn" (English: how the mouth rests afterwards). "adds" says in Japanese, within 40 characters, what the viewer learns on this page.`;
const QUESTION = `- "question": at most one short question in Japanese to the creator, when their answer would really change the story; otherwise null.`;

const known = (person: KnownPerson | null) =>
  person
    ? `\nThe creator chose a person who already exists. Return "who" and "figure" word for word:\n${JSON.stringify({ who: person.who, figure: person.figure })}\nThis person is already drawn in the following techniques. Return one of them word for word as "technique", unless the creator asks for another style:\n${person.techniques.map((t) => `- ${JSON.stringify(t)}`).join("\n")}\n`
    : "";
const line = (text: string) =>
  text
    ? `The creator's own line, which outranks your reading of the photos: ${JSON.stringify(text)}`
    : "The creator wrote nothing. Offer your own reading of the photos.";
const attached = (count: number) =>
  `The attached images are photo 0${count > 1 ? ` to photo ${count - 1}` : ""}.`;

export function storyPrompt(input: {
  photos: number;
  line: string;
  expression: FaceChoice;
  person: KnownPerson | null;
}): string {
  return `You write the story of a very short drawn film. ${attached(input.photos)} Every photo becomes a drawing of the place, and an invented person appears in it. Nothing is drawn yet: the creator first reads your story and answers.

${line(input.line)}
${FACE[input.expression]}
${known(input.person)}
${personGuide("STORY.md")}

${FIELDS}
${QUESTION}
- "slug": a short English kebab-case name for the film.`;
}

export function revisePrompt(input: {
  photos: number;
  line: string;
  expression: FaceChoice;
  person: KnownPerson | null;
  story: Story;
  talk: { by: "creator" | "ai"; text: string }[];
  heardAs: string | null;
  request: string;
}): string {
  return `You and the creator are working out the story of a very short drawn film. ${attached(input.photos)}

${line(input.line)}
${FACE[input.expression]}
${known(input.person)}
${personGuide("STORY.md")}

The story now:
${JSON.stringify(input.story)}
${input.heardAs ? `Someone who read only its pages understood: ${JSON.stringify(input.heardAs)}\n` : ""}${input.talk.length ? `The conversation so far:\n${input.talk.map((t) => `- ${t.by === "ai" ? "you" : "creator"}: ${t.text}`).join("\n")}\n` : ""}
The creator now says: ${JSON.stringify(input.request)}

Change the story so that it says what the creator means, also when they only hint at it, and return it complete. If they change what the film is about, start again from the message. Leave alone what they did not question. The person and the technique stay word for word unless the creator asks for something else.

"said" tells the creator in one Japanese sentence what you changed.
${FIELDS}
${QUESTION}`;
}

const DOES: Record<PersonAction, string> = {
  absent: "nobody is there",
  stand: "a person stands still, seen from behind",
  walkAway: "a person walks away from us",
  walkAwayAndStop: "a person walks away from us and stops",
  lookUp: "a person, seen from behind, stops and looks up",
  lookAside: "a person, seen from behind, turns the head aside",
};
/** Only what a viewer will get. Neither the message nor the title may be in here. */
export function readerPrompt(story: Story, photos: number): string {
  const pages = story.pages.map((p, i) => {
    const words = p.words.length
      ? `Words: 「${p.words.join(" ")}」`
      : "Silent.";
    const near = p.closeUp
      ? ` Then we see the person near. They say 「${p.closeUp.says.join("")}」 Their mouth afterwards: ${p.closeUp.endsOn}.`
      : "";
    return `Page ${i + 1}. Place: photo ${p.photo}. In it, ${DOES[p.action]}. ${words}${near}`;
  });
  return `You see a short drawn film for the first time, once. ${attached(photos)} They show the places.

${pages.join("\n")}

"tells": what does this film tell? One plain Japanese sentence within 60 characters, as you would tell a friend. Say what you really understood, not what the author may have hoped. If it is unclear who or what is meant, say that.`;
}

export function comparePrompt(
  story: Story,
  heardAs: string,
  photos: number,
): string {
  return `You wrote this story for a very short drawn film. ${attached(photos)}

${JSON.stringify(story)}

Someone who got only its pages, without the message, understood: ${JSON.stringify(heardAs)}

Is that the message? "same" is true when a friend would call both the same story. Then "story" is null. Otherwise correct the pages, mostly the words, so that the message arrives, and return the complete story. Do not change the message to fit the misunderstanding.

${personGuide("STORY.md")}

${FIELDS}`;
}
