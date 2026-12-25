import { z } from "zod";

export const CreateProjectSchema = z.object({
  projectId: z.string().optional(),
  name: z.string().min(1),
});

export const UploadPhotoAssetSchema = z.object({
  name: z.string().min(1),
  mimeType: z.string().min(1),
  contentBase64: z.string().min(1),
  notes: z.string().nullish(),
  usage: z.enum(["candidate", "excluded", "reference"]).optional(),
});

export const PatchPhotoAssetSchema = z
  .object({
    usage: z.enum(["candidate", "excluded", "reference"]).optional(),
    // The creator's own words for this photo; null or blank clears it.
    notes: z.string().max(120).nullable().optional(),
    noteUse: z.enum(["private", "caption"]).optional(),
  })
  .refine(
    (value) =>
      value.usage !== undefined ||
      value.notes !== undefined ||
      value.noteUse !== undefined,
    { message: "Send usage, notes or noteUse." },
  );

export const UpsertStoryboardSchema = z.object({
  projectId: z.string().min(1),
  // Optional, and the empty string is allowed: blank means "tone not decided
  // yet", which is exactly what the guided setup flow gates step 2 on. Omitting
  // it leaves the stored tone alone.
  tone: z.string().optional(),
  toneDescription: z.string().optional(),
  status: z.enum(["draft", "editing", "ready", "completed"]).optional(),
  stylePresetId: z.string().nullable().optional(),
  goshuinchoColorRetain: z
    .union([z.literal(0.2), z.literal(0.4), z.literal(0.6)])
    .optional(),
  commonPrompt: z.string().optional(),
  story: z.string().optional(),
  negativePrompt: z.string().optional(),
  characterPolicy: z.enum(["featured", "background_only", "none"]).optional(),
  characterPrompt: z.string().optional(),
});

// The AI-fillable fields accept the empty string on purpose: blank means "not
// written yet", which is what makes a scene eligible for AI fill. Requiring a
// non-empty value here forced the web layer to invent placeholder text, which
// then made every scene look already-filled and silently disabled AI fill.
export const SceneInputSchema = z.object({
  sceneId: z.string().optional(),
  orderIndex: z.number().int().min(0),
  status: z.enum(["draft", "ready", "completed"]).optional(),
  title: z.string(),
  description: z.string(),
  imagePrompt: z.string(),
  emotion: z.string(),
  cameraDirection: z.string(),
  lightingDirection: z.string(),
  notes: z.string().optional(),
  negativePrompt: z.string().optional(),
  // How closely image generation should follow this scene's photos: "off"
  // ignores them (prompt-only, the default), "low"/"high" send them to the
  // image model as an edit reference via OpenAI's input_fidelity parameter,
  // which only has these two levels.
  photoFidelity: z.enum(["off", "low", "high"]).optional(),
  photoAssets: z
    .array(
      z.object({
        photoAssetId: z.string(),
        role: z.enum(["primary", "reference"]),
      }),
    )
    .optional(),
});

export const UpsertScenesSchema = z.object({
  scenes: z.array(SceneInputSchema).min(1),
});

export const AssignScenePhotosSchema = z.object({
  photoAssets: z.array(
    z.object({
      photoAssetId: z.string(),
      role: z.enum(["primary", "reference"]),
    }),
  ),
});

export const FillSceneWithAiSchema = z.object({}).strict();

// Setup step 5: one AI call per scene that still has a blank field. The count
// is not a parameter — the server decides it from the scenes — so the body is
// empty and the caller reads the spend back from the returned job list.
export const FillStoryboardScenesWithAiSchema = z.object({}).strict();

// Setup step 4. One AI call; tone and style must already be decided.
// storyPurpose is optional free text the user typed in the "Create with AI"
// modal (e.g. the purpose of a trip); an empty/omitted value lets the model
// decide the story and common prompt on its own.
export const GenerateStorySetupSchema = z
  .object({ storyPurpose: z.string().max(2000).optional() })
  .strict();

// Preview the composed prompt for a scene. Every field is optional: omitted
// fields fall back to the persisted scene/storyboard values, so the preview can
// reflect the user's current unsaved editor/modal state. Side-effect free.
export const PreviewScenePromptSchema = z.object({
  imagePrompt: z.string().optional(),
  emotion: z.string().optional(),
  cameraDirection: z.string().optional(),
  lightingDirection: z.string().optional(),
  sceneNegativePrompt: z.string().optional(),
  projectNegativePrompt: z.string().optional(),
  commonPrompt: z.string().optional(),
  story: z.string().optional(),
  photoFidelity: z.enum(["off", "low", "high"]).optional(),
});

export const AnalyzeProjectPhotosSchema = z.object({}).strict();

export const ExportStoryboardAssetsSchema = z
  .object({
    assetSelection: z.enum(["both", "original_only", "generated_only"]),
  })
  .strict();

export const ExportStoryPanelSchema = z
  .object({
    sceneIds: z.array(z.string().min(1)).length(3),
    captions: z.boolean(),
  })
  .strict();

export const CreateTemplateScenesSchema = z.object({
  photoAssetIds: z.array(z.string().min(1)).min(1).max(30),
  // Opt-in: enqueues one AI fill job per created scene, so it bills one model
  // call per photo. Defaults to off.
  autoFill: z.boolean().optional(),
});

export const ReorderPhotosSchema = z.object({
  photoAssetIds: z.array(z.string().min(1)).min(1),
});

export const ReorderScenesSchema = z.object({
  sceneIds: z.array(z.string().min(1)).min(1),
});

export const ComplementSceneBridgeSchema = z.object({
  fromSceneId: z.string().min(1),
  toSceneId: z.string().min(1),
});

export const CreateGenerationRequestSchema = z.object({
  generationRequestId: z.string().optional(),
  inputJson: z.record(z.string(), z.unknown()).default({}),
});

export const CreateCustomStyleSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(""),
  prompt: z.string().min(1),
  referenceImageStorageKey: z.string().min(1).optional(),
});

export const SetUserPreferenceSchema = z.object({
  language: z.enum(["en", "ja"]),
  agentRuntime: z.enum(["claude", "codex", "api"]).optional(),
});

// Item-level approval is a first-party operator action; an agent has no
// session and therefore cannot reach these endpoints. "pending" is not
// offered here — undoing a decision is a revise, not a decision.
export const DecideChangeProposalItemSchema = z.object({
  approval: z.enum(["approved", "rejected"]),
});

export const SelectChangeProposalChoiceSchema = z.object({
  optionId: z.string().min(1),
});

export const ReviseChangeProposalItemSchema = z.object({
  after: z.unknown(),
  rationale: z.string().min(1).optional(),
});

// ── Embedded agent chat (M3) ───────────────────────────────────────────────

const SemanticMentionSchema = z.object({
  label: z.string().min(1),
  target: z.object({
    entityType: z.enum(["project", "storyboard", "scene"]),
    entityId: z.string().min(1),
    field: z.enum([
      "photoAnalysis",
      "tone",
      "stylePresetId",
      "commonPrompt",
      "story",
      "negativePrompt",
      "characterPolicy",
      "scene",
    ]),
  }),
});

export const CreateAgentConversationSchema = z.object({
  title: z.string().min(1).optional(),
});

// `clientRequestId` is what makes a resubmitted turn idempotent after a
// dropped response, so it is required rather than generated server-side.
export const PostAgentChatTurnSchema = z.object({
  clientRequestId: z.string().min(1),
  text: z.string().min(1),
  mentions: z.array(SemanticMentionSchema).optional(),
});
