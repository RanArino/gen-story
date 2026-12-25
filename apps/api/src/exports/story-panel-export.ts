import sharp, { type OverlayOptions } from "sharp";

export const STORY_PANEL_WIDTH = 1080;
export const STORY_PANEL_HEIGHT = 1920;
const PADDING = 48;
const CAPTION_HEIGHT = 120;
const PANEL_COUNT = 3;
const BACKGROUND = "#f5f7fa";

export type StoryPanelInput = {
  /** Image bytes (source photo or adopted illustration). */
  image: Uint8Array;
  /** Shown under the image; blank means no text for this panel. */
  caption: string;
};

function escapeMarkup(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Composes three images into one portrait PNG (1080x1920). Pure local work:
 * no provider calls. Captions wrap inside the panel width (Pango handles CJK).
 */
export async function renderStoryPanelPng(
  panels: StoryPanelInput[],
  options: { captions: boolean },
): Promise<Buffer> {
  if (panels.length !== PANEL_COUNT)
    throw new Error(`A story panel needs exactly ${PANEL_COUNT} scenes.`);
  const innerWidth = STORY_PANEL_WIDTH - PADDING * 2;
  const panelHeight = Math.floor(
    (STORY_PANEL_HEIGHT - PADDING * (PANEL_COUNT + 1)) / PANEL_COUNT,
  );
  const imageHeight = options.captions
    ? panelHeight - CAPTION_HEIGHT
    : panelHeight;

  const layers: OverlayOptions[] = [];
  for (const [index, panel] of panels.entries()) {
    const top = PADDING + index * (panelHeight + PADDING);
    const image = await sharp(panel.image)
      .rotate()
      .resize(innerWidth, imageHeight, {
        fit: "contain",
        background: "#e5e9f0",
      })
      .png()
      .toBuffer();
    layers.push({ input: image, left: PADDING, top });
    if (options.captions && panel.caption.trim() !== "") {
      const text = await sharp({
        text: {
          text: `<span foreground="#152033">${escapeMarkup(panel.caption.trim())}</span>`,
          rgba: true,
          font: "sans 42",
          width: innerWidth,
          align: "left",
        },
      })
        .resize({
          width: innerWidth,
          height: CAPTION_HEIGHT - 16,
          fit: "inside",
          withoutEnlargement: true,
        })
        .png()
        .toBuffer();
      layers.push({ input: text, left: PADDING, top: top + imageHeight + 12 });
    }
  }

  return sharp({
    create: {
      width: STORY_PANEL_WIDTH,
      height: STORY_PANEL_HEIGHT,
      channels: 3,
      background: BACKGROUND,
    },
  })
    .composite(layers)
    .png()
    .toBuffer();
}
