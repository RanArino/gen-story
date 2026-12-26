// Renders a motion from data and shaders, and joins rendered clips into one film with sound.
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { motionSize, type Motion } from "@gen-story/domain";
import { ffmpeg, run } from "../render/ffmpeg.js";
import { synthesizeMotionSound, type SoundScore } from "./sound.js";
import {
  MotionRenderError,
  withStage,
  type Shoot,
  type StagePage,
} from "./stage.js";

export { MotionRenderError } from "./stage.js";
export const FPS = 30;

export type MotionStage = {
  /** JPEG of one moment. */
  frame(seconds: number): Promise<Buffer>;
};
const motionPage = (
  motion: Motion,
  pictures: Record<string, Uint8Array>,
): StagePage => ({
  ...motionSize(motion.format),
  scripts: ["film.js", "gl.js", "arrival.js"],
  data: motion,
  pictures,
});
const frameAt = (shoot: Shoot, seconds: number) =>
  shoot(seconds, `The frame at ${seconds.toFixed(2)} s`);

/** Pictures are JPEG or PNG bytes already sized to the film, by picture name. */
export async function withMotionStage<T>(
  motion: Motion,
  pictures: Record<string, Uint8Array>,
  work: (stage: MotionStage) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  return withStage(
    motionPage(motion, pictures),
    (shoot) => work({ frame: (seconds) => frameAt(shoot, seconds) }),
    signal,
  );
}

export async function renderMotionStills(
  motion: Motion,
  pictures: Record<string, Uint8Array>,
  times: number[],
  signal?: AbortSignal,
): Promise<Buffer[]> {
  return withMotionStage(
    motion,
    pictures,
    async (stage) => {
      const out: Buffer[] = [];
      for (const time of times) out.push(await stage.frame(time));
      return out;
    },
    signal,
  );
}

async function loudness(path: string): Promise<number> {
  const { stderr } = await run("ffmpeg", [
    "-hide_banner",
    "-nostats",
    "-i",
    path,
    "-af",
    "ebur128",
    "-f",
    "null",
    "-",
  ]);
  const all = [...stderr.matchAll(/^\s+I:\s+(-?[\d.]+) LUFS/gm)];
  return Number(all.at(-1)?.[1] ?? -70);
}

/** One motion on its pictures, played over `seconds`. A film is one or more in a row. */
export type MotionShot = {
  motion: Motion;
  pictures: Record<string, Uint8Array>;
  seconds: number;
};
export type MotionClip = { video: Buffer; poster: Buffer };
export type RenderOptions = {
  signal?: AbortSignal;
  onProgress?: (done: number) => void;
};
export const framesOf = (seconds: number) => Math.round(seconds * FPS);

/** The pictures of one shot without sound. Clips of one film can be joined without a new encode. */
export async function renderMotionClip(
  { motion, pictures, seconds }: MotionShot,
  options: RenderOptions = {},
): Promise<MotionClip> {
  const total = framesOf(seconds);
  let poster: Buffer = Buffer.alloc(0);
  const video = await encodeClip(
    motionPage(motion, pictures),
    total,
    async (shoot, i) => {
      const frame = await frameAt(shoot, (i / total) * motion.seconds);
      if (i === Math.round(total * 0.62)) poster = frame;
      return frame;
    },
    options,
  );
  return { video, poster };
}

/** Paints and encodes `total` frames of one page. */
export async function encodeClip(
  page: StagePage,
  total: number,
  frame: (shoot: Shoot, index: number) => Promise<Buffer>,
  options: RenderOptions = {},
): Promise<Buffer> {
  const folder = await mkdtemp(join(tmpdir(), "gen-story-motion-"));
  const path = join(folder, "clip.mp4");
  try {
    const encoder = spawn(
      "ffmpeg",
      [
        ...["-y", "-v", "error", "-f", "image2pipe", "-c:v", "mjpeg"],
        ...["-framerate", `${FPS}`, "-i", "-"],
        "-vf",
        "scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p",
        ...["-c:v", "libx264", "-preset", "medium", "-crf", "18"],
        ...["-color_primaries", "bt709", "-color_trc", "bt709"],
        ...["-colorspace", "bt709", "-video_track_timescale", "30000", path],
      ],
      { stdio: ["pipe", "ignore", "pipe"] },
    );
    let complaint = "";
    encoder.stderr.on("data", (d: Buffer) => (complaint += d.toString()));
    encoder.stdin.on("error", () => {});
    const closed = once(encoder, "close") as Promise<[number]>;
    try {
      await withStage(
        page,
        async (shoot) => {
          for (let i = 0; i < total; i++) {
            if (!encoder.stdin.write(await frame(shoot, i)))
              await Promise.race([once(encoder.stdin, "drain"), closed]);
            if (i % FPS === 0) options.onProgress?.(i / total);
          }
        },
        options.signal,
      );
      encoder.stdin.end();
    } catch (error) {
      encoder.kill("SIGKILL");
      await closed;
      throw error;
    }
    const [code] = await closed;
    if (code !== 0)
      throw new Error(
        `The film could not be encoded: ${complaint.slice(0, 500)}`,
      );
    return await readFile(path);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Joins the clips and lays one sound track at -18 LUFS over them; decodes the result to check it. */
export async function joinMotionClips(
  clips: Uint8Array[],
  shots: { motion: SoundScore; seconds: number }[],
): Promise<Buffer> {
  const folder = await mkdtemp(join(tmpdir(), "gen-story-motion-"));
  const file = (name: string) => join(folder, name);
  const total = shots.reduce((sum, s) => sum + framesOf(s.seconds), 0);
  try {
    // The sound follows the frames, so rounding cannot add up over many scenes.
    await writeFile(
      file("raw.wav"),
      synthesizeMotionSound(
        shots.map(({ motion, seconds }) => ({
          motion,
          seconds: framesOf(seconds) / FPS,
        })),
      ),
    );
    const heard = await loudness(file("raw.wav"));
    if (heard <= -60)
      throw new MotionRenderError("The film has no audible sound.");
    for (const [i, clip] of clips.entries())
      await writeFile(file(`${i}.mp4`), clip);
    await writeFile(
      file("clips.txt"),
      clips.map((_, i) => `file '${i}.mp4'\n`).join(""),
    );
    await ffmpeg([
      ...["-f", "concat", "-i", file("clips.txt"), "-i", file("raw.wav")],
      ...["-map", "0:v", "-map", "1:a", "-c:v", "copy"],
      "-af",
      `volume=${(-18 - heard).toFixed(2)}dB,alimiter=limit=0.79:attack=2:release=80:level=false`,
      ...["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"],
      ...["-t", `${total / FPS}`, file("film.mp4")],
    ]);
    const probe = await run("ffmpeg", [
      ...["-v", "error", "-xerror", "-i", file("film.mp4"), "-map", "0:v"],
      ...["-f", "null", "-progress", "pipe:1", "-"],
    ]);
    const frames = Number(
      [...probe.stdout.toString().matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1],
    );
    if (probe.code !== 0 || frames !== total)
      throw new Error(
        `The finished film is incomplete (${frames} of ${total} frames).`,
      );
    return await readFile(file("film.mp4"));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
