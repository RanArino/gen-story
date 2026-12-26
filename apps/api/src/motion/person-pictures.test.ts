import { fitWalk, personHeight } from "@gen-story/domain";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { cutNearPanels } from "./near-panels";
import { placeFrom, type Measured } from "./person-pages";
import { measured, nearSheet, poseSheet } from "./person-studio.fixture";
import { drawingSize, pictureSizeText } from "./pictures";
import { cutPoses } from "./pose-sheet";
import { plain } from "./motion-project.fixture";

describe("the five poses", () => {
  it("are cut at one scale with the feet under the head", async () => {
    const poses = await cutPoses(await poseSheet());
    expect(Object.keys(poses)).toHaveLength(5);
    const { body, x, y, tall } = poses.lookAside;
    expect(tall).toBe(199);
    const { data, info } = await sharp(body)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const alpha = (px: number, py: number) =>
      data[(py * info.width + px) * 4 + 3];
    // On the ground line there is the body, below it nothing.
    expect([alpha(x, y), alpha(x, y + 2)]).toEqual([255, 0]);
    expect(Math.abs(x - info.width / 2)).toBeLessThanOrEqual(1);
  });

  it("are cut without the arm of a neighbour who stands close", async () => {
    const poses = await cutPoses(await poseSheet(undefined, 110));
    for (const { body, x, y } of Object.values(poses)) {
      const { data, info } = await sharp(body)
        .raw()
        .toBuffer({ resolveWithObject: true });
      const row = [...Array(info.width).keys()].filter(
        (px) => data[((y - 60) * info.width + px) * 4 + 3]! > 0,
      );
      expect(row).toHaveLength(110);
      expect(Math.abs((row[0]! + row.at(-1)!) / 2 - x)).toBeLessThanOrEqual(1);
    }
  });

  it("lose the pale haze around them but not their own colours", async () => {
    const clear = await poseSheet();
    const hazy = await sharp({
      create: {
        ...{ width: 600, height: 260, channels: 4 },
        background: { r: 250, g: 250, b: 250, alpha: 0.5 },
      },
    })
      .composite([{ input: clear }])
      .png()
      .toBuffer();
    const { walkA } = await cutPoses(hazy);
    const { data, info } = await sharp(walkA.body)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const at = (px: number, py: number) =>
      [...data.subarray((py * info.width + px) * 4)].slice(0, 4);
    expect(at(2, 2)[3]).toBe(0);
    expect(at(walkA.x, walkA.y - 60)).toEqual([0x20, 0x30, 0x50, 255]);
  });

  it("are refused with a reason when they cannot be used", async () => {
    await expect(cutPoses(await plain("#ffffff", 600, 260))).rejects.toThrow(
      "genuinely transparent",
    );
    await expect(
      cutPoses(await poseSheet([200, 200, 200, 200])),
    ).rejects.toThrow("4 separate figures");
    await expect(
      cutPoses(await poseSheet([200, 200, 170, 200, 200])),
    ).rejects.toThrow("same scale");
    await expect(
      cutPoses(await poseSheet([230, 230, 230, 230, 230])),
    ).rejects.toThrow("cut off");
  });
});

describe("the near picture", () => {
  it("is laid on itself and changes only at the mouth", async () => {
    // The second panel lies 7, the third 14 pixels beside its place.
    const { panels, width, height, mouth } = await cutNearPanels(
      await nearSheet([4, 26, 10], 7),
    );
    expect(panels).toHaveLength(3);
    const [left, top, right, bottom] = mouth!;
    expect(right - left).toBeLessThan(0.5);
    expect(bottom - top).toBeLessThan(0.2);
    const grey = await Promise.all(
      panels.map((p) => sharp(p).greyscale().raw().toBuffer()),
    );
    for (let y = 0; y < height; y += 3)
      for (let x = 0; x < width; x += 3) {
        const [u, v] = [x / width, y / height];
        if (u > left && u < right && v > top && v < bottom) continue;
        for (const other of [grey[1]!, grey[2]!])
          expect(
            Math.abs(other[y * width + x]! - grey[0]![y * width + x]!),
          ).toBeLessThan(3);
      }
  });

  it("is refused when the panels are the same or show different pictures", async () => {
    await expect(cutNearPanels(await nearSheet([4, 4, 4]))).rejects.toThrow(
      "mouth is the same",
    );
    await expect(cutNearPanels(await poseSheet())).rejects.toThrow(
      /differs? .*more than the mouth/,
    );
  });
});

describe("a place for the person", () => {
  const size = { width: 750, height: 1000 };
  const walks = { photo: 0, action: "walkAwayAndStop" as const };
  const stands = { photo: 0, action: "stand" as const };
  const problems = (
    change: Partial<Measured>,
    page: typeof walks | typeof stands = stands,
  ) => {
    const place = placeFrom({ ...measured, ...change }, page, size);
    return "problems" in place ? place.problems.join(" ") : "";
  };
  const figure = (change: object) => ({
    figure: { ...measured.figure, ...change },
  });

  it("is kept as shares of the drawing, with a walk of whole steps", () => {
    const place = placeFrom(measured, walks, size);
    if ("problems" in place) throw new Error(place.problems.join(" "));
    const { horizon, scale, from, to } = place.figure!;
    expect([horizon, scale, ...to]).toEqual([0.5, 1, 0.4, 0.9]);
    expect(personHeight(to[1], { horizon, scale })).toBeCloseTo(0.4, 6);
    expect(from).toEqual(
      fitWalk({ horizon, scale, to, from: from!, aspect: 0.75 }).map((v) =>
        expect.closeTo(v, 6),
      ),
    );
    expect(place.areas.leaves).toEqual([[0, 0, 200 / 750, 0, 200 / 750, 0.2]]);
  });

  it("is refused in words where nobody could be", () => {
    expect(problems({ figure: null })).toMatch(/figure" is missing/);
    expect(problems(figure({ feet: [300, 450] }))).toMatch(/below the horizon/);
    expect(problems(figure({ head: 895 }))).toMatch(/horizon and the height/);
    expect(problems(figure({ feet: [300, 600], head: 535 }))).toMatch(
      /too small/,
    );
    expect(problems(figure({ feet: [740, 900] }))).toMatch(/outside/);
    expect(problems(figure({ toward: null }), walks)).toMatch(/toward/);
    expect(problems(figure({ toward: [900, 950] }), walks)).toMatch(/sideways/);
    expect(problems({}, walks)).toBe("");
  });

  it("is empty on a page without the person", () => {
    const place = placeFrom(measured, { photo: 1, action: "absent" }, size);
    expect(place).toMatchObject({ photo: 1, figure: null });
  });
});

it("asks for a drawing in the shape of its photo", async () => {
  const shape = async (width: number, height: number) =>
    pictureSizeText(await drawingSize(await plain("#fff", width, height)));
  expect(await shape(300, 400)).toBe("1152x1536 (portrait 3:4)");
  expect(await shape(400, 300)).toBe("1536x1152 (landscape 4:3)");
  expect(await shape(300, 300)).toBe("1328x1328 (square 1:1)");
  expect(await shape(1000, 300)).toBe("1776x992 (landscape 111:62)");
});
