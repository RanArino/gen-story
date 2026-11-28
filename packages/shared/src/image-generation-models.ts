// The selected id is sent as `inputJson.model` on each generation request.
export type ImageGenerationModelOption = {
  id: string;
  label: string;
  provider: "auto" | "gemini" | "openai";
};

export const IMAGE_GENERATION_MODELS: readonly ImageGenerationModelOption[] = [
  {
    id: "auto",
    label: "Automatic (Codex → Gemini API)",
    provider: "auto",
  },
  {
    id: "gemini-3.1-flash-image",
    label: "Nano Banana 2 (Gemini 3.1 Flash Image)",
    provider: "gemini",
  },
  {
    id: "gpt-image-2.5-flare-2026-09-08",
    label: "GPT Image 2.5 (OpenAI)",
    provider: "openai",
  },
];

export const DEFAULT_IMAGE_GENERATION_MODEL = "auto";
export const DEFAULT_GEMINI_IMAGE_MODEL = "gemini-3.1-flash-image";
export const UKIYO_E_STYLE_PRESET_ID = "system-ukiyoe-woodblock";
export const GOSHUINCHO_STYLE_PRESET_ID = "system-goshuincho-vermilion";
export const CODEX_ONLY_STYLE_PRESET_IDS: readonly string[] = [
  UKIYO_E_STYLE_PRESET_ID,
  GOSHUINCHO_STYLE_PRESET_ID,
];

export function isCodexOnlyStylePreset(id: string | null | undefined): boolean {
  return id != null && CODEX_ONLY_STYLE_PRESET_IDS.includes(id);
}

export function isGeminiImageModel(model: string): boolean {
  return model.startsWith("gemini-");
}
