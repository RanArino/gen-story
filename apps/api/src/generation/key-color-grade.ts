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

function hueDistance(h: number, keyHueDeg: number): number {
  const distance = Math.abs(h - keyHueDeg);
  return Math.min(distance, 360 - distance);
}

function chromaWeight(s: number, v: number, minSaturation: number): number {
  return smooth((s - minSaturation) / 0.25) * smooth((v - 0.12) / 0.18);
}

function weight(
  h: number,
  s: number,
  v: number,
  keyHueDeg: number,
  minSaturation = 0.2,
): number {
  const distance = hueDistance(h, keyHueDeg);
  return (1 - smooth((distance - 25) / 20)) * chromaWeight(s, v, minSaturation);
}

const HUE_BIN_DEGREES = 10;
const HUE_BIN_COUNT = 360 / HUE_BIN_DEGREES;
const FALLBACK_MIN_SATURATION = 0.12;
const MIN_ACCENT_COVERAGE = 0.002;

function chooseAccentHue(data: Buffer, preferredHue: number): number | null {
  const hues = Array<number>(HUE_BIN_COUNT).fill(0);
  let visibleArea = 0;
  let preferredArea = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]! / 255;
    if (alpha === 0) continue;
    visibleArea += alpha;
    const { h, s, v } = hsv(data[i]!, data[i + 1]!, data[i + 2]!);
    // Include orange-red vermilion while keeping gold out of the red vote.
    if (hueDistance(h, preferredHue) <= 30) {
      preferredArea += alpha * chromaWeight(s, v, 0.2);
    }
    const bin = Math.round(h / HUE_BIN_DEGREES) % HUE_BIN_COUNT;
    hues[bin]! += alpha * chromaWeight(s, v, FALLBACK_MIN_SATURATION);
  }

  const minimumArea = visibleArea * MIN_ACCENT_COVERAGE;
  if (preferredArea > minimumArea) return preferredHue;

  // Neighboring hue bins vote together so a wash can vary in color.
  let bestHue: number | null = null;
  let bestArea = minimumArea;
  for (let bin = 0; bin < HUE_BIN_COUNT; bin += 1) {
    const previous = (bin + HUE_BIN_COUNT - 1) % HUE_BIN_COUNT;
    const next = (bin + 1) % HUE_BIN_COUNT;
    const area = hues[bin]! + (hues[previous]! + hues[next]!) / 2;
    if (area > bestArea) {
      bestArea = area;
      bestHue = bin * HUE_BIN_DEGREES;
    }
  }
  return bestHue;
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
  const accentHue = chooseAccentHue(data, grade.keyHueDeg);
  const minSaturation =
    accentHue === grade.keyHueDeg ? 0.2 : FALLBACK_MIN_SATURATION;
  for (let i = 0; i < data.length; i += 4) {
    const { h, s, v } = hsv(data[i]!, data[i + 1]!, data[i + 2]!);
    const w =
      accentHue === null ? 0 : weight(h, s, v, accentHue, minSaturation);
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
