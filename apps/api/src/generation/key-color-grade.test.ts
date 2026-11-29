import { GOSHUINCHO_STYLE_PRESET_ID } from "@gen-story/shared";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import {
  gradeKeyColor,
  KEY_COLOR_GRADES,
  keyColorWeight,
} from "./key-color-grade";
import { KeyColorGradeImageGenerationAdapter } from "./key-color-grade-image-generation";
import { MockImageGenerationAdapter } from "./mock-image-generation";

const grade = KEY_COLOR_GRADES[GOSHUINCHO_STYLE_PRESET_ID]!;
const pixels = [224, 32, 42, 255, 42, 143, 58, 88, 128, 128, 128, 255];
const saturation = (rgb: ArrayLike<number>) =>
  (Math.max(rgb[0]!, rgb[1]!, rgb[2]!) - Math.min(rgb[0]!, rgb[1]!, rgb[2]!)) /
  Math.max(rgb[0]!, rgb[1]!, rgb[2]!);

function png() {
  return sharp(Buffer.from(pixels), {
    raw: { width: 3, height: 1, channels: 4 },
  })
    .png()
    .toBuffer();
}

describe("Goshuincho color grade", () => {
  it.each([
    [0xe0202a, 1, 1],
    [0xeb6101, 0.9, 1],
    [0xf39800, 0, 0.15],
    [0xd4a017, 0, 0],
    [0x808080, 0, 0],
    [0x200000, 0, 0.003],
  ])("weights RGB %i", (rgb, low, high) => {
    const weight = keyColorWeight(
      rgb >> 16,
      (rgb >> 8) & 255,
      rgb & 255,
      grade.keyHueDeg,
    );
    expect(weight).toBeGreaterThanOrEqual(low);
    expect(weight).toBeLessThanOrEqual(high);
  });

  it("keeps red vivid, mutes green and preserves gray, alpha and dimensions", async () => {
    const bytes = await gradeKeyColor(await png(), "image/png", grade);
    const { data, info } = await sharp(bytes)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 3, height: 1, channels: 4 });
    expect(saturation(data.subarray(0, 3))).toBeGreaterThanOrEqual(
      saturation(pixels.slice(0, 3)),
    );
    expect(saturation(data.subarray(4, 7))).toBeCloseTo(
      saturation(pixels.slice(4, 7)) * grade.retain,
      2,
    );
    expect(data[7]).toBe(88);
    expect([...data.subarray(8)]).toEqual(pixels.slice(8));
  });
});

describe("Goshuincho generation decorator", () => {
  function fixture(bytes: Uint8Array) {
    const result = {
      storageKey: "generated/image.png",
      mimeType: "image/png",
      size: bytes.length,
      checksum: "original",
      width: 3,
      height: 1,
    };
    const objects = new Map([[result.storageKey, bytes]]);
    const storage = {
      getObject: vi.fn(async (key: string) => objects.get(key) ?? null),
      putObject: vi.fn(
        async ({ key, body }: { key: string; body: Uint8Array }) => {
          objects.set(key, body);
        },
      ),
      deleteObject: vi.fn(async (key: string) => {
        objects.delete(key);
      }),
    };
    return {
      result,
      storage,
      objects,
      adapter: new KeyColorGradeImageGenerationAdapter(
        { generate: async () => result },
        storage,
      ),
    };
  }
  const request = (stylePresetId: string) => ({
    requestId: "one",
    inputJson: { stylePresetId },
  });

  it("grades the original storage object and updates its byte count and checksum", async () => {
    const { adapter, result, storage, objects } = fixture(await png());
    const graded = await adapter.generate(request(GOSHUINCHO_STYLE_PRESET_ID));
    expect(graded).toMatchObject({
      storageKey: result.storageKey,
      size: objects.get(result.storageKey)?.length,
    });
    expect(graded.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(storage.putObject).toHaveBeenCalledWith(
      expect.objectContaining({
        key: result.storageKey,
        contentType: result.mimeType,
      }),
    );
  });
  it("grades the placeholder used by an unconfigured explicit model as JPEG", async () => {
    const { storage, objects } = fixture(await png());
    const adapter = new KeyColorGradeImageGenerationAdapter(
      new MockImageGenerationAdapter(storage),
      storage,
    );
    const result = await adapter.generate(request(GOSHUINCHO_STYLE_PRESET_ID));
    expect(result.mimeType).toBe("image/jpeg");
    const graded = objects.get(result.storageKey)!;
    expect(await sharp(graded).metadata()).toMatchObject({
      format: "jpeg",
      width: 1,
      height: 1,
    });
    expect(result.size).toBe(graded.length);
  });

  it("uses the generation request's saved color retention", async () => {
    const original = await png();
    const { adapter, storage } = fixture(original);
    const input = request(GOSHUINCHO_STYLE_PRESET_ID);
    await adapter.generate({
      ...input,
      inputJson: { ...input.inputJson, goshuinchoColorRetain: 0.6 },
    });
    expect(storage.putObject).toHaveBeenCalledWith(
      expect.objectContaining({
        body: await gradeKeyColor(original, "image/png", {
          ...grade,
          retain: 0.6,
        }),
      }),
    );
  });

  it("leaves other presets untouched", async () => {
    const { adapter, result, storage } = fixture(await png());
    expect(await adapter.generate(request("another-preset"))).toBe(result);
    expect(storage.getObject).not.toHaveBeenCalled();
  });
  it("fails and removes the ungraded object on a grading error", async () => {
    const { adapter, result, objects } = fixture(Buffer.from("bad image"));
    await expect(
      adapter.generate(request(GOSHUINCHO_STYLE_PRESET_ID)),
    ).rejects.toThrow("Could not apply the Goshuincho color grade:");
    expect(objects.has(result.storageKey)).toBe(false);
  });
});
