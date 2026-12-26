import { loadFilmTemplateCatalog } from "@gen-story/infrastructure/film";
import {
  CharacterLibrary,
  MotionLibrary,
} from "@gen-story/infrastructure/motion";
import { FilmService } from "../film/service";
import { SqliteFilmRepository } from "../film/repository";
import { SqliteFilmDirectionRepository } from "../film/direction-repository";
import { AgentFilmDirectionPlanner } from "../film/direction-planner";
import { runCodexImageGeneration } from "../agent-runtime/stateless/codex-image-generation";
import { CliMotionAgent } from "../motion/agent";
import { pictureSizeText } from "../motion/pictures";
import { SqliteMotionPieceRepository } from "../motion/repository";
import { MotionService } from "../motion/service";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { GoogleGenAI } from "@google/genai";

import type {
  ApplicationDependencies,
  AgentRuntimeSelection,
} from "@gen-story/application";

import type { AgentSessionCapabilities } from "../agent-runtime/agent-session-events";
import {
  agentRuntimeCapabilities,
  agentRuntimeWallet,
  assertLocalDeploymentForCliRuntime,
  resolveAgentRuntimeSelection,
  resolveDeployTarget,
  type AgentRuntimeAvailability,
} from "../agent-runtime/runtime-config";
import { NativeSessionAgentTurnRunner } from "../agent-chat/native-session-runner";
import { LocalAuthContext } from "../auth/local-auth";
import { ClaudeComplementSceneProposalAdapter } from "../complement-scenes/claude-complement-scene-proposal";
import { CodexComplementSceneProposalAdapter } from "../complement-scenes/codex-complement-scene-proposal";
import type { GenStorySqliteClient } from "../db/client";
import { createSqliteRepositories } from "../db/repositories";
import { LocalProgressEvents } from "../jobs/local-progress-events";
import { SqliteJobQueue } from "../jobs/sqlite-job-queue";
import { GeminiImageGenerationAdapter } from "../generation/gemini-image-generation";
import { MockImageGenerationAdapter } from "../generation/mock-image-generation";
import { KeyColorGradeImageGenerationAdapter } from "../generation/key-color-grade-image-generation";
import { RoutingImageGenerationAdapter } from "../generation/routing-image-generation";
import { AutomaticImageGenerationAdapter } from "../generation/automatic-image-generation";
import { CodexImageGenerationAdapter } from "../generation/codex-image-generation";
import { buildCharacterSheetStorageKey } from "../storage/storage-keys";
import { AutomaticCharacterSheetGenerationAdapter } from "../generation/character-sheet-generation";
import {
  DEFAULT_OPENAI_IMAGE_GENERATION_INTERVAL_MS,
  OpenAiImageGenerationAdapter,
} from "../generation/openai-image-generation";
import { LocalImagePreprocessingAdapter } from "../images/local-image-preprocessing";
import type { McpToolCallAuditPort } from "../mcp/tool-call-audit";
import { ClaudePhotoAnalysisGenerationAdapter } from "../photo-analysis/claude-photo-analysis-generation";
import { CodexPhotoAnalysisGenerationAdapter } from "../photo-analysis/codex-photo-analysis-generation";
import {
  DEFAULT_GEMINI_PHOTO_ANALYSIS_MODEL,
  GeminiPhotoAnalysisGenerationAdapter,
} from "../photo-analysis/gemini-photo-analysis-generation";
import { LocalPhotoAnalysisGenerationAdapter } from "../photo-analysis/local-photo-analysis-generation";
import {
  DEFAULT_GEMINI_COMPLEMENT_SCENE_MODEL,
  GeminiComplementSceneProposalAdapter,
} from "../complement-scenes/gemini-complement-scene-proposal";
import { ClaudeSceneFillGenerationAdapter } from "../scene-fill/claude-scene-fill-generation";
import { CodexSceneFillGenerationAdapter } from "../scene-fill/codex-scene-fill-generation";
import {
  DEFAULT_GEMINI_SCENE_FILL_MODEL,
  GeminiSceneFillGenerationAdapter,
} from "../scene-fill/gemini-scene-fill-generation";
import { LocalObjectStorage } from "../storage/local-object-storage";
import { ClaudeStorySetupGenerationAdapter } from "../story-setup/claude-story-setup-generation";
import { CodexStorySetupGenerationAdapter } from "../story-setup/codex-story-setup-generation";
import {
  DEFAULT_GEMINI_STORY_SETUP_MODEL,
  GeminiStorySetupGenerationAdapter,
} from "../story-setup/gemini-story-setup-generation";
import { LocalStorySetupGenerationAdapter } from "../story-setup/local-story-setup-generation";

export type ApiAgentRuntimeInfo = {
  selection: AgentRuntimeSelection;
  wallet: "api_key" | "subscription";
  capabilities: AgentSessionCapabilities | null;
  // Filled in synchronously here as "not_applicable"/"unchecked"; server.ts
  // resolves the real value (a live CLI probe) before the router starts
  // accepting requests, so route handlers always see a checked result.
  availability: AgentRuntimeAvailability;
};

export type TextVisionGenerationPorts = Pick<
  ApplicationDependencies,
  | "sceneFillGeneration"
  | "complementSceneProposal"
  | "photoAnalysisGeneration"
  | "storySetupGeneration"
>;

// The router needs the concrete emitter, not just the port, because the SSE
// route subscribes to it.
export type ApiDependencies = ApplicationDependencies & {
  film?: FilmService;
  motion?: MotionService;
  progressEvents: LocalProgressEvents;
  agentRuntime: ApiAgentRuntimeInfo;
  // MCP tool-call audit. Not an application port: the MCP layer records calls
  // the application layer never sees, including rejected ones.
  mcpToolCallAudits: McpToolCallAuditPort;
  textVisionGenerationPorts?: (
    selection: AgentRuntimeSelection,
  ) => TextVisionGenerationPorts;
};

function createTextVisionGenerationPorts(
  selection: AgentRuntimeSelection,
  objectStorage: LocalObjectStorage,
  env: NodeJS.ProcessEnv,
): TextVisionGenerationPorts {
  if (selection === "codex") {
    return {
      sceneFillGeneration: new CodexSceneFillGenerationAdapter(objectStorage),
      complementSceneProposal: new CodexComplementSceneProposalAdapter(
        objectStorage,
      ),
      photoAnalysisGeneration: new CodexPhotoAnalysisGenerationAdapter(
        objectStorage,
      ),
      storySetupGeneration: new CodexStorySetupGenerationAdapter(),
    };
  }
  if (selection === "claude") {
    return {
      sceneFillGeneration: new ClaudeSceneFillGenerationAdapter(objectStorage),
      complementSceneProposal: new ClaudeComplementSceneProposalAdapter(
        objectStorage,
      ),
      photoAnalysisGeneration: new ClaudePhotoAnalysisGenerationAdapter(
        objectStorage,
      ),
      storySetupGeneration: new ClaudeStorySetupGenerationAdapter(),
    };
  }

  const geminiApiKey = env.GEMINI_API_KEY;
  // Photo-aware AI requires Gemini at runtime; the adapter throws a clear
  // error if GEMINI_API_KEY is unset. Tests inject mock ports instead.
  const sceneFillGeneration = new GeminiSceneFillGenerationAdapter(
    objectStorage,
    geminiApiKey,
    env.GEMINI_SCENE_FILL_MODEL ?? DEFAULT_GEMINI_SCENE_FILL_MODEL,
  );
  const complementSceneProposal = new GeminiComplementSceneProposalAdapter(
    objectStorage,
    geminiApiKey,
    env.GEMINI_COMPLEMENT_SCENE_MODEL ?? DEFAULT_GEMINI_COMPLEMENT_SCENE_MODEL,
  );
  const photoAnalysisGeneration = geminiApiKey
    ? new GeminiPhotoAnalysisGenerationAdapter(
        objectStorage,
        geminiApiKey,
        env.GEMINI_PHOTO_ANALYSIS_MODEL ?? DEFAULT_GEMINI_PHOTO_ANALYSIS_MODEL,
      )
    : new LocalPhotoAnalysisGenerationAdapter();
  // Step 4 falls back to the deterministic template rather than failing, so a
  // setup without a Gemini key still walks all five steps.
  const storySetupGeneration = geminiApiKey
    ? new GeminiStorySetupGenerationAdapter(
        geminiApiKey,
        env.GEMINI_STORY_SETUP_MODEL ?? DEFAULT_GEMINI_STORY_SETUP_MODEL,
      )
    : new LocalStorySetupGenerationAdapter();

  return {
    sceneFillGeneration,
    complementSceneProposal,
    photoAnalysisGeneration,
    storySetupGeneration,
  };
}

// Vertex AI bills image generation to a GCP project and authenticates with
// Application Default Credentials (`gcloud auth application-default login`);
// the Developer API key's free tier allows zero image requests.
export function createGeminiImageClient(
  env: NodeJS.ProcessEnv,
): GoogleGenAI | null {
  if (env.GEMINI_USE_VERTEXAI === "true") {
    const project = env.GOOGLE_CLOUD_PROJECT;
    if (!project) {
      throw new Error(
        "GOOGLE_CLOUD_PROJECT is required when GEMINI_USE_VERTEXAI=true.",
      );
    }
    return new GoogleGenAI({
      vertexai: true,
      project,
      location: env.GOOGLE_CLOUD_LOCATION || "global",
    });
  }
  return env.GEMINI_API_KEY
    ? new GoogleGenAI({ apiKey: env.GEMINI_API_KEY })
    : null;
}

export function createApiContext(
  client: GenStorySqliteClient,
  env: NodeJS.ProcessEnv = process.env,
): ApiDependencies {
  const repos = createSqliteRepositories(client.db);
  const objectStorage = new LocalObjectStorage();
  const imagePreprocessing = new LocalImagePreprocessingAdapter({
    scenes: repos.scenes,
    photoAssets: repos.photoAssets,
    objectStorage,
    storyboards: repos.storyboards,
    stylePresets: repos.stylePresets,
    aiJobs: repos.aiJobs,
  });

  const openaiApiKey = env.OPENAI_API_KEY;
  const configuredImageGenerationIntervalMs = Number(
    env.OPENAI_IMAGE_GENERATION_INTERVAL_MS,
  );
  const imageGenerationIntervalMs =
    Number.isFinite(configuredImageGenerationIntervalMs) &&
    configuredImageGenerationIntervalMs > 0
      ? configuredImageGenerationIntervalMs
      : DEFAULT_OPENAI_IMAGE_GENERATION_INTERVAL_MS;
  const deployTarget = resolveDeployTarget(env);
  const geminiImageClient = createGeminiImageClient(env);
  const geminiImageGeneration = geminiImageClient
    ? new GeminiImageGenerationAdapter(objectStorage, geminiImageClient)
    : null;
  const automaticImageGeneration = new AutomaticImageGenerationAdapter(
    deployTarget === "local"
      ? new CodexImageGenerationAdapter(objectStorage, { environment: env })
      : null,
    geminiImageGeneration,
    {
      environment: env,
      canFallback: async (requestId) =>
        (await repos.generationRequests.findById(requestId))?.status ===
        "running",
    },
  );
  // Explicit API choices retain their existing no-credential mock behavior.
  // Automatic requires a real provider and never silently returns a mock.
  const imageGeneration = new KeyColorGradeImageGenerationAdapter(
    new RoutingImageGenerationAdapter(
      geminiImageGeneration ?? new MockImageGenerationAdapter(objectStorage),
      openaiApiKey
        ? new OpenAiImageGenerationAdapter(objectStorage, openaiApiKey, {
            requestIntervalMs: imageGenerationIntervalMs,
          })
        : new MockImageGenerationAdapter(objectStorage),
      automaticImageGeneration,
    ),
    objectStorage,
  );

  // R1.1/R1.2/R2.1: a single env var selects the runtime for every
  // text/vision capability; unknown values and non-local CLI selection fail
  // fast here rather than falling back silently.
  const configuredRuntime = resolveAgentRuntimeSelection(env);
  assertLocalDeploymentForCliRuntime(configuredRuntime, deployTarget);

  const characterSheetStorageKey = (input: {
    requestId: string;
    inputJson: Record<string, unknown>;
  }) =>
    buildCharacterSheetStorageKey({
      jobId: input.requestId,
      projectId: String(input.inputJson.projectId),
      storyboardId: String(input.inputJson.storyboardId),
    });
  const characterSheetGeneration = new AutomaticCharacterSheetGenerationAdapter(
    new AutomaticImageGenerationAdapter(
      deployTarget === "local"
        ? new CodexImageGenerationAdapter(objectStorage, {
            environment: env,
            storageKeyForInput: characterSheetStorageKey,
          })
        : null,
      geminiImageClient
        ? new GeminiImageGenerationAdapter(
            objectStorage,
            geminiImageClient,
            characterSheetStorageKey,
          )
        : null,
      {
        environment: env,
        canFallback: async (jobId) =>
          (await repos.aiJobs.findById(jobId))?.status === "running",
      },
    ),
  );

  const {
    sceneFillGeneration,
    complementSceneProposal,
    photoAnalysisGeneration,
    storySetupGeneration,
  } = createTextVisionGenerationPorts(configuredRuntime, objectStorage, env);

  const progressEvents = new LocalProgressEvents();

  const agentRuntime: ApiAgentRuntimeInfo = {
    selection: configuredRuntime,
    wallet: agentRuntimeWallet(configuredRuntime),
    capabilities: agentRuntimeCapabilities(configuredRuntime),
    availability:
      configuredRuntime === "api"
        ? ({ status: "not_applicable" } as AgentRuntimeAvailability)
        : ({ status: "unchecked" } as AgentRuntimeAvailability),
  };

  // A dedicated empty directory outside the repository, because a CLI session
  // adopts its working directory's project context: started in the repo, Codex
  // ingested this project's AGENTS.md and began running shell commands to
  // explore the source tree. A chat about tone and style needs none of that —
  // everything it may touch comes through the MCP endpoint over HTTP.
  const agentChatWorkingDirectory = join(tmpdir(), "gen-story-agent-chat");
  mkdirSync(agentChatWorkingDirectory, { recursive: true });

  // Reads `agentRuntime.availability` through the object, not a copy, so the
  // runner sees the real result once server.ts finishes its startup probe.
  const agentTurnRunner = new NativeSessionAgentTurnRunner({
    selection: () => agentRuntime.selection,
    availability: () => agentRuntime.availability,
    model: env.GEN_STORY_AGENT_CHAT_MODEL?.trim() || null,
    workingDirectory: agentChatWorkingDirectory,
    allowedWorkingDirectoryRoot: agentChatWorkingDirectory,
    apiBaseUrl:
      env.GEN_STORY_API_BASE_URL?.trim() ||
      `http://127.0.0.1:${env.API_PORT ?? 4000}`,
    environment: env,
  });

  return {
    ...repos,
    film: new FilmService(
      { ...repos, objectStorage },
      new SqliteFilmRepository(client.db),
      undefined,
      {
        repository: new SqliteFilmDirectionRepository(client.db),
        // Reads the live selection so a Settings change applies to the next request.
        planner: new AgentFilmDirectionPlanner(
          objectStorage,
          () => agentRuntime.selection,
        ),
      },
      loadFilmTemplateCatalog(),
    ),
    motion: new MotionService(
      { ...repos, objectStorage },
      new SqliteMotionPieceRepository(client.db),
      // Saved motions live beside the database: data/motions by default.
      new MotionLibrary(resolve(dirname(client.sqlite.name), "motions")),
      new CharacterLibrary(resolve(dirname(client.sqlite.name), "characters")),
      new CliMotionAgent(() => agentRuntime.selection),
      // Drawings always come from the Codex login, also when Claude writes the motion.
      (prompt, images, size) =>
        runCodexImageGeneration({
          prompt,
          images,
          size: pictureSizeText(size),
          quality: "high",
          timeoutMs: 420_000,
        }),
      () => agentRuntime.selection !== "api",
    ),
    objectStorage,
    imagePreprocessing,
    imageGeneration,
    characterSheetGeneration,
    sceneFillGeneration,
    complementSceneProposal,
    photoAnalysisGeneration,
    storySetupGeneration,
    jobQueue: new SqliteJobQueue(repos.aiJobs, progressEvents),
    progressEvents,
    authContext: new LocalAuthContext(repos),
    agentTurnRunner,
    agentRuntime,
    textVisionGenerationPorts: (selection) =>
      createTextVisionGenerationPorts(selection, objectStorage, env),
  };
}
