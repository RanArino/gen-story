import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  motionSize,
  type Motion,
  type MotionPiece,
  type MotionPlan,
} from "@gen-story/domain";
import type { SavedMotion } from "@gen-story/infrastructure/motion";

const guide = (name: string) =>
  readFileSync(
    fileURLToPath(
      new URL(
        `../../../../packages/infrastructure/assets/motion-guide/${name}`,
        import.meta.url,
      ),
    ),
    "utf8",
  );

const JAPANESE =
  "Write title, feeling, style, motion and sound as short plain Japanese lines (title within 12 characters, the others within 60).";
const creatorLine = (line: string) =>
  line
    ? `The creator's own line, which outranks your reading of the photos: ${JSON.stringify(line)}`
    : "The creator wrote nothing. Offer your own reading of the photos.";
const compact = (m: Motion) =>
  JSON.stringify({ ...m, version: undefined, format: undefined });

export function planPrompt(
  piece: MotionPiece,
  base: SavedMotion | null,
  library: SavedMotion[],
  format: Motion["format"],
): string {
  const photos = piece.photoIds.length;
  const head = `You design a very short film (12 to 18 seconds) from ${photos} photo(s). The attached images are photo 0${photos > 1 ? ` to photo ${photos - 1}` : ""}, in the creator's order. The film is ${format}. It is drawn, moves like the technique it is drawn in, has sound effects, and ends on one real photo. There is no video generation.

${creatorLine(piece.line)}`;
  const pictures = `"pictures" lists each drawing to generate and the real photo at the end. Each drawing is made from one photo and keeps its exact composition, because the film later moves from the drawing into the photo without a jump. Use one drawing per photo at most, and only as many as the idea needs. A drawing's prompt (English) names the technique, its marks, colours and light, and what must stay exactly in place. No text, no signature, no recognisable face. The picture with source "photo" has prompt null.`;
  if (piece.start === "reuse" && base)
    return `${head}

Reuse this saved motion exactly. You decide which photo takes which part and what each drawing shows.

${base.guide}

Its pictures: ${JSON.stringify(base.motion.pictures)}

Return the same picture names and sources. Every photo is used. Keep each prompt's technique wording and change only the description of what is shown. ${pictures}
"title", "feeling" and "motion" describe this new film; keep "style" and "sound" close to the original. "slug" is a short English kebab-case name. ${JAPANESE}`;
  return `${head}

${guide("IDEA.md")}

${
  piece.start === "develop" && base
    ? `Develop this saved motion into something clearly different that still shows where it came from. Keep one of its ideas and change at least two of: technique, how the picture arrives, what comes last, what travels.\n\n${base.guide}`
    : `Already made. Yours must differ from all of them in technique and in how the picture arrives:\n${library.map((m) => `- ${m.motion.title}: ${m.motion.style}. ${m.motion.motion}`).join("\n") || "- nothing yet"}`
}

What the renderer can do, in short: brush strokes, stitches or threads laid in order; water, ink, light or frost spreading; a pad rubbing plates onto paper; any per-pixel effect a GPU shader can compute from the drawing (light, relief, water, wind, falling pieces, small travelling objects, a figure's ear or breath). It cannot make a figure walk or turn.

${pictures}
"slug" is a short English kebab-case name for the motion. ${JAPANESE}`;
}

/** Names the images that follow, so the model can tell clean drawings from measuring aids. */
export function imageKey(names: string[]): string {
  return `Attached images, in order:\n${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}`;
}

export function composePrompt(input: {
  piece: MotionPiece;
  plan: MotionPlan;
  format: Motion["format"];
  images: string[];
  example: SavedMotion;
  base: SavedMotion | null;
}): string {
  const { width, height } = motionSize(input.format);
  return `You are writing a short film as shaders and data. The film is ${width} x ${height}.

${creatorLine(input.piece.line)}

The approved plan. Build exactly this, with these picture names, and return the texts unchanged:
${JSON.stringify({ ...input.plan, slug: undefined })}

${imageKey(input.images)}
The grid images carry pixel coordinates of the film. Measure on them.

${guide("ENGINE.md")}

A complete finished motion${input.base ? ", the one you are developing further" : " for the format and the level of craft. Do not copy its idea or look"}:
${compact((input.base ?? input.example).motion)}

"howToPlace" is short Markdown in English for whoever reuses this on other photos: when it fits, how many photos and of what, and numbered steps for measuring the params, including what to do when something is missing.

Return the complete motion. Check every name you use, every loop bound and every bracket: it is compiled as it is.`;
}

export function placePrompt(input: {
  piece: MotionPiece;
  base: SavedMotion;
  motion: Motion;
  images: string[];
}): string {
  const { width, height } = motionSize(input.motion.format);
  return `A finished motion is put on new pictures. The film is ${width} x ${height}. Its shaders, maps and sounds stay as they are. You measure where things are on the new drawings and return new "values" for the params.

${imageKey(input.images)}
The grid images carry pixel coordinates of the film. Measure on them.

${input.base.guide}

Params with their values from the earlier film, as an example of density and precision:
${JSON.stringify(input.motion.params)}

Return every param that has a "picture", and any track. Return a cue only if this film really needs another time, and keep the order of events. Values are rows: cue [[s]], point [[x,y]], points [[x,y,z?],...], track [[s,x,y,size],...], paths [[radius,delay,duration,x,y,x,y,...],...], areas [[x,y,x,y,...],...]. The number of rows is free (at most 64). When something does not exist here, use the guide's advice, or empty areas.

Measure like a surveyor: an eye or lamp within a few pixels, an outline within ten.`;
}

export function reviewPrompt(input: {
  motion: Motion;
  images: string[];
  times: number[];
  placementOnly: boolean;
  request: string | null;
}): string {
  const target = input.placementOnly
    ? `Only the placement can change. Return "params" with new values for what is wrong, or an empty list.\nCurrent params: ${JSON.stringify(input.motion.params)}`
    : `Return the complete corrected motion in "motion", or null when nothing needs to change. Keep "howToPlace" as instructions for the next photos, correct them if they no longer fit, and never write what was changed or checked.\n\n${guide("ENGINE.md")}\n\nCurrent motion:\n${compact(input.motion)}`;
  return `You are checking a short film from its real frames before anyone sees it.

${imageKey(input.images)}
The first image shows frames in reading order at these seconds: ${input.times.join(", ")}. The placement images show the measured params on each drawing.

Feeling: ${input.motion.feeling}
Motion: ${input.motion.motion}

${
  input.request
    ? `The creator watched it and asks for this change. Do it, and leave everything else as it is: ${JSON.stringify(input.request)}`
    : `Look for real faults only: points or outlines that miss their target, visible holes, hard edges, blank or frozen stretches, blown-out or muddy colour, a technique that does not read as itself, a main event that cannot be seen. Do not redesign. A fault you can see and could correct is corrected now, not only mentioned.`
}

"good" is true when the film can be shown as it is. "remarks": one short Japanese sentence about the weakest remaining point, or empty.

${target}`;
}

export function drawingPrompt(prompt: string, hasStyle: boolean): string {
  return `The first image is a photograph and fixes the composition. Keep its exact framing, camera position and proportions: every main shape stays at the same place and size on the sheet.${hasStyle ? " The second image shows only the drawing style to follow; do not copy its content or layout." : ""} No text, no lettering, no signature, no seal, no border, no frame. The picture reaches all four edges. People, if any, stay small and unrecognisable.

${prompt}`;
}
