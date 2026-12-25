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
  start: "new",
  from: null,
  photoIds: ["a"],
  line: "",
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
        imageUrl: null,
        existing: [{ id: "old", imageUrl: "/files/old.jpg" }],
      },
    ],
  },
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
      start: "reuse",
      from: "ink",
      photoIds: ["c", "a"],
      line: "",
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
