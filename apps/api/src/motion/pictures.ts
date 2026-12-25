// Pictures for the renderer and measuring aids for the AI. A photo is only turned upright and
// scaled as a whole: when its shape differs from the film it lies on plain paper, never cut.
import sharp from "sharp";
import { motionSize, type Motion, type MotionParam } from "@gen-story/domain";
import { convertHeicToJpeg } from "../images/image-metadata";

const PAPER = "#f1ece2";
type Size = { width: number; height: number };
type Rect = Size & { left: number; top: number };

export async function uprightJpeg(
  body: Uint8Array,
  mimeType: string,
): Promise<Buffer> {
  const readable = /hei[cf]/i.test(mimeType)
    ? await convertHeicToJpeg(body)
    : body;
  return sharp(Buffer.from(readable))
    .rotate()
    .flatten({ background: PAPER })
    .jpeg({ quality: 97 })
    .toBuffer();
}

export const pictureSize = async (body: Uint8Array): Promise<Size> => {
  const { width, height } = await sharp(Buffer.from(body)).metadata();
  if (!width || !height) throw new Error("A photo cannot be read.");
  return { width, height };
};

/** True when both show about the same proportions, so one can turn into the other. */
export async function sameShape(a: Uint8Array, b: Uint8Array) {
  const [x, y] = await Promise.all([pictureSize(a), pictureSize(b)]);
  return Math.abs((x.width * y.height) / (x.height * y.width) - 1) < 0.05;
}

/** Where a whole photo lies on the sheet. Rounding differences under 1% fill the sheet. */
export function photoRect(photo: Size, sheet: Size): Rect {
  const ratio = photo.width / photo.height / (sheet.width / sheet.height);
  if (Math.abs(ratio - 1) < 0.01) return { ...sheet, left: 0, top: 0 };
  const scale = Math.min(
    sheet.width / photo.width,
    sheet.height / photo.height,
  );
  const width = Math.round(photo.width * scale);
  const height = Math.round(photo.height * scale);
  return {
    width,
    height,
    left: Math.floor((sheet.width - width) / 2),
    top: Math.floor((sheet.height - height) / 2),
  };
}

export async function motionFormat(photo: Uint8Array) {
  const { width, height } = await pictureSize(photo);
  return width > height ? ("landscape" as const) : ("portrait" as const);
}

async function onSheet(body: Uint8Array, sheet: Size, rect: Rect) {
  const picture = await sharp(Buffer.from(body))
    .resize(rect.width, rect.height, { fit: "cover" })
    .toBuffer();
  return sharp({ create: { ...sheet, channels: 3, background: PAPER } })
    .composite([{ input: picture, left: rect.left, top: rect.top }])
    .jpeg({ quality: 95 })
    .toBuffer();
}

/** What a film shows before its first photo. */
export async function paperSheet(format: Motion["format"]): Promise<Buffer> {
  return sharp({
    create: { ...motionSize(format), channels: 3, background: PAPER },
  })
    .jpeg()
    .toBuffer();
}

/** The photo at up to twice the film's size, so a slow zoom stays sharp. */
export async function photoSheet(
  photo: Uint8Array,
  format: Motion["format"],
): Promise<Buffer> {
  const film = motionSize(format);
  const size = await pictureSize(photo);
  const fit = photoRect(size, film);
  const scale = Math.min(2, Math.max(1, size.width / fit.width));
  const sheet = {
    width: Math.round(film.width * scale),
    height: Math.round(film.height * scale),
  };
  return onSheet(photo, sheet, photoRect(size, sheet));
}

/** A drawing that covers the whole sheet, or an earlier illustration laid where its photo lies. */
export async function drawingSheet(
  drawing: Uint8Array,
  format: Motion["format"],
  over: Uint8Array | null,
): Promise<Buffer> {
  const film = motionSize(format);
  const sheet = { width: film.width * 1.5, height: film.height * 1.5 };
  return onSheet(
    drawing,
    sheet,
    over
      ? photoRect(await pictureSize(over), sheet)
      : { ...sheet, left: 0, top: 0 },
  );
}

/** A whole picture in its own shape, small enough to send to the AI. */
export async function seenByAi(body: Uint8Array, longest = 1200) {
  return sharp(Buffer.from(body))
    .resize(longest, longest, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: PAPER })
    .jpeg({ quality: 88 })
    .toBuffer();
}

/** A size in words, such as "1152x1536 (portrait 3:4)". */
export function pictureSizeText({ width, height }: Size): string {
  const divide = (a: number, b: number): number => (b ? divide(b, a % b) : a);
  const by = divide(width, height);
  const shape =
    width === height ? "square" : width < height ? "portrait" : "landscape";
  return `${width}x${height} (${shape} ${width / by}:${height / by})`;
}

/** About 1.8 megapixels in the photo's own shape, up to 16:9 either way. */
export async function drawingSize(photo: Uint8Array): Promise<Size> {
  const { width, height } = await pictureSize(photo);
  const aspect = Math.min(16 / 9, Math.max(9 / 16, width / height));
  const sixteens = (v: number) => Math.round(v / 16) * 16;
  const tall = Math.sqrt((1152 * 1536) / aspect);
  return { width: sixteens(tall * aspect), height: sixteens(tall) };
}

const svg = (size: Size, body: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" font-family="Helvetica, Arial, sans-serif">${body}</svg>`,
  );
const label = (x: number, y: number, text: string, size = 20) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="#fff" stroke="#000" stroke-width="4" paint-order="stroke">${text}</text>`;

/** A part of a picture, or all of it, at the size in which positions are measured. */
export async function partOf(body: Uint8Array, part: Rect | null, size: Size) {
  const picture = sharp(Buffer.from(body));
  if (part)
    picture.extract({
      left: Math.round(part.left),
      top: Math.round(part.top),
      width: Math.round(part.width),
      height: Math.round(part.height),
    });
  return picture
    .resize(size.width, size.height, { fit: "fill" })
    .jpeg({ quality: 88 })
    .toBuffer();
}
export async function filmSized(body: Uint8Array, format: Motion["format"]) {
  return partOf(body, null, motionSize(format));
}

/** The picture with a coordinate grid, for measuring. */
export async function gridSheet(body: Uint8Array, format: Motion["format"]) {
  return gridOn(body, motionSize(format));
}
export async function gridOn(body: Uint8Array, size: Size): Promise<Buffer> {
  let lines = "";
  for (let x = 0; x < size.width; x += 50)
    lines += `<path d="M${x} 0V${size.height}" stroke="${x % 100 ? "#fff5" : "#ff3b30"}" stroke-width="1"/>`;
  for (let y = 0; y < size.height; y += 50)
    lines += `<path d="M0 ${y}H${size.width}" stroke="${y % 100 ? "#fff5" : "#ff3b30"}" stroke-width="1"/>`;
  for (let x = 100; x < size.width; x += 100)
    for (let y = 0; y < size.height; y += 400)
      lines += label(x + 3, y + 20, `${x}`);
  for (let y = 100; y < size.height; y += 100)
    for (let x = 0; x < size.width; x += 400)
      lines += label(x + 3, y - 4, `y${y}`);
  return sharp(await partOf(body, null, size))
    .composite([{ input: svg(size, lines) }])
    .jpeg({ quality: 88 })
    .toBuffer();
}

const COLORS = ["#ff3b30", "#00c7ff", "#ffd60a", "#34e05f", "#ff5fd2"];
function drawParam(p: MotionParam, color: string): string {
  const line = (points: number[], close = false) =>
    `<path d="M${points.map((v) => Math.round(v)).join(" ")}${close ? "Z" : ""}" fill="none" stroke="${color}" stroke-width="3"/>`;
  const dot = (x: number, y: number, text: string) =>
    `<circle cx="${x}" cy="${y}" r="7" fill="none" stroke="${color}" stroke-width="3"/><path d="M${x - 12} ${y}h24M${x} ${y - 12}v24" stroke="${color}"/>${label(x + 10, y - 8, text, 18)}`;
  return p.values
    .map((row, i) => {
      if (p.kind === "point") return dot(row[0]!, row[1]!, p.name);
      if (p.kind === "points")
        return dot(row[0]!, row[1]!, i ? `${i}` : `${p.name} 0`);
      if (p.kind === "track") return dot(row[1]!, row[2]!, `${p.name} ${i}`);
      if (p.kind === "paths")
        return (
          line(row.slice(3)) +
          label(row[3]!, row[4]!, i ? `${i}` : `${p.name} 0`, 18)
        );
      if (p.kind === "areas")
        return line(row, true) + label(row[0]!, row[1]!, `${p.name} ${i}`, 18);
      return "";
    })
    .join("");
}

/** The measured params drawn over the picture they belong to, or null when it has none. */
export async function placementSheet(
  body: Uint8Array,
  motion: Motion,
  picture: string,
): Promise<Buffer | null> {
  const own = motion.params.filter((p) => p.picture === picture);
  const marks = own.map((p, i) => drawParam(p, COLORS[i % COLORS.length]!));
  if (!marks.some(Boolean)) return null;
  return sharp(await filmSized(body, motion.format))
    .modulate({ brightness: 0.75, saturation: 0.5 })
    .composite([{ input: svg(motionSize(motion.format), marks.join("")) }])
    .jpeg({ quality: 88 })
    .toBuffer();
}

/** Frames in reading order. */
export async function frameSheet(
  frames: Buffer[],
  columns = 4,
): Promise<Buffer> {
  const size = await pictureSize(frames[0]!);
  const width = Math.min(380, Math.floor(1900 / columns));
  const height = Math.round((width * size.height) / size.width);
  const cells = await Promise.all(
    frames.map(async (frame, i) => ({
      input: await sharp(frame).resize(width, height).toBuffer(),
      left: (i % columns) * (width + 6),
      top: Math.floor(i / columns) * (height + 6),
    })),
  );
  return sharp({
    create: {
      width: columns * (width + 6) - 6,
      height: Math.ceil(frames.length / columns) * (height + 6) - 6,
      channels: 3,
      background: "#808080",
    },
  })
    .composite(cells)
    .jpeg({ quality: 88 })
    .toBuffer();
}

/** Mean difference per colour value (0..255) between a frame and a picture. */
export async function difference(
  frame: Uint8Array,
  picture: Uint8Array,
): Promise<number> {
  const small = (body: Uint8Array) =>
    sharp(Buffer.from(body))
      .resize(180, 180, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer();
  const [a, b] = await Promise.all([small(frame), small(picture)]);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length;
}
