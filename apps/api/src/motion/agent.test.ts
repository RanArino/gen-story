import { afterEach, expect, it, vi } from "vitest";
import { runClaudeJsonGeneration } from "../agent-runtime/stateless/claude-json-generation";
import { runCodexJsonGeneration } from "../agent-runtime/stateless/codex-json-generation";
import { CliMotionAgent, type MotionQuestion } from "./agent";

vi.mock("../agent-runtime/stateless/claude-json-generation", () => ({
  runClaudeJsonGeneration: vi.fn(async () => ({ value: {}, model: "m" })),
}));
vi.mock("../agent-runtime/stateless/codex-json-generation", () => ({
  runCodexJsonGeneration: vi.fn(async () => ({ value: {}, model: "m" })),
}));
afterEach(() => vi.clearAllMocks());

it.each([
  ["claude", runClaudeJsonGeneration],
  ["codex", runCodexJsonGeneration],
] as const)("lets only the song question search with %s", async (name, run) => {
  const agent = new CliMotionAgent(() => name);
  const ask = async (task: MotionQuestion["task"]) => {
    await agent.ask({ task, prompt: "", schema: {}, images: [] });
    return vi.mocked(run).mock.lastCall![0].webSearch;
  };
  expect(await ask("song")).toBe(true);
  for (const task of ["plan", "compose", "review", "story"] as const)
    expect(await ask(task)).toBe(false);
});
