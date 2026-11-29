import { DEFAULT_GOSHUINCHO_COLOR_RETAIN } from "@gen-story/domain";
import { GOSHUINCHO_STYLE_PRESET_ID } from "@gen-story/shared";
import sharp from "sharp";

interface KeyColorGrade {
  keyHueDeg: number;
  retain: number;
  keyBoost: number;
}

export const KEY_COLOR_GRADES: Partial<Record<string, KeyColorGrade>> = {
  [GOSHUINCHO_STYLE_PRESET_ID]: {
    keyHueDeg: 357,
    retain: DEFAULT_GOSHUINCHO_COLOR_RETAIN,
    keyBoost: 0.15,
  },
};

function smooth(value: number): number {
  const x = Math.max(0, Math.min(1, value));
  return x * x * (3 - 2 * x);
}

function hsv(r: number, g: number, b: number) {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  const v = max / 255;
  if (delta === 0) return { h: 0, s: 0, v };
  const sector =
    max === r
      ? (g - b) / delta
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;
  return { h: (sector * 60 + 360) % 360, s: delta / max, v };
}

function weight(h: number, s: number, v: number, keyHueDeg: number): number {
  const distance = Math.abs(h - keyHueDeg);
  const d = Math.min(distance, 360 - distance);
  return (
    (1 - smooth((d - 25) / 20)) *
    smooth((s - 0.2) / 0.25) *
    smooth((v - 0.12) / 0.18)
  );
}

export function keyColorWeight(
  r: number,
  g: number,
  b: number,
  keyHueDeg: number,
): number {
  const { h, s, v } = hsv(r, g, b);
  return weight(h, s, v, keyHueDeg);
}

export async function gradeKeyColor(
  bytes: Uint8Array,
  mimeType: string,
  grade: KeyColorGrade,
): Promise<Buffer> {
  const image = sharp(bytes);
  const { format } = await image.metadata();
  if (
    !format ||
    !["jpeg", "png", "webp", "heif", "gif", "tiff"].includes(format)
  ) {
    throw new Error(`Unsupported image format: ${mimeType}.`);
  }
  const { data, info } = await image
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const { h, s, v } = hsv(data[i]!, data[i + 1]!, data[i + 2]!);
    const w = weight(h, s, v, grade.keyHueDeg);
    const saturation = Math.min(
      1,
      s * (grade.retain + (1 - grade.retain) * w) * (1 + grade.keyBoost * w),
    );
    const value = Math.min(1, v * (1 + 0.05 * w));
    const channel = (offset: number) => {
      const sector = (offset + h / 60) % 6;
      return Math.round(
        255 *
          value *
          (1 - saturation * Math.max(0, Math.min(sector, 4 - sector, 1))),
      );
    };
    data[i] = channel(5);
    data[i + 1] = channel(3);
    data[i + 2] = channel(1);
  }
  const output = sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  });
  return format === "jpeg"
    ? output.jpeg({ quality: 92 }).toBuffer()
    : output.toFormat(format).toBuffer();
}
