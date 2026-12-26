import type { MotionSong, SongReading } from "@gen-story/domain";
import type { MotionAgent } from "./agent";
import { songPrompt } from "./prompts";
import { SONG_SCHEMA } from "./response-schemas";

/** Finds out about a song from its name alone. */
export async function lookUpSong(
  agent: MotionAgent,
  asked: string,
  signal: AbortSignal,
): Promise<MotionSong> {
  const { value } = await agent.ask({
    ...{ task: "song", schema: SONG_SCHEMA, images: [], signal },
    prompt: songPrompt(asked),
  });
  const { found, bpm, beats, ...about } = value as SongReading & {
    found: boolean;
  };
  if (!found || !about.title.trim())
    throw new Error(`No song was found for "${asked}".`);
  return {
    asked,
    found: {
      ...about,
      // Outside these limits it is no tempo that anyone hears.
      bpm: bpm !== null && bpm >= 40 && bpm <= 240 ? bpm : null,
      beats: beats >= 2 && beats <= 7 ? beats : 4,
    },
  };
}
