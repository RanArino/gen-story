// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type {
  MotionPieceDto,
  MotionStudioDto,
  PhotoAssetDto,
} from "@gen-story/shared";
import messages from "../../i18n/messages/en.json";
import * as api from "../../lib/api-client";
import { MotionPage } from "./MotionPage";

vi.mock("../AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("../../lib/api-client", () => ({
  apiUrl: (path: string) => path,
  getMotionStudio: vi.fn(),
  listPhotoAssets: vi.fn(),
  createMotion: vi.fn(async () => ({})),
  approveMotion: vi.fn(async () => ({})),
  controlMotion: vi.fn(async () => ({})),
  adjustMotion: vi.fn(async () => ({})),
  reviseMotion: vi.fn(async () => ({})),
  deleteMotion: vi.fn(async () => ({})),
}));

const saved = {
  slug: "ink",
  builtIn: true,
  parent: null,
  savedAt: null,
  title: "Ink eyes",
  feeling: "f",
  style: "ink",
  motion: "m",
  sound: "s",
  format: "portrait" as const,
  seconds: 16,
  photosNeeded: 2,
  previewUrl: "/api/motions/ink/preview.mp4",
  posterUrl: null,
};
const piece = (change: Partial<MotionPieceDto>): MotionPieceDto => ({
  id: "p1",
  createdAt: "2026-12-25T00:00:00.000Z",
  mode: "place",
  person: null,
  start: "new",
  from: null,
  photoIds: ["a"],
  line: "",
  realPhotos: "none",
  state: "ready",
  failedAt: null,
  error: null,
  model: "m",
  plan: {
    title: "Cut paper",
    feeling: "f",
    style: "s",
    motion: "m",
    sound: "s",
    drawings: [
      {
        name: "sky",
        photoId: "a",
        prompt: "p",
        anchor: "the peak",
        variation: "grass",
        imageUrl: null,
        existing: [{ id: "old", imageUrl: "/files/old.jpg" }],
      },
    ],
  },
  film: null,
  imagesMade: 0,
  remarks: null,
  request: null,
  videoUrl: null,
  posterUrl: null,
  savedAs: null,
  canSave: false,
  progress: null,
  stopping: false,
  ...change,
});
const show = async (change: Partial<MotionStudioDto> = {}) => {
  vi.mocked(api.getMotionStudio).mockResolvedValue({
    ready: true,
    pieces: [],
    motions: [saved],
    ...change,
  });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <MotionPage projectId="project" />
    </NextIntlClientProvider>,
  );
  await screen.findByRole("img", { name: "photo c" });
  await screen.findByRole("button", { name: "Use this motion" });
};
const button = (name: string | RegExp) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

beforeEach(() => {
  vi.mocked(api.listPhotoAssets).mockResolvedValue(
    ["a", "b", "c"].map(
      (id) =>
        ({
          id,
          name: `photo ${id}`,
          storageKey: id,
        }) as unknown as PhotoAssetDto,
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("reuses a saved motion with exactly the photos it needs, in the chosen order", async () => {
  await show();
  expect(button("See a plan").disabled).toBe(true);
  fireEvent.click(button("Use this motion"));
  fireEvent.click(screen.getByRole("checkbox", { name: "photo c" }));
  expect(button("See a plan").disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "photo a" }));
  expect(
    screen.getByRole<HTMLInputElement>("checkbox", { name: "photo b" })
      .disabled,
  ).toBe(true);
  fireEvent.click(button("See a plan"));
  await waitFor(() =>
    expect(api.createMotion).toHaveBeenCalledWith("project", {
      mode: "place",
      start: "reuse",
      from: "ink",
      photoIds: ["c", "a"],
      line: "",
      realPhotos: "last",
    }),
  );
});

it("says how many images a plan costs before anything is drawn", async () => {
  await show({ pieces: [piece({ state: "planned" })] });
  expect(button("Make this (1 new image)")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("radio", {
      name: "Use this existing picture of the photo",
    }),
  );
  fireEvent.click(button("Make this (no new images)"));
  await waitFor(() =>
    expect(api.approveMotion).toHaveBeenCalledWith("project", "p1", {
      sky: "old",
    }),
  );
});

it("plays a finished film and saves its motion", async () => {
  await show({ pieces: [piece({ videoUrl: "/film?v=1", canSave: true })] });
  expect(screen.getByLabelText("Cut paper").getAttribute("src")).toBe(
    "/film?v=1",
  );
  fireEvent.click(button("Save this motion"));
  await waitFor(() =>
    expect(api.controlMotion).toHaveBeenCalledWith("project", "p1", "save"),
  );
});

it("shows the current step, can stop, and holds back other work", async () => {
  await show({
    pieces: [
      piece({ state: "composing", progress: { step: "write", done: null } }),
    ],
  });
  expect(screen.getByRole("status").textContent).toContain(
    "Building the motion and sound",
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "photo a" }));
  expect(button("See a plan").disabled).toBe(true);
  fireEvent.click(button("Stop"));
  await waitFor(() =>
    expect(api.controlMotion).toHaveBeenCalledWith("project", "p1", "cancel"),
  );
});

it("continues a stopped film and shows the server's message when that fails", async () => {
  vi.mocked(api.controlMotion).mockRejectedValueOnce(new Error("Still busy"));
  await show({
    pieces: [
      piece({ state: "failed", failedAt: "composing", error: "syntax" }),
    ],
  });
  const alert = screen.getByRole("alert");
  expect(within(alert).getByText("syntax")).toBeTruthy();
  fireEvent.click(button("Continue"));
  expect(await screen.findByText("Still busy")).toBeTruthy();
});

it("explains when the chosen runtime cannot make motion", async () => {
  await show({ ready: false });
  expect(screen.getByRole("note").textContent).toContain("Settings");
});

it("changes one photo of a finished film by hand and leaves the rest to the AI", async () => {
  const adjust = { strength: 1, length: 1, focus: null, off: [] };
  const scene = (photoId: string, label: string) => ({
    photoId,
    anchor: `anchor ${photoId}`,
    variation: "v",
    seconds: 8,
    focus: [500, 700] as [number, number],
    parts: [{ name: "sway", label }],
    adjust,
    imageUrl: null,
  });
  const settings = { strength: 1, length: 1, realPhotos: "none" as const };
  await show({
    pieces: [
      piece({
        videoUrl: "/film?v=1",
        film: {
          ...{ width: 1080, height: 1440, settings },
          scenes: [scene("a", "Leaves"), scene("b", "Water")],
        },
      }),
    ],
  });
  expect(button("Apply changes").disabled).toBe(true);
  const whole = within(screen.getByRole("group", { name: "Whole film" }));
  // The second photo also begins with what the first one ends on.
  fireEvent.click(whole.getByRole("radio", { name: "Only the last one" }));
  expect(button("Apply changes (export 1 scene)").disabled).toBe(false);
  fireEvent.click(whole.getByRole("radio", { name: "After every drawing" }));
  expect(button("Apply changes (export 2 scenes)").disabled).toBe(false);
  fireEvent.click(whole.getByRole("radio", { name: /Never/ }));
  const second = within(screen.getByRole("group", { name: "Photo 2" }));
  fireEvent.click(second.getByRole("checkbox", { name: "Water" }));
  fireEvent.keyDown(second.getByRole("button", { name: /works from/ }), {
    key: "ArrowRight",
  });
  fireEvent.change(second.getByRole("slider", { name: /Length/ }), {
    target: { value: "1.5" },
  });
  // The whole film is the sum of its scenes: 8 + 12 seconds.
  expect(screen.getByText("20.0 s")).toBeTruthy();
  fireEvent.click(button("Apply changes (export 1 scene)"));
  await waitFor(() =>
    expect(api.adjustMotion).toHaveBeenCalledWith("project", "p1", {
      settings,
      scenes: [
        adjust,
        { strength: 1, length: 1.5, focus: [515, 700], off: ["sway"] },
      ],
    }),
  );
});

it("lets a repeatable motion take as many photos as wanted", async () => {
  await show({ motions: [{ ...saved, photosNeeded: null }] });
  fireEvent.click(button("Use this motion"));
  // Such a film stays drawn unless the creator wants the real photos.
  const never = screen.getByRole<HTMLInputElement>("radio", { name: /Never/ });
  expect(never.checked).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Only the last one" }));
  for (const name of ["photo a", "photo b", "photo c"])
    fireEvent.click(screen.getByRole("checkbox", { name }));
  fireEvent.click(button("See a plan"));
  await waitFor(() =>
    expect(vi.mocked(api.createMotion).mock.calls[0]![1]).toMatchObject({
      photoIds: ["a", "b", "c"],
      realPhotos: "last",
    }),
  );
});

const story = {
  message: "She learns to ask for help",
  change: "At the end she turns back",
  look: "Ink and wash",
  who: "A woman in a grey coat",
  pages: [
    {
      photoId: "a",
      action: "walkAway" as const,
      words: ["ひとりで", "来た"],
      says: null,
      adds: "She is alone",
    },
  ],
};
const told = (change: Partial<MotionPieceDto> = {}) =>
  piece({
    mode: "person",
    state: "planned",
    person: {
      expression: "hide",
      story,
      heardAs: "Someone walks alone",
      talk: [{ by: "ai", text: "Who is waiting?" }],
    },
    ...change,
  });

it("asks for a story with a person and lets the creator choose the face", async () => {
  await show();
  for (const name of ["photo a", "photo b"])
    fireEvent.click(screen.getByRole("checkbox", { name }));
  fireEvent.click(screen.getByRole("radio", { name: /With a person/ }));
  expect(screen.queryByRole("button", { name: "Use this motion" })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Hide the expression" }));
  fireEvent.click(button("Ask for a story"));
  await waitFor(() =>
    expect(api.createMotion).toHaveBeenCalledWith("project", {
      mode: "person",
      photoIds: ["a", "b"],
      line: "",
      expression: "hide",
    }),
  );
});

it("shows the story in words and sends the creator's answer", async () => {
  await show({ pieces: [told()] });
  for (const text of [story.message, "Someone walks alone", "Who is waiting?"])
    expect(screen.getByText(text)).toBeTruthy();
  const send = button("Send and change the story");
  expect(send.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("What is wrong or missing"), {
    target: { value: "Nobody waits" },
  });
  fireEvent.click(send);
  await waitFor(() =>
    expect(api.reviseMotion).toHaveBeenCalledWith(
      "project",
      "p1",
      "Nobody waits",
    ),
  );
});
