// Renders a motion in an isolated Chrome page and encodes it. The page can reach only this
// process's own file server; Chrome's sandbox stays on because shaders come from an AI.
import { once } from "node:events";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { motionSize, type Motion } from "@gen-story/domain";
import { resolveChromePath } from "../env/chrome.js";
import { ffmpeg, run } from "../render/ffmpeg.js";
import { synthesizeMotionSound } from "./sound.js";

const FPS = 30;
const pageFiles = fileURLToPath(new URL("./page/", import.meta.url));
/** A film that needs longer than this per frame is rejected instead of stalling the computer. */
const FRAME_LIMIT_MS = 8_000;

/** A fault in the motion itself, worded so its author can correct it. */
export class MotionRenderError extends Error {}

export type MotionStage = {
  /** JPEG of one moment. */
  frame(seconds: number): Promise<Buffer>;
};

/** Pictures are JPEG or PNG bytes already sized to the film, by picture name. */
export async function withMotionStage<T>(
  motion: Motion,
  pictures: Record<string, Uint8Array>,
  work: (stage: MotionStage) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const { width, height } = motionSize(motion.format);
  let receive: ((frame: Buffer) => void) | null = null;
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0}</style><canvas id="c" width="${width}" height="${height}"></canvas><script type="module" src="/film.js"></script>`;
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (req.method === "POST" && path === "/frame") {
      const parts: Buffer[] = [];
      req.on("data", (d: Buffer) => parts.push(d));
      req.on("end", () => {
        receive?.(Buffer.concat(parts));
        res.end();
      });
      return;
    }
    const send = (type: string, body: string | Uint8Array) => {
      res.writeHead(200, { "content-type": type });
      res.end(body);
    };
    if (path === "/") return send("text/html", html);
    if (path === "/motion.json")
      return send("application/json", JSON.stringify(motion));
    if (["/film.js", "/gl.js", "/arrival.js"].includes(path))
      return send("text/javascript", readFileSync(join(pageFiles, path)));
    const picture = path.startsWith("/picture/")
      ? pictures[path.slice(9)]
      : undefined;
    if (picture) return send("application/octet-stream", picture);
    res.writeHead(404);
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await puppeteer.launch({
    executablePath: resolveChromePath(),
    headless: true,
    args: [
      ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
      "--ignore-gpu-blocklist",
      "--force-color-profile=srgb",
      "--mute-audio",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ],
  });
  const stop = () => void browser.close().catch(() => {});
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const page = await browser.newPage();
    // A shader stuck on the GPU never answers, so every step has its own deadline.
    const step = async <R>(
      job: Promise<R>,
      ms: number,
      what: string,
    ): Promise<R> => {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new MotionRenderError(
                `${what} took longer than ${ms / 1000} seconds. Make the shader lighter.`,
              ),
            ),
          ms,
        );
      });
      job.catch(() => {});
      try {
        return await Promise.race([job, late]);
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof MotionRenderError) throw error;
        const text = error instanceof Error ? error.message : String(error);
        throw new MotionRenderError(text.split("\n    at ")[0]!.slice(0, 4000));
      } finally {
        clearTimeout(timer);
      }
    };
    await page.goto(origin, { waitUntil: "load" });
    await step(page.evaluate("window.start()"), 90_000, "Preparing the film");
    return await work({
      frame: async (seconds) => {
        signal?.throwIfAborted();
        const arrived = new Promise<Buffer>((done) => (receive = done));
        await step(
          page.evaluate(`window.shoot(${seconds}, "/frame")`),
          FRAME_LIMIT_MS,
          `The frame at ${seconds.toFixed(2)} s`,
        );
        return arrived;
      },
    });
  } finally {
    signal?.removeEventListener("abort", stop);
    await browser.close().catch(() => {});
    server.closeAllConnections();
    server.close();
  }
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
type RenderOptions = {
  signal?: AbortSignal;
  onProgress?: (done: number) => void;
};
const framesOf = (seconds: number) => Math.round(seconds * FPS);

/** The pictures of one shot without sound. Clips of one film can be joined without a new encode. */
export async function renderMotionClip(
  { motion, pictures, seconds }: MotionShot,
  options: RenderOptions = {},
): Promise<MotionClip> {
  const folder = await mkdtemp(join(tmpdir(), "gen-story-motion-"));
  const path = join(folder, "clip.mp4");
  const total = framesOf(seconds);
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
    let poster: Buffer = Buffer.alloc(0);
    try {
      await withMotionStage(
        motion,
        pictures,
        async (stage) => {
          for (let i = 0; i < total; i++) {
            const frame = await stage.frame((i / total) * motion.seconds);
            if (i === Math.round(total * 0.62)) poster = frame;
            if (!encoder.stdin.write(frame))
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
    return { video: await readFile(path), poster };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Joins the clips and lays one sound track at -18 LUFS over them; decodes the result to check it. */
export async function joinMotionClips(
  clips: Uint8Array[],
  shots: Pick<MotionShot, "motion" | "seconds">[],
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
