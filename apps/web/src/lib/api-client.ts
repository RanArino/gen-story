import type {
  AgentConversationDetailDto,
  AgentConversationDto,
  AgentConversationMessageDto,
  AgentConversationTurnDto,
  AgentProviderBindingDto,
  AiJobDto,
  AiRuntimeInfoDto,
  ChangeProposalDto,
  CreativeDirectionDto,
  SemanticMentionDto,
  ComplementSceneProposalDto,
  CharacterReferenceSheetDto,
  GeneratedImageDto,
  GenerationRequestDto,
  GenerationRequestWithSceneTitleDto,
  Language,
  MeDto,
  PhotoAssetDto,
  ProjectDto,
  ProjectPhotoAnalysisDto,
  SceneDto,
  StylePresetDto,
  StoryboardDto,
  TestAdjustmentId,
  TestGenerationBatchDto,
  TestGenerationBatchWithVariantsDto,
  UserPreferenceDto,
} from "@gen-story/shared";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** The parsed `error` body, for codes that carry structured details. */
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function apiBase(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiBase()}${path}`, {
      method,
      headers:
        body != null ? { "Content-Type": "application/json" } : undefined,
      body: body != null ? JSON.stringify(body) : undefined,
    });
  } catch {
    // fetch only rejects before a response exists, so the API was unreachable.
    // Its own "Failed to fetch" says nothing about which server is down.
    throw new ApiError(
      0,
      "API_UNREACHABLE",
      `Cannot reach the API server at ${apiBase()}. Make sure it is running (pnpm dev).`,
    );
  }

  if (!res.ok) {
    let code = "UNKNOWN";
    let message = res.statusText;
    let details: Record<string, unknown> = {};
    try {
      const json = (await res.json()) as {
        error?: { code?: string; message?: string } & Record<string, unknown>;
      };
      code = json.error?.code ?? code;
      message = json.error?.message ?? message;
      details = json.error ?? {};
    } catch {
      // ignore parse failure
    }
    throw new ApiError(res.status, code, message, details);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// ── Auth ──────────────────────────────────────────────────────────────────────

export async function getMe(): Promise<MeDto> {
  return request<MeDto>("GET", "/api/me");
}

// ── AI jobs ───────────────────────────────────────────────────────────────────

export type ProjectEvent = {
  kind: string;
  entityType: string;
  entityId: string;
  payload?: Record<string, unknown>;
};

const AI_JOB_TERMINAL_STATUSES = ["succeeded", "failed", "canceled"];

export function isAiJobTerminal(job: AiJobDto): boolean {
  return AI_JOB_TERMINAL_STATUSES.includes(job.status);
}

export async function getAiJob(jobId: string): Promise<AiJobDto> {
  return request<AiJobDto>("GET", `/api/ai-jobs/${jobId}`);
}

export async function cancelAiJob(jobId: string): Promise<AiJobDto> {
  return request<AiJobDto>("POST", `/api/ai-jobs/${jobId}/cancel`);
}

// Named SSE events do not fire the default `message` handler, so every kind the
// server emits has to be listened for by name.
const PROJECT_EVENT_KINDS = [
  "ai-job.queued",
  "ai-job.running",
  "ai-job.succeeded",
  "ai-job.failed",
  "ai-job.canceled",
  "project_photo_analysis.completed",
  "storyboard.story_setup_completed",
  "storyboard.setup_completed",
  "scene.ai_filled",
  "generation-request.created",
  "generation-request.retried",
  "generation-request.running",
  "generation-request.succeeded",
  "generation-request.failed",
  // M3 chat: a turn's visible progress and the proposal lifecycle it drives.
  "agent_chat.message",
  "agent_chat.turn",
  "agent_chat.binding",
  "change_proposal.created",
  "change_proposal.resolved",
  "change_proposal.revised",
  "change_proposal.applied",
  "change_proposal.conflicted",
];

// One connection per project, shared by every subscriber. Waiting on a batch of
// jobs used to open an EventSource each, so a five-scene bulk fill held five
// connections to the same endpoint.
const projectStreams = new Map<
  string,
  { source: EventSource; handlers: Set<(event: ProjectEvent) => void> }
>();

// Live project event stream. Returns an unsubscribe function; the underlying
// connection closes when the last subscriber leaves.
export function subscribeToProjectEvents(
  projectId: string,
  handler: (event: ProjectEvent) => void,
): () => void {
  let stream = projectStreams.get(projectId);

  if (stream == null) {
    const handlers = new Set<(event: ProjectEvent) => void>();
    const source = new EventSource(
      `${apiBase()}/api/projects/${projectId}/events`,
    );
    const onMessage = (message: MessageEvent<string>) => {
      let event: ProjectEvent;
      try {
        event = JSON.parse(message.data) as ProjectEvent;
      } catch {
        // A malformed frame is not worth breaking the stream over.
        return;
      }
      for (const listener of handlers) listener(event);
    };

    for (const kind of PROJECT_EVENT_KINDS) {
      source.addEventListener(kind, onMessage);
    }
    source.addEventListener("message", onMessage);

    stream = { source, handlers };
    projectStreams.set(projectId, stream);
  }

  const shared = stream;
  shared.handlers.add(handler);

  return () => {
    shared.handlers.delete(handler);
    if (shared.handlers.size === 0) {
      shared.source.close();
      projectStreams.delete(projectId);
    }
  };
}

export type AiJobWatchOptions = {
  projectId: string;
  onJobId?: (jobId: string) => void;
  onStatus?: (status: string) => void;
};

// What a caller actually needs from a finished job. Narrower than `AiJobDto`
// on purpose: it is exactly what the event stream already delivers, which is
// what lets a completion resolve without a follow-up request.
export type AiJobOutcome = {
  jobId: string;
  status: string;
  errorMessage: string | null;
  resultJson: Record<string, unknown> | null;
};

// Safety net only. The stream is what makes completion prompt; this covers the
// two cases it cannot — a stream that never connects, and a job that finished
// before we subscribed. Polling per job every couple of seconds used to put a
// `GET /api/ai-jobs/:id` line in the API log for every watched job every 2s,
// which on an eight-scene fill buried everything else in the log.
const AI_JOB_POLL_INTERVAL_MS = 30_000;

function outcomeFromEvent(
  jobId: string,
  payload: Record<string, unknown>,
): AiJobOutcome {
  return {
    jobId,
    status: String(payload.status),
    errorMessage:
      typeof payload.errorMessage === "string" ? payload.errorMessage : null,
    resultJson:
      payload.result != null
        ? (payload.result as Record<string, unknown>)
        : null,
  };
}

// Resolve once the job reaches a terminal state.
export async function awaitAiJob(
  jobId: string,
  options: AiJobWatchOptions,
): Promise<AiJobOutcome> {
  return new Promise<AiJobOutcome>((resolve, reject) => {
    let settled = false;
    let lastStatus: string | null = null;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      unsubscribe();
      fn();
    };

    const report = (status: string) => {
      if (status === lastStatus) return;
      lastStatus = status;
      options.onStatus?.(status);
    };

    // The job-transition events already carry the status, the result and the
    // error message, so a terminal event is the whole answer — no request.
    const unsubscribe = subscribeToProjectEvents(options.projectId, (event) => {
      const payload = event.payload;
      if (payload == null || payload.aiJobId !== jobId) return;
      if (typeof payload.status !== "string") return;

      report(payload.status);
      if (!AI_JOB_TERMINAL_STATUSES.includes(payload.status)) return;
      finish(() => resolve(outcomeFromEvent(jobId, payload)));
    });

    const check = async () => {
      if (settled) return;
      try {
        const job = await getAiJob(jobId);
        report(job.status);
        if (!isAiJobTerminal(job)) return;
        finish(() =>
          resolve({
            jobId,
            status: job.status,
            errorMessage: job.errorMessage,
            resultJson: job.resultJson,
          }),
        );
      } catch (err) {
        finish(() => reject(err));
      }
    };

    const timer = setInterval(() => void check(), AI_JOB_POLL_INTERVAL_MS);
    void check();
  });
}

// Cancellation is a user action, not a failure; callers distinguish it so the
// UI can return to idle instead of showing an error.
export class AiJobCanceledError extends Error {
  constructor() {
    super("AI job was canceled.");
    this.name = "AiJobCanceledError";
  }
}

function aiJobResultOrThrow(job: AiJobOutcome, fallbackMessage: string): void {
  if (job.status === "succeeded") return;
  if (job.status === "canceled") throw new AiJobCanceledError();
  throw new Error(job.errorMessage ?? fallbackMessage);
}

// ── Projects ──────────────────────────────────────────────────────────────────

export async function listProjects(
  includeDeleted = false,
): Promise<ProjectDto[]> {
  const qs = includeDeleted ? "?includeDeleted=true" : "";
  const data = await request<{ projects: ProjectDto[] }>(
    "GET",
    `/api/projects${qs}`,
  );
  return data.projects;
}

export async function deleteProject(projectId: string): Promise<void> {
  return request<void>("DELETE", `/api/projects/${projectId}`);
}

export async function restoreProject(projectId: string): Promise<ProjectDto> {
  return request<ProjectDto>("POST", `/api/projects/${projectId}/restore`);
}

export async function createProject(name: string): Promise<ProjectDto> {
  return request<ProjectDto>("POST", "/api/projects", { name });
}

// ── Photo Assets ──────────────────────────────────────────────────────────────

export async function listPhotoAssets(
  projectId: string,
  includeDeleted = false,
): Promise<PhotoAssetDto[]> {
  const qs = includeDeleted ? "?includeDeleted=true" : "";
  const data = await request<{ photoAssets: PhotoAssetDto[] }>(
    "GET",
    `/api/projects/${projectId}/photo-assets${qs}`,
  );
  return data.photoAssets;
}

export async function deletePhotoAsset(photoAssetId: string): Promise<void> {
  return request<void>("DELETE", `/api/photo-assets/${photoAssetId}`);
}

export async function restorePhotoAsset(
  photoAssetId: string,
): Promise<PhotoAssetDto> {
  return request<PhotoAssetDto>(
    "POST",
    `/api/photo-assets/${photoAssetId}/restore`,
  );
}

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      // strip the data URL prefix (e.g. "data:image/jpeg;base64,")
      resolve(result.split(",")[1] ?? result);
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export async function uploadPhotoAsset(
  projectId: string,
  file: File,
  notes?: string,
): Promise<PhotoAssetDto> {
  const contentBase64 = await fileToBase64(file);
  return request<PhotoAssetDto>(
    "POST",
    `/api/projects/${projectId}/photo-assets`,
    {
      name: file.name,
      mimeType: file.type || "image/jpeg",
      contentBase64,
      notes: notes ?? null,
    },
  );
}

export type PhotoUsage = "candidate" | "excluded" | "reference";

export async function patchPhotoAsset(
  photoAssetId: string,
  usage: PhotoUsage,
): Promise<PhotoAssetDto> {
  return request<PhotoAssetDto>("PATCH", `/api/photo-assets/${photoAssetId}`, {
    usage,
  });
}

export async function patchPhotoNote(
  photoAssetId: string,
  note: { notes: string | null; noteUse: "private" | "caption" },
): Promise<PhotoAssetDto> {
  return request<PhotoAssetDto>(
    "PATCH",
    `/api/photo-assets/${photoAssetId}`,
    note,
  );
}

export async function reorderPhotos(
  projectId: string,
  photoAssetIds: string[],
): Promise<PhotoAssetDto[]> {
  const data = await request<{ photoAssets: PhotoAssetDto[] }>(
    "PATCH",
    `/api/projects/${projectId}/photos/order`,
    { photoAssetIds },
  );
  return data.photoAssets;
}

// ── Photo Analysis ───────────────────────────────────────────────────────────

export async function getProjectPhotoAnalysis(
  projectId: string,
): Promise<ProjectPhotoAnalysisDto | null> {
  const data = await request<{ photoAnalysis: ProjectPhotoAnalysisDto | null }>(
    "GET",
    `/api/projects/${projectId}/photo-analysis`,
  );
  return data.photoAnalysis;
}

// Enqueues a background job unless the stored analysis is still valid, then
// waits for it and returns the persisted result.
export async function analyzeProjectPhotos(
  projectId: string,
  watch?: Omit<AiJobWatchOptions, "projectId">,
): Promise<{ photoAnalysis: ProjectPhotoAnalysisDto; cached: boolean }> {
  const data = await request<{
    photoAnalysis: ProjectPhotoAnalysisDto | null;
    cached: boolean;
    jobId: string | null;
  }>("POST", `/api/projects/${projectId}/photo-analysis`, {});

  if (data.cached && data.photoAnalysis != null) {
    return { photoAnalysis: data.photoAnalysis, cached: true };
  }

  if (data.jobId == null) {
    throw new Error("Photo analysis did not start.");
  }
  watch?.onJobId?.(data.jobId);

  const job = await awaitAiJob(data.jobId, { projectId, ...watch });
  aiJobResultOrThrow(job, "Photo analysis failed.");

  const analysis = await getProjectPhotoAnalysis(projectId);
  if (analysis == null) {
    throw new Error("Photo analysis produced no result.");
  }
  return { photoAnalysis: analysis, cached: false };
}

// ── Storyboards ───────────────────────────────────────────────────────────────

export async function listStoryboards(
  projectId: string,
): Promise<StoryboardDto[]> {
  const data = await request<{ storyboards: StoryboardDto[] }>(
    "GET",
    `/api/projects/${projectId}/storyboards`,
  );
  return data.storyboards;
}

// Every field except `projectId` is optional and omitting one leaves the stored
// value alone, so a caller saving the story does not have to resend the tone.
export async function upsertStoryboard(
  storyboardId: string,
  input: {
    projectId: string;
    tone?: string;
    toneDescription?: string;
    stylePresetId?: string | null;
    goshuinchoColorRetain?: StoryboardDto["goshuinchoColorRetain"];
    status?: string;
    commonPrompt?: string;
    story?: string;
    negativePrompt?: string;
    characterPolicy?: "featured" | "background_only" | "none";
    characterPrompt?: string;
  },
): Promise<StoryboardDto> {
  return request<StoryboardDto>(
    "PUT",
    `/api/storyboards/${storyboardId}`,
    input,
  );
}

export async function getCharacterReferenceSheet(
  storyboardId: string,
): Promise<CharacterReferenceSheetDto | null> {
  const data = await request<{
    characterReferenceSheet: CharacterReferenceSheetDto | null;
  }>("GET", `/api/storyboards/${storyboardId}/character-reference-sheet`);
  return data.characterReferenceSheet;
}

export async function generateCharacterReferenceSheet(
  storyboardId: string,
  projectId: string,
): Promise<CharacterReferenceSheetDto> {
  const queued = await request<CharacterReferenceSheetDto>(
    "POST",
    `/api/storyboards/${storyboardId}/character-reference-sheet`,
  );
  const job = await awaitAiJob(queued.jobId, { projectId });
  aiJobResultOrThrow(job, "Character reference sheet generation failed.");
  const result = await getCharacterReferenceSheet(storyboardId);
  if (result == null)
    throw new Error("Character reference sheet was not saved.");
  return result;
}

// Setup step 4: one AI call producing the story, common prompt, and negative
// prompt together. Resolves once the job lands and returns the saved storyboard.
export async function generateStorySetup(
  storyboardId: string,
  context: { projectId: string; storyPurpose?: string } & Omit<
    AiJobWatchOptions,
    "projectId"
  >,
): Promise<StoryboardDto> {
  const { projectId, storyPurpose, ...watch } = context;
  const data = await request<{ jobId: string }>(
    "POST",
    `/api/storyboards/${storyboardId}/story-setup`,
    storyPurpose ? { storyPurpose } : {},
  );
  watch.onJobId?.(data.jobId);

  const job = await awaitAiJob(data.jobId, { projectId, ...watch });
  aiJobResultOrThrow(job, "Story setup failed.");

  const storyboard = (await listStoryboards(projectId)).find(
    (candidate) => candidate.id === storyboardId,
  );
  if (storyboard == null)
    throw new Error("Story setup returned no storyboard.");
  return storyboard;
}

// Setup step 5: enqueues one AI call per scene that still has a blank field.
// Returns the job ids so the caller can show progress as each one lands.
export async function fillStoryboardScenesWithAi(
  storyboardId: string,
): Promise<{ aiJobIds: string[]; skippedSceneCount: number }> {
  const data = await request<{
    aiJobIds: string[];
    skippedSceneCount: number;
  }>("POST", `/api/storyboards/${storyboardId}/scenes/ai-fill`, {});
  return {
    aiJobIds: data.aiJobIds ?? [],
    skippedSceneCount: data.skippedSceneCount ?? 0,
  };
}

// ── Scenes ────────────────────────────────────────────────────────────────────

export async function listScenes(storyboardId: string): Promise<SceneDto[]> {
  const data = await request<{ scenes: SceneDto[] }>(
    "GET",
    `/api/storyboards/${storyboardId}/scenes`,
  );
  return data.scenes;
}

export type UpsertSceneInput = {
  sceneId?: string;
  orderIndex: number;
  title: string;
  description: string;
  imagePrompt: string;
  emotion: string;
  cameraDirection: string;
  lightingDirection: string;
  notes?: string;
  negativePrompt?: string;
  photoFidelity?: "off" | "low" | "high";
};

export type PreviewScenePromptOverrides = {
  imagePrompt?: string;
  emotion?: string;
  cameraDirection?: string;
  lightingDirection?: string;
  sceneNegativePrompt?: string;
  projectNegativePrompt?: string;
  commonPrompt?: string;
  story?: string;
  photoFidelity?: "off" | "low" | "high";
};

export type ComposedPromptPreview = {
  prompt: string;
  negativePrompt: string;
};

// Read-only, side-effect-free, no image call. Returns the exact positive and
// negative prompt the next generation would use given the current (possibly
// unsaved) form values.
export async function previewScenePrompt(
  sceneId: string,
  overrides: PreviewScenePromptOverrides = {},
): Promise<ComposedPromptPreview> {
  return request<ComposedPromptPreview>(
    "POST",
    `/api/scenes/${sceneId}/preview-prompt`,
    overrides,
  );
}

export async function upsertScenes(
  storyboardId: string,
  scenes: UpsertSceneInput[],
): Promise<SceneDto[]> {
  const data = await request<{ scenes: SceneDto[] }>(
    "PUT",
    `/api/storyboards/${storyboardId}/scenes`,
    { scenes },
  );
  return data.scenes;
}

export async function reorderScenes(
  storyboardId: string,
  sceneIds: string[],
): Promise<SceneDto[]> {
  const data = await request<{ scenes: SceneDto[] }>(
    "PUT",
    `/api/storyboards/${storyboardId}/scene-order`,
    { sceneIds },
  );
  return data.scenes;
}

export async function deleteScene(sceneId: string): Promise<void> {
  return request<void>("DELETE", `/api/scenes/${sceneId}`);
}

export type DeleteScenesScope = "all" | "unfilled";

export async function deleteScenes(
  storyboardId: string,
  scope: DeleteScenesScope,
): Promise<{ deletedCount: number }> {
  return request<{ deletedCount: number }>(
    "DELETE",
    `/api/storyboards/${storyboardId}/scenes?scope=${scope}`,
  );
}

export async function assignPhotosToScene(
  sceneId: string,
  photoAssets: { photoAssetId: string; role: "primary" | "reference" }[],
): Promise<SceneDto> {
  return request<SceneDto>("PUT", `/api/scenes/${sceneId}/photo-assets`, {
    photoAssets,
  });
}

export async function createTemplateScenesFromPhotos(
  storyboardId: string,
  photoAssetIds: string[],
  autoFill = false,
): Promise<{ scenes: SceneDto[]; aiJobIds: string[] }> {
  const data = await request<{ scenes: SceneDto[]; aiJobIds: string[] }>(
    "POST",
    `/api/storyboards/${storyboardId}/template-scenes`,
    { photoAssetIds, autoFill },
  );
  return { scenes: data.scenes, aiJobIds: data.aiJobIds ?? [] };
}

export async function fillSceneWithAi(
  sceneId: string,
  context: {
    projectId: string;
    storyboardId: string;
  } & Omit<AiJobWatchOptions, "projectId">,
): Promise<SceneDto> {
  const { projectId, storyboardId, ...watch } = context;
  const data = await request<{ scene: SceneDto | null; jobId: string | null }>(
    "POST",
    `/api/scenes/${sceneId}/ai-fill`,
    {},
  );

  // Nothing was blank, so there was no AI call and no job.
  if (data.jobId == null) {
    if (data.scene == null) throw new Error("AI fill returned no scene.");
    return data.scene;
  }
  watch.onJobId?.(data.jobId);

  const job = await awaitAiJob(data.jobId, { projectId, ...watch });
  aiJobResultOrThrow(job, "AI fill failed.");

  const scene = (await listScenes(storyboardId)).find(
    (candidate) => candidate.id === sceneId,
  );
  if (scene == null) throw new Error("AI fill returned no scene.");
  return scene;
}

// ── Complement Scenes ─────────────────────────────────────────────────────────

export async function insertComplementScene(
  storyboardId: string,
  fromSceneId: string,
  toSceneId: string,
): Promise<SceneDto> {
  return request<SceneDto>(
    "POST",
    `/api/storyboards/${storyboardId}/complement-scenes`,
    { fromSceneId, toSceneId },
  );
}

export async function proposeComplementScenes(
  storyboardId: string,
  fromSceneId: string,
  toSceneId: string,
  watch: AiJobWatchOptions,
): Promise<ComplementSceneProposalDto[]> {
  const data = await request<{ jobId: string }>(
    "POST",
    `/api/storyboards/${storyboardId}/complement-scenes/proposals`,
    { fromSceneId, toSceneId },
  );
  watch.onJobId?.(data.jobId);

  const job = await awaitAiJob(data.jobId, watch);
  aiJobResultOrThrow(job, "Complement scene proposals failed.");

  const proposals = job.resultJson?.proposals;
  return Array.isArray(proposals)
    ? (proposals as ComplementSceneProposalDto[])
    : [];
}

// ── Style Presets ─────────────────────────────────────────────────────────────

export async function listStylePresets(): Promise<StylePresetDto[]> {
  const data = await request<{ stylePresets: StylePresetDto[] }>(
    "GET",
    "/api/style-presets",
  );
  return data.stylePresets;
}

export async function createCustomStyle(input: {
  name: string;
  description: string;
  prompt: string;
  referenceImageStorageKey?: string;
}): Promise<StylePresetDto> {
  const data = await request<{ stylePreset: StylePresetDto }>(
    "POST",
    "/api/style-presets",
    input,
  );
  return data.stylePreset;
}

// ── Generation Requests ───────────────────────────────────────────────────────

export async function createGenerationRequest(
  sceneId: string,
  inputJson: Record<string, unknown>,
): Promise<GenerationRequestDto> {
  return request<GenerationRequestDto>(
    "POST",
    `/api/scenes/${sceneId}/generation-requests`,
    { inputJson },
  );
}

export async function listGenerationRequests(
  sceneId: string,
): Promise<GenerationRequestDto[]> {
  const data = await request<{ generationRequests: GenerationRequestDto[] }>(
    "GET",
    `/api/scenes/${sceneId}/generation-requests`,
  );
  return data.generationRequests;
}

export async function listStoryboardGenerationRequests(
  storyboardId: string,
): Promise<GenerationRequestWithSceneTitleDto[]> {
  const data = await request<{
    generationRequests: GenerationRequestWithSceneTitleDto[];
  }>("GET", `/api/storyboards/${storyboardId}/generation-requests`);
  return data.generationRequests;
}

export async function retryGenerationRequest(
  generationRequestId: string,
): Promise<GenerationRequestDto> {
  return request<GenerationRequestDto>(
    "POST",
    `/api/generation-requests/${generationRequestId}/retry`,
  );
}

export async function cancelGenerationRequest(
  generationRequestId: string,
): Promise<GenerationRequestDto> {
  return request<GenerationRequestDto>(
    "POST",
    `/api/generation-requests/${generationRequestId}/cancel`,
  );
}

// ── Generated Images ──────────────────────────────────────────────────────────

export async function listGeneratedImages(
  sceneId: string,
): Promise<GeneratedImageDto[]> {
  const data = await request<{ generatedImages: GeneratedImageDto[] }>(
    "GET",
    `/api/scenes/${sceneId}/generated-images`,
  );
  return data.generatedImages;
}

export async function adoptGeneratedImage(
  sceneId: string,
  generatedImageId: string,
): Promise<void> {
  return request<void>(
    "POST",
    `/api/scenes/${sceneId}/generated-images/${generatedImageId}/adopt`,
  );
}

export async function getTestGenerationBatch(
  storyboardId: string,
): Promise<TestGenerationBatchDto | null> {
  const data = await request<{ batch: TestGenerationBatchDto | null }>(
    "GET",
    `/api/storyboards/${storyboardId}/test-generation/current`,
  );
  return data.batch;
}

export async function requestTestGenerationBatch(
  storyboardId: string,
  sceneId: string,
  model?: string,
): Promise<{
  batch: TestGenerationBatchDto;
  generationRequests: GenerationRequestDto[];
}> {
  return request<{
    batch: TestGenerationBatchDto;
    generationRequests: GenerationRequestDto[];
  }>("POST", `/api/storyboards/${storyboardId}/test-generation`, {
    sceneId,
    model,
  });
}

export async function confirmTestGenerationBatch(
  storyboardId: string,
  confirmedGenerationRequestId: string,
): Promise<TestGenerationBatchDto> {
  const data = await request<{ batch: TestGenerationBatchDto }>(
    "POST",
    `/api/storyboards/${storyboardId}/test-generation/confirm`,
    { confirmedGenerationRequestId },
  );
  return data.batch;
}

// The storyboard's whole sample history, newest batch first, with each sample's
// image already attached.
export async function listTestGenerationBatches(
  storyboardId: string,
): Promise<TestGenerationBatchWithVariantsDto[]> {
  const data = await request<{
    batches: TestGenerationBatchWithVariantsDto[];
  }>("GET", `/api/storyboards/${storyboardId}/test-generation/batches`);
  return data.batches;
}

export async function applyTestVariantAdjustments(
  storyboardId: string,
  variantId: string,
  adjustmentIds: TestAdjustmentId[],
): Promise<GenerationRequestDto> {
  const data = await request<{ generationRequest: GenerationRequestDto }>(
    "POST",
    `/api/storyboards/${storyboardId}/test-generation/variants/${variantId}/adjustments`,
    { adjustmentIds },
  );
  return data.generationRequest;
}

export function exportStoryboardUrl(
  storyboardId: string,
  language?: Language,
): string {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
  const qs = language ? `?lang=${language}` : "";
  return `${base}/api/storyboards/${storyboardId}/export.json${qs}`;
}

export async function exportStoryboardAssetBundle(
  storyboardId: string,
  assetSelection: "both" | "original_only" | "generated_only",
): Promise<{ exportPath: string; manifestPath: string }> {
  return request("POST", `/api/storyboards/${storyboardId}/export-assets`, {
    assetSelection,
  });
}

export async function exportStoryPanel(
  storyboardId: string,
  sceneIds: string[],
  captions: boolean,
): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(
      `${apiBase()}/api/storyboards/${storyboardId}/story-panel`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sceneIds, captions }),
      },
    );
  } catch {
    throw new ApiError(
      0,
      "API_UNREACHABLE",
      `Cannot reach the API server at ${apiBase()}. Make sure it is running (pnpm dev).`,
    );
  }
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      message = body.error?.message ?? message;
    } catch {
      // keep the status text
    }
    throw new ApiError(res.status, "EXPORT_FAILED", message);
  }
  return res.blob();
}

export async function listFilmResume(): Promise<
  Record<string, import("@gen-story/shared").FilmResumeDto>
> {
  const data = await request<{
    states: Record<string, import("@gen-story/shared").FilmResumeDto>;
  }>("GET", "/api/film-resume");
  return data.states;
}

// ── User preferences ──────────────────────────────────────────────────────────

export async function getUserLanguagePreference(): Promise<UserPreferenceDto> {
  const data = await request<{ preference: UserPreferenceDto }>(
    "GET",
    "/api/user/preferences",
  );
  return data.preference;
}

export async function setUserLanguagePreference(
  language: Language,
  agentRuntime?: "claude" | "codex" | "api",
): Promise<UserPreferenceDto> {
  const data = await request<{ preference: UserPreferenceDto }>(
    "PUT",
    "/api/user/preferences",
    { language, ...(agentRuntime == null ? {} : { agentRuntime }) },
  );
  return data.preference;
}

// ── Creative direction and change proposals ───────────────────────────────────

export async function getCreativeDirection(
  projectId: string,
): Promise<CreativeDirectionDto> {
  return request<CreativeDirectionDto>(
    "GET",
    `/api/projects/${projectId}/creative-direction`,
  );
}

export async function getChangeProposal(
  changeProposalId: string,
): Promise<ChangeProposalDto> {
  return request<ChangeProposalDto>(
    "GET",
    `/api/change-proposals/${changeProposalId}`,
  );
}

export async function decideChangeProposalItem(
  changeProposalId: string,
  itemId: string,
  approval: "approved" | "rejected",
): Promise<ChangeProposalDto> {
  return request<ChangeProposalDto>(
    "POST",
    `/api/change-proposals/${changeProposalId}/items/${itemId}/decision`,
    { approval },
  );
}

export async function selectChangeProposalChoice(
  changeProposalId: string,
  itemId: string,
  optionId: string,
): Promise<ChangeProposalDto> {
  return request<ChangeProposalDto>(
    "POST",
    `/api/change-proposals/${changeProposalId}/items/${itemId}/choice`,
    { optionId },
  );
}

export async function applyChangeProposal(
  changeProposalId: string,
): Promise<ChangeProposalDto> {
  return request<ChangeProposalDto>(
    "POST",
    `/api/change-proposals/${changeProposalId}/apply`,
  );
}

// ── Embedded agent chat ───────────────────────────────────────────────────────

export async function getAiRuntimeInfo(): Promise<AiRuntimeInfoDto> {
  return request<AiRuntimeInfoDto>("GET", "/api/ai-runtime");
}

export async function listAgentConversations(
  projectId: string,
): Promise<AgentConversationDto[]> {
  const data = await request<{ conversations: AgentConversationDto[] }>(
    "GET",
    `/api/projects/${projectId}/agent-conversations`,
  );
  return data.conversations;
}

export async function createAgentConversation(
  projectId: string,
  title?: string,
): Promise<AgentConversationDto> {
  return request<AgentConversationDto>(
    "POST",
    `/api/projects/${projectId}/agent-conversations`,
    title == null ? {} : { title },
  );
}

// `afterSequence` fetches only what this client has not rendered yet, which is
// how a reconnect resumes without replaying the whole transcript.
export async function getAgentConversation(
  conversationId: string,
  afterSequence?: number,
): Promise<AgentConversationDetailDto> {
  const query = afterSequence == null ? "" : `?afterSequence=${afterSequence}`;
  return request<AgentConversationDetailDto>(
    "GET",
    `/api/agent-conversations/${conversationId}${query}`,
  );
}

export async function postAgentChatTurn(
  conversationId: string,
  input: {
    clientRequestId: string;
    text: string;
    mentions?: SemanticMentionDto[];
  },
): Promise<{
  turn: AgentConversationTurnDto;
  message: AgentConversationMessageDto;
}> {
  return request("POST", `/api/agent-conversations/${conversationId}/turns`, {
    clientRequestId: input.clientRequestId,
    text: input.text,
    ...(input.mentions && input.mentions.length > 0
      ? { mentions: input.mentions }
      : {}),
  });
}

export async function cancelAgentChatTurn(
  turnId: string,
): Promise<AgentConversationTurnDto> {
  return request<AgentConversationTurnDto>(
    "POST",
    `/api/agent-conversation-turns/${turnId}/cancel`,
  );
}

export async function forkAgentChatSession(
  conversationId: string,
): Promise<AgentProviderBindingDto> {
  return request<AgentProviderBindingDto>(
    "POST",
    `/api/agent-conversations/${conversationId}/fork`,
  );
}

export async function compactAgentChatSession(
  conversationId: string,
): Promise<AgentProviderBindingDto> {
  return request<AgentProviderBindingDto>(
    "POST",
    `/api/agent-conversations/${conversationId}/compact`,
  );
}

export function saveFirstCut(projectId: string, photoIds: string[]) {
  return request<{ status: "created" | "existing" }>(
    "POST",
    `/api/projects/${projectId}/film/first-cut`,
    { photoIds },
  );
}

export async function getFilm(
  projectId: string,
  subtitles: import("@gen-story/shared").FilmSubtitleMode = "both",
): Promise<import("@gen-story/shared").FilmDetailDto> {
  return request(
    "GET",
    `/api/projects/${projectId}/film?subtitles=${subtitles}`,
  );
}
export async function saveFilm(
  treatment: import("@gen-story/shared").FilmTreatment,
): Promise<import("@gen-story/shared").FilmDetailDto> {
  return request("PUT", `/api/projects/${treatment.projectId}/film`, {
    ...treatment,
    expectedRevision: treatment.revision,
  });
}
export async function renderFilm(
  projectId: string,
  chapterId: string | null,
  revision: number,
  subtitles: import("@gen-story/shared").FilmSubtitleMode = "both",
): Promise<import("@gen-story/shared").FilmJob> {
  return request(
    "POST",
    chapterId
      ? `/api/projects/${projectId}/film/chapters/${chapterId}/renders`
      : `/api/projects/${projectId}/film/assembly-renders`,
    { revision, subtitles },
  );
}
/** Starts (or reuses) AI direction; an Agent call happens only for new photos or regenerate. */
export async function requestFilmDirection(
  projectId: string,
  body: {
    scope: "film" | "chapter";
    chapterId?: string;
    regenerate: boolean;
    sceneId?: string;
  },
): Promise<import("@gen-story/shared").FilmDirectionDto[]> {
  return request("POST", `/api/projects/${projectId}/film/directions`, body);
}
export async function updateFilmDirection(
  projectId: string,
  id: string,
  content: import("@gen-story/shared").FilmDirectionContentDto,
): Promise<import("@gen-story/shared").FilmDirectionDto> {
  return request("PATCH", `/api/projects/${projectId}/film/directions/${id}`, {
    content,
  });
}
export async function approveFilmDirection(
  projectId: string,
  id: string,
  expectedRevision: number,
  resolutions?: Record<string, "mine" | "draft">,
): Promise<import("@gen-story/shared").FilmDetailDto> {
  return request(
    "POST",
    `/api/projects/${projectId}/film/directions/${id}/approve`,
    { expectedRevision, ...(resolutions ? { resolutions } : {}) },
  );
}
export async function adoptOriginalImage(
  projectId: string,
  sceneId: string,
): Promise<void> {
  return request(
    "POST",
    `/api/projects/${projectId}/film/scenes/${sceneId}/original`,
  );
}
export function filmArtifactUrl(
  projectId: string,
  jobId: string,
  download = false,
): string {
  return `${apiBase()}/api/projects/${projectId}/film/artifacts/${jobId}${download ? "?download=1" : ""}`;
}

// ── Motion ────────────────────────────────────────────────────────────────────

type MotionPiece = import("@gen-story/shared").MotionPieceDto;
const motionBase = (projectId: string) => `/api/projects/${projectId}/motion`;

/** Motion DTOs carry paths on the API server. */
export function apiUrl(path: string): string {
  return `${apiBase()}${path}`;
}
export async function getMotionStudio(
  projectId: string,
): Promise<import("@gen-story/shared").MotionStudioDto> {
  return request("GET", motionBase(projectId));
}
export async function createMotion(
  projectId: string,
  input: { photoIds: string[]; line: string } & (
    | {
        mode: "place";
        start: MotionPiece["start"];
        from: string | null;
        /** The name of a song the film goes with, or an empty text. */
        song: string;
        realPhotos: MotionPiece["realPhotos"];
      }
    | {
        mode: "person";
        expression: NonNullable<MotionPiece["person"]>["expression"];
        /** A saved person, or null for a new one. */
        character: string | null;
      }
  ),
): Promise<MotionPiece> {
  return request("POST", motionBase(projectId), input);
}
export async function approveMotion(
  projectId: string,
  pieceId: string,
  existing: Record<string, string>,
): Promise<MotionPiece> {
  return request("POST", `${motionBase(projectId)}/${pieceId}/approve`, {
    existing,
  });
}
export async function reviseMotion(
  projectId: string,
  pieceId: string,
  change: string,
): Promise<MotionPiece> {
  return request("POST", `${motionBase(projectId)}/${pieceId}/revise`, {
    request: change,
  });
}
/** Manual changes: only rendered again, nothing is asked of the AI. */
export async function adjustMotion(
  projectId: string,
  pieceId: string,
  change: {
    settings: import("@gen-story/shared").MotionFilmDto["settings"];
    scenes: import("@gen-story/shared").MotionAdjustDto[];
  },
): Promise<MotionPiece> {
  return request("POST", `${motionBase(projectId)}/${pieceId}/adjust`, change);
}
export async function controlMotion(
  projectId: string,
  pieceId: string,
  action: "retry" | "cancel" | "save" | "decline",
): Promise<unknown> {
  return request("POST", `${motionBase(projectId)}/${pieceId}/${action}`);
}
export async function deleteMotion(
  projectId: string,
  pieceId: string,
): Promise<unknown> {
  return request("DELETE", `${motionBase(projectId)}/${pieceId}`);
}
