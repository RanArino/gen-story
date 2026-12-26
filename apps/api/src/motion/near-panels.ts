// The near picture is drawn three times side by side: resting, speaking, afterwards. Here the
// three are laid exactly on each other, and the only part that may differ is found: the mouth.
import sharp from "sharp";
import type { CloseUpPicture } from "@gen-story/domain";

export type NearPanels = Pick<CloseUpPicture, "width" | "height" | "mouth"> & {
  panels: Buffer[];
};
/** A fault of the drawing itself, in words for the next attempt. */
export class NearPictureError extends Error {}

/** Border between the panels that is left out on every side, as a share of the panel's width. */
const RIM = 0.03;
/** Pixels a panel may lie away from its third of the sheet. */
const DRIFT = { x: 24, y: 12 };
/** Mean difference (0..255) of what should be the same. Redrawing by hand stays below it. */
const SAME = 12;
/** The mouth may take up this share of the panel. */
const MOUTH = { width: 0.7, height: 0.35 };
const CELLS = 24;

type Grey = { data: Buffer; width: number; height: number };
const at = (g: Grey, x: number, y: number) => g.data[y * g.width + x]!;

/**
 * How far two panels are apart: the mean of the smaller nine tenths, so that the mouth does not
 * decide. In flat colours many positions look the same there; then the whole picture counts.
 */
function apart(grey: Grey, wide: number, dx: number, dy: number) {
  const rim = Math.round(wide * RIM) + DRIFT.x;
  const all: number[] = [];
  for (let y = 40; y < grey.height - 40; y += 7)
    for (let x = rim; x < wide - rim; x += 7)
      all.push(Math.abs(at(grey, x, y) - at(grey, x + dx, y + dy)));
  all.sort((a, b) => a - b);
  const mean = (list: number[]) =>
    list.reduce((sum, v) => sum + v, 0) / list.length;
  const most = mean(all.slice(0, Math.floor(all.length * 0.9)));
  return { most, score: most + 0.1 * mean(all) };
}

export async function cutNearPanels(body: Uint8Array): Promise<NearPanels> {
  const whole = sharp(Buffer.from(body)).flatten({ background: "#ffffff" });
  const { data, info } = await whole
    .clone()
    .greyscale()
    .blur(1.2)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const grey: Grey = { data, width: info.width, height: info.height };
  const wide = Math.floor(info.width / 3);
  const shifts = [{ dx: 0, dy: 0 }];
  for (const panel of [1, 2]) {
    let best = { score: Infinity, most: 0, dx: 0, dy: 0 };
    const look = (dx: number, dy: number) => {
      const found = apart(grey, wide, dx, dy);
      const away = Math.abs(dx - panel * wide) + Math.abs(dy);
      const score = found.score + away * 0.002;
      if (score < best.score) best = { most: found.most, score, dx, dy };
    };
    for (let x = -DRIFT.x; x <= DRIFT.x; x += 3)
      for (let y = -DRIFT.y; y <= DRIFT.y; y += 3) look(panel * wide + x, y);
    const { dx, dy } = best;
    for (let x = -2; x <= 2; x++)
      for (let y = -2; y <= 2; y++) look(dx + x, dy + y);
    if (best.most > SAME)
      throw new NearPictureError(
        `Panel ${panel + 1} differs from panel 1 in more than the mouth. Framing, position, size, light and every line have to be identical.`,
      );
    shifts.push(best);
  }
  const rim = Math.round(wide * RIM);
  const left = rim + Math.max(0, ...shifts.map((s, i) => i * wide - s.dx));
  const right =
    wide - rim - Math.max(0, ...shifts.map((s, i) => s.dx - i * wide));
  const top = rim + Math.max(0, ...shifts.map((s) => -s.dy));
  const bottom = info.height - rim - Math.max(0, ...shifts.map((s) => s.dy));
  const [width, height] = [right - left, bottom - top];

  // Where the panels differ, in cells about as wide as high.
  const rows = Math.round((CELLS * height) / width);
  const size = width / CELLS;
  const cells = Array.from({ length: rows * CELLS }, (_, i) => {
    const [cx, cy] = [(i % CELLS) * size, Math.floor(i / CELLS) * size];
    let [sum, n] = [0, 0];
    for (let y = 0; y < size; y += 2)
      for (let x = 0; x < size; x += 2) {
        const px = Math.min(right - 1, Math.floor(left + cx + x));
        const py = Math.min(bottom - 1, Math.floor(top + cy + y));
        const first = at(grey, px, py);
        for (const { dx, dy } of shifts.slice(1))
          sum += Math.abs(first - at(grey, px + dx, py + dy));
        n += 2;
      }
    return sum / n;
  });
  const usual = [...cells].sort((a, b) => a - b)[cells.length >> 1]!;
  const peak = cells.indexOf(Math.max(...cells));
  const limit = usual + (cells[peak]! - usual) * 0.3;
  if (cells[peak]! < usual + 4)
    throw new NearPictureError(
      "The mouth is the same in all three panels. It has to be closed, slightly open, and at rest again.",
    );
  const part = new Set([peak]);
  for (const cell of part) {
    const [x, y] = [cell % CELLS, Math.floor(cell / CELLS)];
    for (let v = -1; v <= 1; v++)
      for (let u = -1; u <= 1; u++) {
        const [a, b] = [x + u, y + v];
        const next = b * CELLS + a;
        if (a >= 0 && b >= 0 && a < CELLS && b < rows && cells[next]! > limit)
          part.add(next);
      }
  }
  const xs = [...part].map((c) => c % CELLS);
  const ys = [...part].map((c) => Math.floor(c / CELLS));
  const mouth: NonNullable<CloseUpPicture["mouth"]> = [
    Math.max(0, (Math.min(...xs) - 1) / CELLS),
    Math.max(0, (Math.min(...ys) - 1) / rows),
    Math.min(1, (Math.max(...xs) + 2) / CELLS),
    Math.min(1, (Math.max(...ys) + 2) / rows),
  ];
  if (mouth[2] - mouth[0] > MOUTH.width || mouth[3] - mouth[1] > MOUTH.height)
    throw new NearPictureError(
      "The three panels differ in more than the mouth. Only the lips may change.",
    );
  const panels = await Promise.all(
    shifts.map(({ dx, dy }) =>
      whole
        .clone()
        .extract({ left: left + dx, top: top + dy, width, height })
        .png()
        .toBuffer(),
    ),
  );
  return { panels, width, height, mouth };
}
