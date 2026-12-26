import { runClaudeJsonGeneration } from "../agent-runtime/stateless/claude-json-generation";
import { runCodexJsonGeneration } from "../agent-runtime/stateless/codex-json-generation";
import type { AgentRuntimeSelection } from "../agent-runtime/runtime-config";

export type MotionQuestion = {
  task:
    | "song"
    | "plan"
    | "compose"
    | "place"
    | "review"
    | "story"
    | "read"
    | "look";
  prompt: string;
  schema: Record<string, unknown>;
  /** JPEG images, in the order the prompt names them. */
  images: Uint8Array[];
  signal?: AbortSignal;
};
export interface MotionAgent {
  ask(question: MotionQuestion): Promise<{ value: unknown; model: string }>;
}

/** Writing a whole motion takes minutes; a plan should not. */
const TIMEOUT_MS = {
  song: 240_000,
  plan: 300_000,
  compose: 1_500_000,
  place: 900_000,
  review: 1_500_000,
  story: 400_000,
  read: 240_000,
  look: 400_000,
};

/**
 * One-off calls to the runtime chosen in Settings. The CLI gets no project files and no tools,
 * except that the question about a song, which holds nothing but its name, may search the web.
 */
export class CliMotionAgent implements MotionAgent {
  constructor(private readonly selection: () => AgentRuntimeSelection) {}
  async ask(question: MotionQuestion) {
    const runtime = this.selection();
    if (runtime === "api")
      throw new Error(
        "Motion needs the Claude or Codex runtime. Change the AI runtime in Settings.",
      );
    const input = {
      prompt: question.prompt,
      jsonSchema: question.schema,
      images: question.images.map((body) => ({ mimeType: "image/jpeg", body })),
      webSearch: question.task === "song",
      timeoutMs: TIMEOUT_MS[question.task],
      signal: question.signal,
    };
    const parse = (text: string, model: string) => ({
      value: JSON.parse(text) as unknown,
      model,
    });
    return runtime === "claude"
      ? runClaudeJsonGeneration(input, parse)
      : runCodexJsonGeneration(input, parse);
  }
}
