// The sounds of a page follow from what is seen on it. No recordings and no music.
import {
  FOOT_DOWN,
  STEP_SECONDS,
  type MotionSound,
  type PagePlace,
} from "@gen-story/domain";
import type { SoundScore } from "../sound.js";
import { pageTimes, type PersonPage } from "./timeline.js";

const sound = (
  voice: MotionSound["voice"],
  offset: number,
  seconds: number,
  gain: number,
  more: Partial<MotionSound> = {},
): MotionSound => ({
  ...{ voice, at: "start", offset, seconds, gain },
  ...{ pan: 0, panTo: 0, pitch: 0, pitchTo: 0, notes: [], attack: 0.004 },
  ...{ rough: 0, rate: 0, echo: 0.2, shape: "hit", each: null },
  ...{ repeat: 1, over: 0, scatter: 0 },
  ...more,
});
/** Left to right position of something in the picture. */
const panOf = (x: number) => Math.max(-0.6, Math.min(0.6, (x - 0.5) * 1.4));

function around(place: Pick<PagePlace, "areas" | "light">, seconds: number) {
  const { leaves, water, lamps } = place.areas;
  const bed = { shape: "steady", echo: 0.1 } as const;
  const out: MotionSound[] = [];
  if (water.length)
    out.push(sound("water", 0, seconds, 0.06, { ...bed, pitch: 700 }));
  // Some air is always heard, so that no page is dead silent.
  out.push(sound("wind", 0, seconds, leaves.length ? 0.08 : 0.045, bed));
  if (leaves.length && !place.light.night)
    out.push(
      sound("bird", seconds * 0.45, 0.3, 0.045, { pan: -0.5, echo: 0.6 }),
    );
  if (place.light.night && lamps.length)
    out.push(
      sound("tone", 0, seconds, 0.008, { ...bed, pitch: 98, attack: 1 }),
    );
  return out;
}

export function pageScore(page: PersonPage): SoundScore {
  const times = pageTimes(page);
  const { seconds, hops, turns, closeUp } = times;
  const x = page.place.figure?.to[0] ?? 0.5;
  const pan = panOf(x);
  const sounds = around(page.place, seconds);
  if (page.index)
    sounds.push(
      sound("noise", 0, 0.5, 0.1, {
        ...{ pitch: 900, pitchTo: 2600, shape: "swell" },
        ...{ rough: 0.4, rate: 90 },
      }),
    );
  // A soft breath of light where the view changes.
  const light = (at: number) =>
    sound("noise", at - 0.05, 0.22, 0.07, {
      ...{ pitch: 2600, pitchTo: 900, rough: 0.2 },
    });
  hops.forEach(({ from, to, steps }, h) => {
    for (let i = 0; i < steps; i++)
      sounds.push(
        sound("step", from + (i + FOOT_DOWN) * STEP_SECONDS, 0.2, 0.42, {
          ...{ pan, echo: 0.12, pitch: i % 2 ? 318 : 300 },
          ...(h && { gain: 0.34 }),
        }),
      );
    sounds.push(light(from), light(to));
  });
  if (turns !== null) sounds.push(sound("brush", turns, 0.3, 0.06, { pan }));
  if (closeUp)
    sounds.push(
      ...(closeUp.until === null
        ? [
            sound("noise", closeUp.at, 0.45, 0.14, {
              ...{ pitch: 500, pitchTo: 1800, shape: "swell" },
              ...{ pan: 0.5, panTo: 0.2 },
            }),
          ]
        : [light(closeUp.at), light(closeUp.until)]),
      sound("press", closeUp.says, 0.15, 0.07, { pan: -0.3, pitch: 240 }),
      sound("tone", closeUp.at + 0.3, seconds - closeUp.at, 0.028, {
        ...{ pitch: 220, attack: 0.9, echo: 0.6 },
      }),
      sound("tone", closeUp.ends, 2.6, 0.03, {
        ...{ pitch: 277.2, attack: 0.6, echo: 0.7 },
      }),
    );
  return {
    ...{ format: "portrait", seconds, sounds },
    params: [
      {
        ...{ name: "start", kind: "cue", picture: null, meaning: "" },
        values: [[0]],
      },
    ],
  };
}
