// Cuts the drawn row of five poses into single transparent drawings. The person's own pixels stay
// as drawn; only haze that the image model left around them is taken away.
import {
  eachPose,
  POSES,
  type PoseName,
  type PoseShape,
} from "@gen-story/domain";
import sharp from "sharp";

type Pixels = { data: Buffer; width: number; height: number };
type Box = { left: number; right: number; top: number; bottom: number };
export type CutPose = PoseShape & { body: Buffer };

/** A fault of the drawing itself, in words for the next attempt. */
export class PoseSheetError extends Error {}

const PAD = 24;
/** Share of the body, from the top, that is surely head and neck. */
const HEAD = 0.16;

async function pixels(body: Uint8Array): Promise<Pixels> {
  const { data, info } = await sharp(Buffer.from(body))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Pale, half transparent haze instead of nothing. Returns a copy without it. */
export function withoutHaze(sheet: Pixels): Pixels {
  const { data, width, height } = sheet;
  const count = width * height;
  let sum = 0;
  let clear = 0;
  for (let i = 0; i < count; i++)
    if (data[i * 4 + 3]! < 215) {
      sum += data[i * 4 + 3]!;
      clear++;
    }
  if (clear < count * 0.2)
    throw new PoseSheetError(
      "The background is painted. It has to be genuinely transparent.",
    );
  if (sum / clear <= 60) return sheet;
  const out = Buffer.from(data);
  const alpha = (i: number) => data[i * 4 + 3]!;
  const blue = (i: number) => data[i * 4 + 2]!;
  // Steps that may still be taken through opaque white, which is the rim of the haze.
  const REACH = 8;
  const seen = new Uint8Array(count);
  const todo: number[] = [];
  const visit = (x: number, y: number, left: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = y * width + x;
    const reach = alpha(i) < 236 ? REACH : blue(i) > 196 ? left - 1 : 0;
    if (reach > seen[i]!) {
      seen[i] = reach;
      todo.push(i);
    }
  };
  for (let x = 0; x < width; x++) {
    visit(x, 0, 0);
    visit(x, height - 1, 0);
  }
  for (let y = 0; y < height; y++) {
    visit(0, y, 0);
    visit(width - 1, y, 0);
  }
  // Gaps closed off by the body, such as between arm and side.
  for (let i = 0; i < count; i++)
    if (alpha(i) < 205) visit(i % width, (i / width) | 0, 0);
  while (todo.length) {
    const i = todo.pop()!;
    const [x, y, left] = [i % width, (i / width) | 0, seen[i]!];
    visit(x - 1, y, left);
    visit(x + 1, y, left);
    visit(x, y - 1, left);
    visit(x, y + 1, left);
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      let edge = false;
      for (let v = -2; v <= 2 && !edge; v++)
        for (let u = -2; u <= 2 && !edge; u++) {
          const [a, b] = [x + u, y + v];
          edge =
            a >= 0 &&
            b >= 0 &&
            a < width &&
            b < height &&
            seen[b * width + a]! > 0;
        }
      if (!edge) {
        out[i * 4 + 3] = 255;
        continue;
      }
      // The rim is a mixture of the drawing and white.
      const k =
        alpha(i) < 205 ? 0 : Math.min(1, Math.max(0, (205 - blue(i)) / 95));
      for (let c = 0; c < 3; c++)
        out[i * 4 + c] =
          k > 0.02
            ? Math.min(255, Math.max(0, (data[i * 4 + c]! - (1 - k) * 249) / k))
            : 0;
      out[i * 4 + 3] = Math.round(k * 255);
    }
  return { data: out, width, height };
}

/** Separate figures: runs of columns that contain ink. */
function figures({ data, width, height }: Pixels): Box[] {
  const inked = (x: number, y: number) => data[(y * width + x) * 4 + 3]! > 128;
  const runs: Box[] = [];
  let left = -1;
  for (let x = 0; x <= width; x++) {
    let ink = 0;
    if (x < width) for (let y = 0; y < height; y++) if (inked(x, y)) ink++;
    if (ink > 3 && left < 0) left = x;
    if (ink <= 3 && left >= 0) {
      let [top, bottom] = [height, 0];
      for (let y = 0; y < height; y++)
        for (let k = left; k < x; k++)
          if (inked(k, y)) {
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
      runs.push({ left, right: x, top, bottom });
      left = -1;
    }
  }
  return runs.filter((r) => r.bottom - r.top > height * 0.3);
}

export async function cutPoses(
  body: Uint8Array,
): Promise<Record<PoseName, CutPose>> {
  const sheet = withoutHaze(await pixels(body));
  const boxes = figures(sheet);
  if (boxes.length !== POSES.length)
    throw new PoseSheetError(
      `${boxes.length} separate figures are visible instead of ${POSES.length}. They need clear empty space between them.`,
    );
  const heights = boxes.map((b) => b.bottom - b.top);
  if (Math.max(...heights) > Math.min(...heights) * 1.1)
    throw new PoseSheetError(
      `The figures are ${heights.join(", ")} pixels tall. All five have to be drawn at the same scale.`,
    );
  if (boxes.some((b) => b.top < 2 || b.bottom > sheet.height - 3))
    throw new PoseSheetError(
      "A figure is cut off by the edge of the picture. All five have to be shown from hair to shoes.",
    );
  // At most halfway to a neighbour, whose arm would otherwise be cut out with this figure.
  const halfway = (a: Box, b: Box) => Math.floor((a.right + b.left) / 2);
  const cut = boxes.map(async (box, i) => {
    const [before, after] = [boxes[i - 1], boxes[i + 1]];
    const left = Math.max(before ? halfway(before, box) : 0, box.left - PAD);
    const right = Math.min(
      after ? halfway(box, after) : sheet.width,
      box.right + PAD,
    );
    const top = Math.max(0, box.top - PAD);
    const width = right - left;
    const height = Math.min(sheet.height, box.bottom + PAD) - top;
    const tall = box.bottom - box.top;
    // The point on the ground under the head, so a change of pose does not make them jump.
    let [sum, n] = [0, 0];
    for (let y = box.top; y < box.top + tall * HEAD; y++)
      for (let x = box.left; x < box.right; x++)
        if (sheet.data[(y * sheet.width + x) * 4 + 3]! > 128) {
          sum += x;
          n++;
        }
    return {
      ...{ width, height, tall },
      x: Math.round(sum / n - left),
      y: box.bottom - top,
      body: await sharp(sheet.data, {
        raw: { width: sheet.width, height: sheet.height, channels: 4 },
      })
        .extract({ left, top, width, height })
        .png()
        .toBuffer(),
    };
  });
  const poses = await Promise.all(cut);
  return eachPose((_, i) => poses[i]!);
}

/** The poses side by side at one height, on a plain ground, to be looked at. */
export async function poseRow(
  poses: Record<PoseName, CutPose>,
  background = "#e8e0d0",
): Promise<Buffer> {
  const all = POSES.map((name) => ({
    ...poses[name],
    k: 720 / poses[name].tall,
  }));
  const most = (of: (p: (typeof all)[number]) => number) =>
    Math.ceil(Math.max(...all.map(of)));
  const half = most((p) => Math.max(p.x, p.width - p.x) * p.k) + 2;
  const ground = most((p) => p.y * p.k) + 2;
  const layers = await Promise.all(
    all.map(async ({ body, width, height, x, y, k }, i) => ({
      input: await sharp(body)
        .resize(Math.round(width * k), Math.round(height * k))
        .toBuffer(),
      left: Math.round(half * (2 * i + 1) - x * k),
      top: Math.round(ground - y * k),
    })),
  );
  return sharp({
    create: {
      width: half * 2 * POSES.length,
      height: ground + most((p) => (p.height - p.y) * p.k) + 2,
      channels: 3,
      background,
    },
  })
    .composite(layers)
    .jpeg({ quality: 90 })
    .toBuffer();
}
