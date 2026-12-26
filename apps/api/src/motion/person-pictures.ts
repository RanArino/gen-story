// Draws the places without anybody in them, and the one picture in which the person is near.
import { placeName, type CloseUpPicture } from "@gen-story/domain";
import sharp from "sharp";
import { cutNearPanels, NearPictureError } from "./near-panels";
import { SHEET_SIZE } from "./person-cast";
import {
  checkNearPrompt,
  drawNearPrompt,
  nearPrompt,
  placePicturePrompt,
  type NearIdea,
  type RefusedNear,
} from "./person-prompts";
import type { PersonRun } from "./person-run";
import { drawingSize, seenByAi } from "./pictures";
import { CHECK_NEAR_SCHEMA, NEAR_SCHEMA } from "./response-schemas";

const NEAR_SIZE = { width: 1024, height: 1536 };

export async function drawPlaces(run: PersonRun): Promise<void> {
  const { read, photos } = run.tools;
  const originals = await photos(run.piece);
  for (const [i, photo] of originals.entries()) {
    run.progress("draw", i / originals.length);
    const name = placeName(i);
    if (run.work.drawings[name]) continue;
    // The first place gives the hand to the others; before it, the person does.
    const [first] = Object.values(run.work.drawings);
    const style = await seenByAi(await read(first ?? run.work.cast!.sheetKey));
    const body = await run.draw(
      placePicturePrompt(run.work.story.technique),
      [await seenByAi(photo, 1536), style],
      await drawingSize(photo),
    );
    const key = await run.put(
      `${name}.jpg`,
      await sharp(Buffer.from(body))
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 95 })
        .toBuffer(),
    );
    run.keep({ drawings: { ...run.work.drawings, [name]: key } });
  }
}

type NearCheck = {
  impression: string;
  eyeVisible: boolean;
  damaged: boolean;
  samePerson: boolean;
  use: boolean;
  reason: string;
  remarks: string;
};

async function keepNear(run: PersonRun, body: Uint8Array, idea: NearIdea) {
  const made = idea.speaks
    ? await cutNearPanels(body)
    : await (async () => {
        const picture = await sharp(Buffer.from(body)).png().toBuffer();
        const { width, height } = await sharp(picture).metadata();
        return { panels: [picture], width, height, mouth: null };
      })();
  const { panels, ...shape } = made;
  const keys: string[] = [];
  for (const [i, panel] of panels.entries())
    keys.push(await run.put(`near-${i}.png`, panel));
  const closeUp: CloseUpPicture = {
    ...{ way: idea.way, panels: keys, ...shape, checked: false },
  };
  run.keep({ closeUp });
}

/** The picture is drawn the way it has to look. Nothing is hidden or repaired afterwards. */
export async function drawNear(run: PersonRun): Promise<void> {
  const { read } = run.tools;
  const { story } = run.work;
  const page = story.pages.find((p) => p.closeUp);
  if (!page || run.work.closeUp?.checked) return;
  const place = await read(run.work.drawings[placeName(page.photo)]!);
  const seen = [
    await seenByAi(await read(run.work.cast!.sheetKey)),
    await seenByAi(place),
  ];
  const { expression } = run.film;
  const refused: RefusedNear[] = [];
  run.save({ remarks: null });
  for (;;) {
    run.progress("draw-near");
    let problem = "";
    let way = run.work.closeUp?.way ?? "";
    try {
      if (!run.work.closeUp) {
        const idea = await run.ask<NearIdea>(
          "look",
          NEAR_SCHEMA,
          nearPrompt({ story, page, expression, refused }),
          seen,
        );
        way = idea.way;
        const body = await run.draw(
          drawNearPrompt(story, page, idea),
          seen,
          idea.speaks ? SHEET_SIZE : NEAR_SIZE,
        );
        await keepNear(run, body, idea);
      }
      run.progress("check");
      const closeUp = run.work.closeUp!;
      const check = await run.ask<NearCheck>(
        "look",
        CHECK_NEAR_SCHEMA,
        checkNearPrompt(story, page, expression),
        [seen[0]!, await seenByAi(await read(closeUp.panels.at(-1)!))],
      );
      const wrong =
        check.damaged ||
        !check.samePerson ||
        (expression === "hide" && check.eyeVisible);
      // A matter of taste does not throw away the last picture that may be made.
      if (check.use || (!wrong && run.film.imagesAllowed < 1)) {
        if (!check.use) run.save({ remarks: check.remarks.trim() || null });
        return run.keep({ closeUp: { ...closeUp, checked: true } });
      }
      problem = check.reason;
    } catch (error) {
      if (!(error instanceof NearPictureError)) throw error;
      problem = error.message;
    }
    run.keep({ closeUp: null });
    if (run.film.imagesAllowed < 1)
      throw new Error(`The near picture cannot be used. ${problem}`);
    refused.push({ way, reason: problem });
  }
}
