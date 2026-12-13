import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { renderStoryPanelPng } from "./story-panel-export";

async function solid(color: string, width = 400, height = 300) {
  return sharp({
    create: { width, height, channels: 3, background: color },
  })
    .png()
    .toBuffer();
}

async function pixel(png: Buffer, x: number, y: number) {
  const { data, info } = await sharp(png)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
}

describe("renderStoryPanelPng", () => {
  it("places each image in its own panel of a 1080x1920 portrait PNG", async () => {
    const png = await renderStoryPanelPng(
      [
        { image: await solid("#ff0000"), caption: "" },
        { image: await solid("#00ff00", 300, 600), caption: "" },
        { image: await solid("#0000ff"), caption: "" },
      ],
      { captions: false },
    );
    const meta = await sharp(png).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1080, 1920, "png"]);
    // panel height = (1920 - 48 * 4) / 3 = 576; panel n starts at 48 + n * 624
    expect(await pixel(png, 540, 48 + 288)).toEqual([255, 0, 0]);
    expect(await pixel(png, 540, 672 + 288)).toEqual([0, 255, 0]);
    expect(await pixel(png, 540, 1296 + 288)).toEqual([0, 0, 255]);
  });

  it("draws Japanese captions below the image only when requested", async () => {
    const panels = async () => [
      { image: await solid("#ffffff"), caption: "終電を逃して歩いて帰った" },
      { image: await solid("#ffffff"), caption: "" },
      { image: await solid("#ffffff"), caption: "" },
    ];
    const withCaptions = await renderStoryPanelPng(await panels(), {
      captions: true,
    });
    const without = await renderStoryPanelPng(await panels(), {
      captions: false,
    });
    const caption = (png: Buffer) =>
      sharp(png)
        .extract({ left: 48, top: 48 + 456, width: 984, height: 120 })
        .stats();
    // Dark glyph pixels exist only in the captioned render.
    expect((await caption(withCaptions)).channels[0]!.min).toBeLessThan(100);
    expect((await caption(without)).channels[0]!.min).toBeGreaterThan(200);
  });

  it("requires exactly three panels", async () => {
    await expect(renderStoryPanelPng([], { captions: false })).rejects.toThrow(
      "exactly 3",
    );
  });
});
