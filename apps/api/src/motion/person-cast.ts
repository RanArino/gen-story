// Draws the invented person: one sheet with four sides, then the five poses the film moves with.
import {
  eachPose,
  POSES,
  type FaceChoice,
  type PersonCast,
  type PoseName,
  type Story,
} from "@gen-story/domain";
import { seenByAi } from "./pictures";
import {
  checkPosesPrompt,
  posesPrompt,
  recastPrompt,
  sheetPrompt,
  techniquePrompt,
  type KnownPerson,
} from "./person-prompts";
import { cutPoses, PoseSheetError, poseRow, type CutPose } from "./pose-sheet";
import type { PersonRun } from "./person-run";
import {
  CHECK_POSES_SCHEMA,
  RECAST_SCHEMA,
  TECHNIQUE_SCHEMA,
} from "./response-schemas";

export const SHEET_SIZE = { width: 1536, height: 1024 };

export async function knownPerson(run: PersonRun): Promise<KnownPerson | null> {
  const { character } = run.film;
  const saved = character && (await run.tools.characters.get(character));
  return saved
    ? { ...saved, techniques: saved.styles.map((s) => s.technique) }
    : null;
}

async function keepPoses(
  run: PersonRun,
  sheetKey: string,
  cut: Record<PoseName, CutPose>,
) {
  const poses = {} as NonNullable<PersonCast["poses"]>;
  for (const name of POSES) {
    const { body, ...shape } = cut[name];
    poses[name] = { ...shape, key: await run.put(`pose-${name}.png`, body) };
  }
  run.keep({ cast: { sheetKey, poses } });
}

/** Takes from the saved person what this film can use, so that it is not drawn again. */
export async function takeSaved(run: PersonRun): Promise<void> {
  const { character } = run.film;
  const { story, cast } = run.work;
  if (!character || cast?.poses) return;
  const { characters } = run.tools;
  const saved = await characters.get(character);
  if (!saved || saved.figure !== story.figure) return;
  const sheetKey =
    cast?.sheetKey ??
    (await run.put("person.png", await characters.sheet(character)));
  const style = saved.styles.find((s) => s.technique === story.technique);
  if (!style) return run.keep({ cast: { sheetKey, poses: null } });
  const bodies = await characters.poses(character, style.id);
  await keepPoses(
    run,
    sheetKey,
    eachPose((n) => ({ ...style.poses[n], body: Buffer.from(bodies[n]) })),
  );
}

/** The accepted person can be used in other films. */
export async function savePerson(run: PersonRun): Promise<void> {
  const { characters, read } = run.tools;
  const { character } = run.film;
  const { story, cast } = run.work;
  if (!cast?.poses) return;
  const saved = character ? await characters.get(character) : null;
  const same = saved?.figure === story.figure ? saved : null;
  if (same?.styles.some((s) => s.technique === story.technique)) return;
  const { look, technique, who, figure } = story;
  const { poses } = cast;
  const bodies = await Promise.all(POSES.map((name) => read(poses[name].key)));
  const style = {
    ...{ look, technique },
    poses: eachPose((name) => {
      const { key: _, ...shape } = poses[name];
      return shape;
    }),
    bodies: eachPose((_, i) => bodies[i]!),
  };
  if (same) return characters.addStyle(same.slug, style);
  run.saveFilm({
    character: await characters.save(
      `${run.piece.plan!.slug}-person`,
      { who, figure, savedAt: new Date().toISOString() },
      await read(cast.sheetKey),
      style,
    ),
  });
}

/** The person has to look as if drawn by the same hand as the places that exist already. */
async function followDrawing(run: PersonRun): Promise<void> {
  const [first] = Object.values(run.work.drawings);
  if (!first || run.film.pending || run.piece.imagesMade > 0) return;
  const person = await knownPerson(run);
  const { look, technique } = await run.ask<Pick<Story, "look" | "technique">>(
    "look",
    TECHNIQUE_SCHEMA,
    techniquePrompt(person?.techniques ?? []),
    [await seenByAi(await run.tools.read(first))],
  );
  if (!technique.trim()) return;
  run.keep({ story: { ...run.work.story, look, technique } });
  await takeSaved(run);
}

/** The creator wants another person, or the same one drawn differently. */
async function prepareChange(run: PersonRun): Promise<void> {
  const request = run.piece.request!;
  const { work } = run;
  const answer = await run.ask<
    Pick<Story, "who" | "figure" | "look" | "technique"> & { said: string }
  >("look", RECAST_SCHEMA, recastPrompt(work.story, request), [
    await seenByAi(await run.tools.read(work.cast!.sheetKey)),
  ]);
  const { said, ...changed } = answer;
  const story = { ...work.story, ...changed };
  const other = story.figure !== work.story.figure;
  run.saveFilm({
    pending: {
      ...{ ...work, story, request, reply: said, wishes: [] },
      cast: other ? null : { sheetKey: work.cast!.sheetKey, poses: null },
    },
  });
}

type PosesSeen = {
  soles: ("left" | "right" | "none")[];
  eyeVisible: boolean;
  faults: string[];
  remarks: string;
};
/** The AI says what it sees; asked for a verdict, it mixes up left and right and wastes images. */
function poseProblems(seen: PosesSeen, expression: FaceChoice): string[] {
  const [a, b] = seen.soles;
  return [
    ...(a === b
      ? ["Poses 1 and 2 must be opposite steps: a different foot is lifted."]
      : []),
    ...(seen.eyeVisible && expression === "hide"
      ? ["No eye may be visible; in pose 5 turn the head a little less."]
      : []),
    ...seen.faults,
  ];
}

export async function castPerson(run: PersonRun): Promise<void> {
  run.progress("draw-person");
  const { read } = run.tools;
  const { request } = run.piece;
  if (request && run.film.pending?.request !== request && !run.piece.videoKey)
    await prepareChange(run);
  await followDrawing(run);
  if (run.work.cast?.poses) return;

  const wish = run.film.pending?.request ?? null;
  if (!run.work.cast) {
    const [first] = Object.values(run.work.drawings);
    const style = first ? [await seenByAi(await read(first))] : [];
    const body = await run.draw(
      sheetPrompt(run.work.story, style.length > 0, wish),
      style,
      SHEET_SIZE,
    );
    run.keep({
      cast: { sheetKey: await run.put("person.png", body), poses: null },
    });
  }
  const { sheetKey } = run.work.cast!;
  const sheet = await read(sheetKey);
  let correction = "";
  let remarks: string | null = null;
  run.save({ remarks: null });
  for (;;) {
    run.progress("draw-person");
    const drawn = await run.draw(
      posesPrompt(run.work.story, wish, correction),
      [sheet],
      SHEET_SIZE,
    );
    try {
      const cut = await cutPoses(drawn);
      await keepPoses(run, sheetKey, cut);
      run.progress("check");
      const check = await run.ask<PosesSeen>(
        "look",
        CHECK_POSES_SCHEMA,
        checkPosesPrompt(run.work.story),
        [await seenByAi(sheet), await poseRow(cut)],
      );
      const problems = poseProblems(check, run.film.expression);
      if (!problems.length) return;
      correction = problems.join(" ");
      remarks = check.remarks.trim() || null;
    } catch (error) {
      if (!(error instanceof PoseSheetError)) throw error;
      correction = error.message;
    }
    if (run.film.imagesAllowed > 0) continue;
    if (!run.work.cast!.poses)
      throw new Error(`The poses cannot be used. ${correction}`);
    // The creator looks at them and decides.
    return run.save({ remarks });
  }
}
