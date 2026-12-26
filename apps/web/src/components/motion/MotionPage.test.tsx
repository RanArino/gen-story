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
  PersonFilmDto,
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
  song: null,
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
    song: null,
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
    characters: [],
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
      song: "",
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

const lemon = { asked: "Lemon", title: "Lemon", artist: "Yonezu", bpm: 87.4 };
it("takes the name of a song and shows what the film took from it", async () => {
  const planned = piece({ state: "planned", song: lemon });
  await show({
    pieces: [{ ...planned, plan: { ...planned.plan!, song: "Rain as ink" } }],
  });
  const plan = screen.getByText("Song").parentElement!;
  expect(plan.textContent).toContain("Lemon / Yonezu (about 87 BPM)");
  expect(plan.textContent).toContain("Rain as ink");
  // Another plan is for the same song.
  fireEvent.click(button("See another plan"));
  await waitFor(() =>
    expect(vi.mocked(api.createMotion).mock.calls[0]![1]).toMatchObject({
      song: "Lemon",
    }),
  );

  const name = screen.getByRole("textbox", { name: /Song/ });
  fireEvent.change(name, { target: { value: "Let It Be" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "photo a" }));
  fireEvent.click(button("See a plan"));
  await waitFor(() =>
    expect(vi.mocked(api.createMotion).mock.lastCall![1]).toMatchObject({
      song: "Let It Be",
    }),
  );
  fireEvent.click(screen.getByRole("radio", { name: /person/i }));
  expect(screen.queryByRole("textbox", { name: /Song/ })).toBeNull();
});

it("says which song could not be looked up", async () => {
  const song = { asked: "Lemmon", title: null, artist: null, bpm: null };
  const failed = { state: "failed", failedAt: "planning", plan: null } as const;
  await show({ pieces: [piece({ ...failed, song, error: "No song" })] });
  expect(screen.getByRole("alert").textContent).toContain("“Lemmon”");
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
const none = { needed: 0, max: 0 };
const redraw = { needed: 2, max: 3 };
const told = ({
  person,
  ...change
}: Omit<Partial<MotionPieceDto>, "person"> & {
  person?: Partial<PersonFilmDto>;
} = {}) =>
  piece({
    mode: "person",
    state: "planned",
    person: {
      ...{ expression: "hide", character: null, story, cast: null },
      ...{ heardAs: "Someone walks alone", seenAs: null, pending: null },
      talk: [{ by: "ai", text: "Who is waiting?" }],
      images: { cast: redraw, film: { needed: 3, max: 5 }, redraw },
      ...person,
    },
    ...change,
  });
const pose = {
  ...{ url: "/files/pose.png", width: 200, height: 800 },
  ...{ x: 100, y: 780, tall: 760 },
};
const cast = {
  sheetUrl: "/files/sheet.png",
  poses: {
    ...{ walkA: pose, walkB: pose, stand: pose },
    ...{ lookUp: pose, lookAside: pose },
  },
};

it("asks for a story with a person and lets the creator choose the face", async () => {
  const film = { slug: "her", who: "A saved woman", looks: ["Ink"] };
  await show({ characters: [{ ...film, sheetUrl: "/files/her.png" }] });
  for (const name of ["photo a", "photo b"])
    fireEvent.click(screen.getByRole("checkbox", { name }));
  fireEvent.click(screen.getByRole("radio", { name: /With a person/ }));
  expect(screen.queryByRole("button", { name: "Use this motion" })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Hide the expression" }));
  fireEvent.click(screen.getByRole("radio", { name: /A saved woman/ }));
  fireEvent.click(button("Ask for a story"));
  await waitFor(() =>
    expect(api.createMotion).toHaveBeenCalledWith("project", {
      mode: "person",
      photoIds: ["a", "b"],
      line: "",
      expression: "hide",
      character: "her",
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

it("names the new images before the person and before the film are drawn", async () => {
  await show({ pieces: [told()] });
  // An existing picture is used for the place, but the person comes first.
  fireEvent.click(
    screen.getByRole("radio", {
      name: "Use this existing picture of the photo",
    }),
  );
  expect(screen.getByText(/2 new images, at most 4 then/)).toBeTruthy();
  fireEvent.click(
    button("Draw the person for this story (2 new images, at most 3)"),
  );
  await waitFor(() =>
    expect(api.approveMotion).toHaveBeenCalledWith("project", "p1", {
      sky: "old",
    }),
  );
});

it("shows the person, how they move, and draws them again when asked", async () => {
  const images = { cast: none, film: { needed: 3, max: 5 }, redraw };
  await show({ pieces: [told({ state: "cast", person: { cast, images } })] });
  expect(
    screen.getByRole("img", { name: /A woman in a grey coat/ }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Walks (feet)" }));
  expect(screen.getByRole("img", { name: "Walks (feet)" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("What should be drawn differently"), {
    target: { value: "A red coat" },
  });
  fireEvent.click(button("Draw the person again (2 new images, at most 3)"));
  await waitFor(() =>
    expect(api.reviseMotion).toHaveBeenCalledWith(
      "project",
      "p1",
      "A red coat",
    ),
  );
  fireEvent.click(
    button("Make the film with this person (3 new images, at most 5)"),
  );
  await waitFor(() =>
    expect(api.approveMotion).toHaveBeenCalledWith("project", "p1", {}),
  );
});

it("tells what a first viewer took from the film and lets a change wait", async () => {
  const film = { needed: 1, max: 3 };
  await show({
    pieces: [
      told({
        ...{ state: "ready", videoUrl: "/film?v=1" },
        person: {
          ...{ cast, seenAs: "She turns back", character: "her" },
          pending: { request: "Show her near", reply: "I will draw her near" },
          images: { cast: none, film, redraw },
        },
      }),
    ],
  });
  for (const text of ["She turns back", "I will draw her near"])
    expect(screen.getByText(text)).toBeTruthy();
  fireEvent.click(button("Make this change (1 new image, at most 3)"));
  await waitFor(() =>
    expect(api.approveMotion).toHaveBeenCalledWith("project", "p1", {}),
  );
  fireEvent.click(button("Leave it as it is"));
  await waitFor(() =>
    expect(api.controlMotion).toHaveBeenCalledWith("project", "p1", "decline"),
  );
});
