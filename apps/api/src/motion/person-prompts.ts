import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PERSON_FILM_LIMITS as L,
  type FaceChoice,
  type PersonAction,
  type Story,
} from "@gen-story/domain";

export const personGuide = (name: "STORY.md" | "FACE.md" | "MOVEMENT.md") =>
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

"said" tells the creator in one Japanese sentence what you changed. ${PAGE_NAMES}
${FIELDS}
${QUESTION}`;
}

const DOES: Record<PersonAction, string> = {
  absent: "nobody is there",
  stand: "a person stands still, seen from behind",
  walkAway:
    "a person seen from behind goes on, away from us: we see their feet walk, then they stand farther on, and again",
  walkAwayAndStop:
    "a person seen from behind goes on, away from us, once: we see their feet walk, then they stand farther on and stay",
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

/** One line of the story as it is seen, for everyone who draws, measures or checks a page. */
const PAGE_NAMES =
  "The creator calls page 0 「場面1」, page 1 「場面2」 and so on.";
const seenOn = (story: Story, i: number) => {
  const page = story.pages[i]!;
  return `${DOES[page.action]}${page.words.length ? `; words beside it: 「${page.words.join(" ")}」` : ""}`;
};

// ---- After the film was watched

export function changeFilmPrompt(input: {
  photos: number;
  expression: FaceChoice;
  person: KnownPerson | null;
  story: Story;
  talk: { by: "creator" | "ai"; text: string }[];
  seenAs: string | null;
  request: string;
  hasFrames: boolean;
}): string {
  return `You and the creator made a very short drawn film. They have watched it and want a change. ${attached(input.photos)}${input.hasFrames ? " The last image shows how each page of the film ends, page 0 first." : ""}

${FACE[input.expression]}
${known(input.person)}
${personGuide("STORY.md")}

The story now:
${JSON.stringify(input.story)}
${input.seenAs ? `Someone who watched the film once said: ${JSON.stringify(input.seenAs)}\n` : ""}${input.talk.length ? `The conversation so far:\n${input.talk.map((t) => `- ${t.by === "ai" ? "you" : "creator"}: ${t.text}`).join("\n")}\n` : ""}
The creator now says: ${JSON.stringify(input.request)}

Return the complete story with that change and nothing else changed. Words and actions cost nothing. New pictures cost the creator money: "technique", "figure", the page and photo of the "closeUp" and its "endsOn" stay word for word unless the creator's wish cannot be met otherwise. A person seen whole only stands; steps are always shown on the feet alone. If the creator asks for more movement than the actions have, say in "said" that it cannot be done.

"places": pages (counted from 0) whose picture should be arranged differently although the story stays: where the person stands or walks, their size, the light on them, what moves in the picture. "wish" says in English what should be different there. Otherwise an empty list.
"said" tells the creator in one Japanese sentence what will be different in the film (「…にします。」; it is not made yet), or why it cannot be done. ${PAGE_NAMES} If their wish is unclear, change nothing and ask.
${FIELDS}
${QUESTION}`;
}

// ---- The person

export function techniquePrompt(known: string[]): string {
  return `The attached drawing already exists. Other pictures have to look as if the same hand had drawn them.

- "technique": how it is drawn, in English for the draughtsman: medium, marks, line, colours. It never names an artist, studio or title, and says nothing about places, light or people.
- "look": the same in Japanese, within 40 characters.
${known.length ? `\nIf one of these describes it, return that one word for word as "technique":\n${known.map((t) => `- ${JSON.stringify(t)}`).join("\n")}\n` : ""}`;
}

export function recastPrompt(story: Story, request: string): string {
  const { who, figure, look, technique } = story;
  return `The attached sheet shows the invented person of a short drawn film from four sides. The creator has looked at it and says: ${JSON.stringify(request)}

The person now:
${JSON.stringify({ who, figure, look, technique })}

Return the four texts so that they say what the creator wants. "who" and "look" are Japanese, "figure" (age, build, hair, every piece of clothing with its colour, what they carry; no name) and "technique" (medium, marks, line, colours; no artist, studio or title) are English for the draughtsman. A text that the wish does not touch stays word for word; when only a pose is wrong, all four stay.
The person stays invented: never a likeness of a real person or a known character. "said" tells the creator in one Japanese sentence what will be drawn differently.`;
}

const ROW =
  "Genuinely transparent background. No ground shadow, no text, no numbers, no labels, no frame, no other objects.";
const wished = (wish: string | null) =>
  wish
    ? `\nThe creator saw an earlier drawing and asked: ${JSON.stringify(wish)}\n`
    : "";

export function sheetPrompt(
  { figure, technique }: Story,
  hasStyle: boolean,
  wish: string | null,
): string {
  return `A character model sheet of one invented person for a hand-drawn story. The person is fictional and must not resemble any real individual or known character.
${hasStyle ? "Image 1 is the STYLE reference only. Match its drawing technique, line weight and colour softness. Do not copy its scenery or anybody in it.\n" : ""}Technique: ${technique}

The person: ${figure}
${wished(wish)}
Show the same person four times in one row, standing relaxed, full body from hair to shoes, same height, evenly spaced, feet on the same line: front view, three-quarter front view, side view facing right, back view. Identical face, hair, clothes, colours and proportions in all four. Hands empty. Even soft daylight from the upper left.
${ROW}`;
}

const POSE_TEXT = `1. Seen exactly from behind, walking away from us, mid-step: LEFT foot forward and flat, RIGHT foot behind with its heel lifted and the sole partly visible, right arm swung slightly forward, left arm slightly back.
2. Seen exactly from behind, walking away from us, the opposite step: RIGHT foot forward and flat, LEFT foot behind with its heel lifted and the sole partly visible, left arm swung slightly forward, right arm slightly back.
3. Seen exactly from behind, standing still and relaxed, feet side by side, arms hanging, looking straight ahead; we see no face.
4. Seen exactly from behind, standing still, head tilted back, looking up at the sky; we see the crown of the head and no face.
5. Seen from behind, standing still, body still facing away, only the head turned to their right by a quarter, so we see cheek, ear and the tip of the nose in lost profile.`;

export function posesPrompt(
  { figure, technique }: Story,
  wish: string | null,
  correction: string,
): string {
  return `Image 1 is the approved character sheet of an invented person. Draw exactly this person again. In the walking poses the shoes, the hem and the legs are later seen alone and very large: draw them as carefully as the head. Keep hair, clothes, colours, everything they carry, body proportions and the drawing technique unchanged. Do not redesign them.
The person: ${figure}
Technique: ${technique}
${wished(wish)}${correction ? `\nAn earlier attempt was refused: ${correction}\n` : ""}
Show them five times in one row, full body from hair to shoes, all at the same scale, evenly spaced with clear empty space between them, standing on the same ground line. From left to right, five different poses:
${POSE_TEXT}

${personGuide("MOVEMENT.md")}
${ROW}`;
}

export function checkPosesPrompt({ figure }: Story): string {
  return `Image 1 is the character sheet of an invented person (${figure}). Image 2 shows the five poses that a film will move them with. The film changes between these drawings, so they must be one person at one size.

The poses should be, from left to right:
${POSE_TEXT}

Say what you see:
- "soles": for pose 1 and pose 2, the side of that figure, as seen in the picture, on which the lifted shoe with its visible sole is: "left", "right" or "none".
- "eyeVisible": true when any eye can be seen in any pose.
- "faults": in English, only what a viewer of a small moving comic would notice at once: another person or other clothes, a bag or scarf that changes sides, a limb too many or missing or bent the wrong way, a person who does not stand upright, pose 4 or 5 without the head really tilted or turned. Usually this is empty. Do not judge which arm swings, folds, hatching or taste: every fault costs the creator another picture.
- "remarks": the same for the creator, in one short Japanese sentence, or empty.`;
}

// ---- The pictures

export function placePicturePrompt(technique: string): string {
  return `Image 1 is a photograph and fixes the composition. Keep its exact framing, camera position and proportions: every main shape stays at the same place and size on the sheet, and season, weather, time of day and light stay as they are. Image 2 shows only the drawing technique to follow; do not copy its content, its layout or anybody in it.

Draw the place empty. Nobody is in this picture, near or far; where the photograph shows people, draw the ground and the things behind them.
Technique: ${technique}
The picture reaches all four edges. No added text, no signature, no seal, no border, no frame.`;
}

export type NearIdea = { way: string; speaks: boolean; prompt: string };
export type RefusedNear = { way: string; reason: string };
type NearPage = Story["pages"][number];

export function nearPrompt(input: {
  story: Story;
  page: NearPage;
  expression: FaceChoice;
  refused: RefusedNear[];
}): string {
  const { story, page, expression, refused } = input;
  const says = page.closeUp!.says.join("");
  return `You plan the one picture of a short drawn film in which the invented person is near. Image 1 is the person's character sheet, image 2 the drawn place in which they are at this moment.

The film tells: ${story.message}
On this page ${DOES[page.action]}. Then we see them near and they say 「${says}」. Afterwards their mouth: ${page.closeUp!.endsOn}.
The person: ${story.figure}
Technique: ${story.technique}

${
  expression === "hide"
    ? `The creator wants the expression withheld. Choose one way from this guide and write the picture that way.\n\n${personGuide("FACE.md")}`
    : `The creator wants to see the expression. Show head and shoulders, turned three quarters or half towards us, with calm open eyes that look at what the film is about, not at us unless the story needs it. "way" is "shown".`
}
${refused.length ? `\nEarlier pictures were refused. Do not repeat the fault; choose another way when the way itself was the reason:\n${refused.map((r) => `- ${r.way}: ${r.reason}`).join("\n")}\n` : ""}
- "way": the id of the way.
- "speaks": true when the mouth is seen and can be drawn closed, slightly open and at rest again.
- "prompt": the picture in English for the draughtsman, 80 to 160 words: the framing, how the person is turned, where the light of this place falls, what is drawn most carefully, what of image 2 is seen behind them. Upright format, about twice as high as wide. Nobody else is in it. Say nothing about several panels.`;
}

export function drawNearPrompt(
  story: Story,
  page: NearPage,
  idea: NearIdea,
): string {
  return `Image 1 is the character sheet of an invented person. It fixes hair, build, clothes and colours only. Image 2 is the place where they are: the picture is set there, with the same buildings, plants, light and time of day.

${idea.prompt}

The person: ${story.figure}
Technique: ${story.technique}
Skin is plain, without moles or marks that the character sheet does not show. No text, no balloon, no signature, no frame.${
    idea.speaks
      ? `

Show this same picture three times side by side as three equal upright panels with a narrow strip of bare paper between them, like three frames of one animation. Framing, position, size, head, light and every line are identical in all three. Only the mouth differs:
1. Mouth closed and still.
2. Lips slightly parted, speaking quietly.
3. ${page.closeUp!.endsOn}.`
      : ""
  }`;
}

export function checkNearPrompt(
  story: Story,
  page: NearPage,
  expression: FaceChoice,
): string {
  return `Image 1 is the character sheet of an invented person (${story.figure}). Image 2 is the picture of a short drawn film in which they are near and have just said 「${page.closeUp!.says.join("")}」.${expression === "hide" ? " It was drawn for a film that withholds the expression." : ""}

Look at image 2 as an ordinary viewer first, then ${expression === "hide" ? `by this guide:\n\n${personGuide("FACE.md")}\n` : "as its art director."}

- "impression": what a viewer feels in the first second, one sentence.
- "eyeVisible": any part of an eye is seen.
- "damaged": something looks broken, erased, covered or unfinished by accident, or a hand or face is impossible.
- "samePerson": hair, clothes and build are those of the sheet, as far as they are seen.
- "use": may it go into the film?
- "reason": one English sentence. "remarks": what is weak, for the creator, in one short Japanese sentence, or empty.`;
}

// ---- The pages

type Pixels = { width: number; height: number };
const MEASURE = `- "horizon": the y of our eye level: where level edges of walls, roofs, rails and roads that lead away from us would meet. It is often hidden behind houses or trees; work it out from those lines. Seen from a tower or a slope it lies far above the heads of people. It may lie outside the picture.
- "figure": null when nobody is there. Otherwise:
  - "why": in a few words, what ground this is.
  - "feet": [x, y], the point on the ground between the feet where the person stands, or where their walk ends. Firm ground that a person would use, not water, hedges, rails or a wall. The person is laid over the whole picture, so nothing nearer to us may stand where the body will be. It may be a little below the lower edge when the person is so near that the feet are not seen.
  - "head": the y of the top of the head of an adult of 1.72 m who stands exactly there. Compare with things near that spot: doors 2 m, railings 1.1 m, steps 0.17 m, cars 1.5 m.
  - "toward": null unless the person walks. Then [x, y], a point on the ground nearer to us from which they come, so that the path leads away from us along the ground, at most 25 degrees to the side.
  - "ahead": null unless the person walks away without stopping. Then [x, y], the farthest point straight ahead of the feet that they could still reach on the same free ground, or null when water, a hedge, a rope, a wall or people are right in front of them. For such a person choose a place with several metres of free way ahead.
  Let the person be 0.25 to 0.75 of the height of the picture where the place allows it, beside the main thing in the picture and not over it.
- "light", the light of the picture on the person: "tint" [r, g, b] multiplies their colours ([1, 1, 1] plain daylight, about [0.4, 0.38, 0.55] a dark night); "side" -1 lit from the left to 1 from the right; "rim" [r, g, b] a bright edge from a low sun or lamp behind them, or null; "night"; "shadowLean" -1 the shadow falls to the left to 1 to the right; "shadowStrength" 0 none (overcast, night) to 0.6 hard sun.
- "leaves", "water", "sky": outlines [x, y, x, y, ...] of what the wind or the current really moves, close to its edges. Leave out buildings, stones, trunks, signs and people. Empty lists where there is none.
- "lamps": [x, y, radius] of lamps that are lit.`;

export function measurePrompt(input: {
  story: Story;
  index: number;
  size: Pixels;
  wish: string | null;
  before: unknown;
}): string {
  const { story, index, size, wish, before } = input;
  return `You prepare one page of a short drawn film. An invented person is laid into a drawn place and stands there, seen from behind. When they go on, the film shows their feet near and then the person standing farther along the path. Image 1 is the drawing with a coordinate grid, image 2 the same drawing without it. It is ${size.width} wide and ${size.height} high; every position is in these pixels, y grows downwards.

The film tells: ${story.message}
On this page: ${seenOn(story, index)}.
${wish ? `\nThe creator wants this page to be different: ${JSON.stringify(wish)}\nBefore, it was measured like this: ${JSON.stringify(before)}\n` : ""}
Measure:
${MEASURE}`;
}

export function reviewPagesPrompt(story: Story, now: unknown[]): string {
  return `You check a short drawn film before its creator sees it. For every page there are two images: four frames in order, and the drawing with the person where they end up, with a coordinate grid. A person seen whole stands still. Steps are shown on the feet alone and speech on the mouth or the face, which then fill the panel; that is intended.

What should be seen:
${story.pages.map((_, i) => `- Page ${i}: ${seenOn(story, i)}.`).join("\n")}

How the pages are measured now, in the pixels of the picture with the grid:
${now.map((n) => JSON.stringify(n)).join("\n")}

${personGuide("MOVEMENT.md")}

Look for what a viewer would notice: the person floats, stands in a wall, hedge, water or on a rail, is as tall as a house or as small as a child, is lit unlike the place, covers what the page is about, or ends up behind something they cannot have walked through; houses, people or signs that ripple because an outline reaches over them.

"pages" holds only the pages that have to be measured again, each with "fault" in one English sentence and the complete new "measured":
${MEASURE}
Return an empty list when a viewer would accept every page. "remarks" says in one Japanese sentence what is still weak, or is empty. ${PAGE_NAMES}`;
}

export function viewerPrompt(pages: number): string {
  return `You see a short drawn film for the first time, once. There is one image for each of its ${pages} pages, in order, with three moments of the page side by side, from left to right. Vertical words are read from right to left.

"tells": what does this film tell? One plain Japanese sentence within 60 characters, as you would tell a friend. Say what you really understood, not what the author may have hoped. If it is unclear who or what is meant, say that.`;
}

export function watchedPrompt(story: Story, seenAs: string): string {
  return `You wrote this story for a short drawn film. The film is drawn.

${JSON.stringify(story)}

Someone who watched it once, without being told the message, said: ${JSON.stringify(seenAs)}

Is that the message? "same" is true when a friend would call both the same story. Then "story" is null. Otherwise correct the words, and actions only where they mislead, so that the message arrives, and return the complete story. No picture can be drawn again: photos, their order, and the page and "endsOn" of the "closeUp" stay. Do not change the message to fit the misunderstanding.

${personGuide("STORY.md")}

${FIELDS}`;
}
