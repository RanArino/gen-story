// Opens one of the painting pages in an isolated Chrome. The page can reach only this process's
// own file server; Chrome's sandbox stays on because some pages run shaders from an AI.
import { once } from "node:events";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { resolveChromePath } from "../env/chrome.js";

const pageFiles = fileURLToPath(new URL("./page/", import.meta.url));
/** A film that needs longer than this per frame is rejected instead of stalling the computer. */
const FRAME_LIMIT_MS = 8_000;

/** A fault in the motion itself, worded so its author can correct it. */
export class MotionRenderError extends Error {}

/** What a page paints: its scripts, its data and its pictures by name. */
export type StagePage = {
  width: number;
  height: number;
  /** Files in `page/`; the first one is started. */
  scripts: string[];
  /** Served as /film.json. */
  data: unknown;
  pictures: Record<string, Uint8Array>;
};
/** JPEG of one moment. `moment` is handed to the page as it is; `what` names it in errors. */
export type Shoot = (moment: unknown, what: string) => Promise<Buffer>;

export async function withStage<T>(
  { width, height, scripts, data, pictures }: StagePage,
  work: (shoot: Shoot) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  let receive: ((frame: Buffer) => void) | null = null;
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0}</style><canvas id="c" width="${width}" height="${height}"></canvas><script type="module" src="/${scripts[0]}"></script>`;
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
    if (path === "/film.json")
      return send("application/json", JSON.stringify(data));
    if (scripts.includes(path.slice(1)))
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
    return await work(async (moment, what) => {
      signal?.throwIfAborted();
      const arrived = new Promise<Buffer>((done) => (receive = done));
      await step(
        page.evaluate(`window.shoot(${JSON.stringify(moment)}, "/frame")`),
        FRAME_LIMIT_MS,
        what,
      );
      return arrived;
    });
  } finally {
    signal?.removeEventListener("abort", stop);
    await browser.close().catch(() => {});
    server.closeAllConnections();
    server.close();
  }
}
