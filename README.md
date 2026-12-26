# Gen Story

A locally-run demo app for turning your photos into AI-powered story visuals.
Upload photos, build a storyboard, generate an AI image per scene, and review
the results, then create and download films from the Film stage. The Motion screen
makes short drawn films from your photos: either the places themselves move, or an
invented person walks through them and tells a story.

This repository is published as a **public demo**: it runs entirely on your own
machine (local SQLite + local file storage) and needs no cloud setup. See
[docs/known-limitations.md](docs/known-limitations.md) for what is intentionally
out of scope in this version.

## Prerequisites

- Node.js ≥ 22
- pnpm ≥ 9

Install pnpm if needed:

```sh
npm install -g pnpm
```

## Clone and Install

```sh
git clone <repo-url>
cd gen-story
pnpm install
```

## Environment Variables

Copy the example env file and edit as needed:

```sh
cp apps/api/.env.example apps/api/.env
```

| Variable                      | Default                      | Description                                                                             |
| ----------------------------- | ---------------------------- | --------------------------------------------------------------------------------------- |
| `API_PORT`                    | `4000`                       | Port for the API server                                                                 |
| `NEXT_PUBLIC_API_BASE_URL`    | `http://localhost:4000`      | API base URL used by the web app                                                        |
| `GEN_STORY_SQLITE_PATH`       | `data/gen-story.sqlite`      | Path to the SQLite database file                                                        |
| `GEN_STORY_DEPLOY_TARGET`     | `local`                      | CLI runtimes selected in Settings require local deployment                              |
| `GEN_STORY_AGENT_CHAT_MODEL`  | _(provider default)_         | Optional model for the in-app agent chat (e.g. `gpt-5-codex`, `sonnet`)                 |
| `GEN_STORY_API_BASE_URL`      | `http://127.0.0.1:$API_PORT` | URL the chat's CLI session uses to reach this API's MCP endpoint                        |
| `OPENAI_API_KEY`              | _(none)_                     | Optional. Real image generation with GPT Image instead of mock                          |
| `GEMINI_API_KEY`              | _(none)_                     | Optional. Photo analysis, explicit Nano Banana generation, and Automatic image fallback |
| `GEMINI_PHOTO_ANALYSIS_MODEL` | `gemini-2.5-flash`           | Gemini model used for project photo analysis                                            |
| `GEMINI_STORY_SETUP_MODEL`    | `gemini-2.5-flash`           | Gemini model used for storyboard story setup (step 4)                                   |

Image generation defaults to **Automatic (Codex → Gemini API)** for new model selections.
Install Codex CLI 0.164.0 or later and run `codex login` with your ChatGPT subscription
on the machine running the local API. Codex's built-in image generation uses included
Codex limits; it does not use `OPENAI_API_KEY`. Scene images, test samples, and character
sheets try Codex once, with a 180-second deadline. Gen Story accepts the image
as soon as the Codex image tool completes. On an error, that image uses
`gemini-3.1-flash-image` through the configured Gemini API or Vertex AI, with normal
API billing. Each new image tries Codex again. Cancellation skips fallback.

Configure `GEMINI_API_KEY` (paid image-generation access) or Vertex AI for fallback.
If Codex fails and Gemini is unavailable, the job fails with an error rather than
returning a placeholder. Outside local deployment, Automatic uses Gemini directly.
Explicit Gemini and GPT Image selections retain the existing API/mock behavior;
previous saved selections are preserved. The image selection is independent of
the text/vision runtime in Settings. Character sheets always use Automatic.

For **Ukiyo-e Woodblock** and **Goshuincho Vermilion**, Automatic uses Codex for
scene images and test samples, including retries and regeneration. If Codex is
unavailable or times out, the image fails and can be retried. Use the model
selector to explicitly choose an API model. Run the seed command below to add
Goshuincho Vermilion or refresh these system presets in place.

Every Goshuincho image, from any model, is color-graded after generation.
The grade prioritizes visible crimson or vermilion and otherwise preserves one
prominent hue from the rendered scene, such as sky blue, forest green, or
golden light. A scene prompt can request a small red detail where it fits.
In the Storyboard's style settings, choose how much color remains outside
the accent (20% by default, with 40% and 60% available). The setting applies
to future renders. Refresh the built-in prompt on an existing install with
`pnpm --filter @gen-story/api db:seed` after running pending migrations.

The app works without a Gemini key for photo analysis and story setup using
deterministic local fallbacks. Explicit API image choices without their provider's
credentials generate placeholder images. Style-preview scripts retain their API path.

In **Generate**, use **Regenerate edited scenes** to queue scenes whose current
prompt differs from the prompt saved with their last successful image. Changes
to shared instructions count too. The action uses the selected model and skips
active jobs and scenes without a comparable prompt in their generation history.

## Google Cloud project

All Google Cloud usage for this repository targets
`gen-story-496911`. Run GCP commands through the repository wrapper so the
project is specified for that command only and your global `gcloud` default
for other repositories is not changed:

```sh
pnpm gcloud services list --enabled
pnpm gcloud projects describe gen-story-496911
```

The wrapper rejects a different `--project` value. Authenticate normally with
`gcloud auth login` (or your organization-approved service-account flow); it
does not call `gcloud config set project`.

## Apply Database Migrations

Run this once before starting the app for the first time, and again after pulling changes
(the agent chat needs migration `0019`; without it the chat screen cannot store anything):

```sh
pnpm --filter @gen-story/api db:migrate
```

## Start the Application

```sh
pnpm dev
```

- Web: http://localhost:3000
- API: http://localhost:4000

## Load Seed Data (Optional)

Populate the database with a demo project and three scenes to explore the UI without uploading photos:

```sh
pnpm --filter @gen-story/api db:seed
```

The script prints the project URL when complete. It also seeds the twelve
built-in image style presets (idempotent — safe to re-run).

## Generate Style Preview Images (Optional)

The storyboard style gallery shows a preview image per style preset. The heart
in a preset's top-right corner marks it as a favorite; favorites are listed first
and are remembered in that browser (localStorage). The script
generates one base image, then restyles that same image into every other style
(OpenAI's "character anchor" pattern), so all twelve previews show the same
subject and differ only by visual style.

```sh
# Render all twelve previews
OPENAI_API_KEY=... pnpm tsx scripts/generate-style-previews.ts

# Regenerate only specific styles using the cached base
pnpm tsx scripts/generate-style-previews.ts "Anime Movie" "Film Photo"

# Regenerate the Codex-rendered previews with a local Codex subscription
pnpm tsx scripts/generate-style-previews.ts ukiyo-e-woodblock radiant-cel-cgi goshuincho-vermilion

# Force the base image to be regenerated
pnpm tsx scripts/generate-style-previews.ts --fresh-base
```

This writes JPEG files to `apps/web/public/style-previews/`. The base image is
cached at `data/style-preview-base.png` so re-runs do not regenerate it.
Creating the base and rendering the other presets requires `OPENAI_API_KEY`
(read from `apps/api/.env`). The Ukiyo-e restyle uses Codex and can run without
an API key when the base is already cached.

## Running Tests

Unit and integration tests (Vitest):

```sh
pnpm test
```

End-to-end tests (Playwright, requires both servers running):

```sh
pnpm --filter @gen-story/web test:e2e
```

Full verification suite:

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## Exporting Images and Prompts for Coding Agents

On the review screen, **Export images and prompts locally** creates a
timestamped bundle in `data/exports/` at the repository root. This directory is
excluded from Git. Each bundle contains
`storyboard.json` (scene prompts and metadata) and an `assets/` directory with
the source photos and adopted generated images. The JSON includes each asset's
relative local path, so Codex or Claude Code can read the bundle directly.

The existing JSON export remains a browser download; its destination is set by
your browser.

## Refining a Project in the App Chat

Open **Settings** and choose Claude Code (default), Codex, or API. The chat runs on the same runtime
as the rest of the app's text/vision AI. On `api` there is no CLI session to
open, so the panel says so and the composer stays disabled instead of failing
when you press Send. The CLI choices talk to your already-authenticated Codex or Claude Code
subscription CLI — no new API key — and is scoped to that project's AI photo
analysis, emotion/tone, and style preset.

Use the **Reference a field** button to point the agent at `@photo-analysis`,
`@tone`, or `@style-preset`; the message carries the canonical field, not just
the label. When the agent recommends a change it records a proposal, which
appears in the transcript as a card with a before/after diff per field. Approve
the items you want, then **Apply** — approving is not applying, and nothing in
the project changes until you apply. If someone edited the same field in the
meantime, the apply fails with a visible conflict instead of overwriting it.

Gen Story keeps the full transcript, but does not resend it: after the first
turn the CLI continues its own session, so later turns send only your new
message and the current values of the fields you referenced. The header shows
the provider, model, session, and how many times the context has been
compacted. **Compact context** compacts on demand (long sessions also compact
themselves between turns), and **New session** starts a fresh provider session
while keeping the transcript — that is also how you recover a session the
provider has lost.

## Refining a Project with AI (MCP, internal)

The **AI refine** chat panel (see above) is how you refine a project's
creative direction — AI photo analysis, tone, style preset, common prompt,
story/worldview, negative prompt, character policy, and individual scenes —
with Codex or Claude Code. Internally the API hosts a project-scoped MCP
server (`http://localhost:4000/api/mcp/projects/<projectId>`) that the chat's
CLI session attaches to; you do not need to run or configure this yourself.
The agent reads current values, records a **change proposal**, and can apply
only the items you approved in the app. Nothing is written by the act of
proposing, and a pending proposal is stored in SQLite, so it survives closing
the browser and restarting the API. Editing an approved target can block the
batch with a visible conflict. For storyboard fields, the app checks the
reviewed value, so editing a different field still allows the batch to apply.

There is no way to drive this from a separate, standalone Codex/Claude Code
terminal session today: a proposal only reaches this app's approval UI when
it is attached to an active chat conversation, so an externally created
proposal would never appear anywhere for you to review. Use the in-app chat
panel. The MCP contract is documented for reference (not as a supported
external attach point) in `.claude/skills/gen-story-creative-refinement/` and
`.codex/skills/gen-story-creative-refinement/`.

## Memories, illustrations, and finished stories

In **Photos → Manage**, open **Memory** on a photo and save a line of up to 120 characters. Memories default to private. Enable **Use as a caption** to include the line in playback, photo analysis and story exports. Saving a first cut copies caption choices into editable Film subtitles. Edit the saved Film to change a copied line. An explicitly blank subtitle stays blank through AI direction revisions. Existing photo notes default to private after migration.

In the Film scene editor, **Image in this Film** lets you keep the original, use an existing illustration, or dissolve to it. Use the player or scrub the scene to preview it, then save and export. The selection belongs to this Film. Removing the chosen dissolve image leaves the original visible.

Projects offers **Continue editing**, a link to an active or interrupted export, or playback and download for a completed Film. In Review, choose three panels and download a portrait PNG with optional captions. The still story uses the adopted illustration or the original for each panel. Caption-enabled memories take precedence over scene titles.

The Photos client updates memories with `PATCH /api/photo-assets/:photoAssetId` and fields `notes` and `noteUse` (`private` or `caption`). Film saves scene image choices in `sceneReveals`. Projects reads `GET /api/film-resume`. Review downloads `POST /api/storyboards/:storyboardId/story-panel` with three distinct ordered `sceneIds` and a `captions` boolean.

## Motion

Open **Motion** in a project. It needs the Codex or Claude runtime in Settings, a signed-in Codex CLI for new drawings, plus Chrome and FFmpeg.

Choose what to make: **Places only**, or [**With a person**](#films-with-a-person).

A film of places has one motion: one drawing style, one timing, one palette and one set of sounds, repeated for every photo. Each photo grows out of the one before it. The AI looks at each photo and decides only where the motion works from and what moves there.

You choose whether the real photos appear: **Never** (the default, the film stays drawn and each drawing grows out of the one before), **Only the last one**, or **After every drawing**. A finished film can be switched without the AI; only the turns that change are exported again. The three motions with a fixed number of photos were written around the photo they end on, so they show it unless you choose otherwise when you start the film.

If you will post a film of places with a song, type the title under **Song**. The AI looks the song up on the web and lets its tempo, its build-up and what its words are about shape the motion; each photo then lasts whole bars of the song (the three motions with a fixed number of photos keep their own timing). The plan names the song that was found and what the AI took from it. The film does not contain the song: add it when you post, so that its chorus begins with the film. Gen Story stores neither its sound nor its lyrics.

1. Start from **A new motion**, or choose a saved motion and either **Use this motion** (same movement and sound, new photos) or **Develop it** (a different motion that grows out of it).
2. Choose up to 12 photos and, if you like, write a line and name a song. **See a plan** shows the feeling, style, movement and sound of the whole film, and what the AI wants to do on each photo. No image is generated yet. A new motion needs one drawing per photo.
3. The button that starts the work names the number of new images. Pictures already made from the same photo, in the same shape, can be used instead.
4. Adjust what the AI decided: strength, length and the real photos for the whole film, and for each photo the point the motion works from, what moves, strength and length. **Apply changes** exports only the photos that changed and uses no AI.
5. Watch the film, ask for a larger change in one line, download it, or choose **Save this motion**. A stopped film continues from the step where it stopped and keeps its drawings.

New drawings come from Codex, also when Claude writes the motion. Photos are only scaled as a whole; one with another shape than the film lies on plain paper.

A saved motion is a folder in `data/motions/<name>/`:

| File                                      | Content                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `SKILL.md`                                | When it fits and how to place it on other photos. The AI reads this file on every reuse, so your edits count. |
| `motion.json`                             | Drawings, times, measured positions, arrival maps and sound design                                            |
| `shaders/*.glsl`                          | The movement itself                                                                                           |
| `preview.mp4`, `preview.jpg`, `style.jpg` | The film it came from and one of its drawings                                                                 |

Four motions ship in `packages/infrastructure/assets/motions/`. `watercolor-relay` takes any number of photos; the other three were made for one, two and three photos and have no per-photo adjustment. Reuse changes only measured values and what the drawings show; shaders, times, colours, maps and sounds stay identical. The AI writes shaders and data, never programs. They run in a sandboxed Chrome that can reach only the renderer.

The client reads `GET /api/projects/:projectId/motion` and starts a film with `POST` to the same path; `song` (optional, up to 120 characters) is the title. `POST /api/projects/:projectId/motion/:pieceId/{approve,retry,revise,adjust,cancel,save}` controls it, `DELETE` removes it, and `GET .../film` returns the MP4. Library previews are under `GET /api/motions/:slug/{preview.mp4,preview.jpg}`.

### Films with a person

A film with a person is a moving comic of 3 to 5 pages, about 15 to 25 seconds. An invented person stands in the places of your photos, and few words tell a small story. Seen whole they are almost still; walking feet and a speaking mouth are seen near. No AI video model is used: every picture is drawn once and moved by the app.

1. Choose **With a person**, one to five photos, a new or a saved person, and whether the expression is shown. **Hide the expression** draws the person so that the eyes are never seen, and shows the mouth alone while they speak; the AI chooses a way that suits the drawing, such as a frame that ends below the eyes or light from behind. If you like, write what the film should tell.
2. The AI writes the story in words: what it tells, each page, and what someone who was not told it takes from it. Answer in your own words until it is right. No image is generated yet.
3. **Draw the person for this story** draws a sheet with four sides and five poses (2 new images, at most 3). Look at how they stand, how their feet walk and how they look up. Accept them, or ask for something to be drawn differently.
4. **Make the film with this person** draws one empty place per photo and, when the story has one, a near picture of the face. Pictures already made from a photo can be used for its place. The AI measures where the person stands and how large, looks at real frames, and corrects them.
5. Watch the film. Beside it you read what someone who saw it for the first time took from it. Say what you noticed: changes to words, movement and order use no new images. A change that needs images waits, says how many, and the finished film stays until the new one is done.

Every button that makes images names how many are needed and how many at most, because a drawing that cannot be used is drawn again.

An accepted person is saved in `data/characters/<name>/` (`character.json`, `sheet.png`, and one folder of poses per drawing style) and can be chosen for another film. In a style they were drawn in before, they cost no new image. `packages/infrastructure/assets/motion-guide/` holds the rules the AI follows for the story (`STORY.md`), for a body that moves like a person's (`MOVEMENT.md`) and for the face (`FACE.md`).

`POST /api/projects/:projectId/motion` takes `mode: "person"` with `photoIds`, `line`, `expression` and `character`. `approve`, `retry`, `revise` and `cancel` work as above; `decline` drops a change that waits. `GET /api/characters/:slug/sheet.png` returns the sheet of a saved person.

## Maintenance Scripts

Stop the local API and its workers before running expiry maintenance. A deleted project can be restored with its photos, illustrations, and Film during the seven-day window. Final project cleanup removes its child records, uploads and derivatives, local Storyboard bundles, Film downloads, and render cache. Copies downloaded outside Studio remain with their recipient.

```sh
pnpm --filter @gen-story/api db:cleanup-expired

# Preview what would be deleted without making changes:
pnpm --filter @gen-story/api db:cleanup-expired -- --dry-run
```

Find upload files that have no matching database record:

```sh
pnpm --filter @gen-story/api db:detect-orphans
```

## Debug

Inspect recent generation job history:

```
http://localhost:4000/api/debug/generation-requests
```

API terminal logs each request in structured format:

```
[API] {"method":"POST","path":"/api/projects","status":201,"ms":12}
```

## Troubleshooting

**Port already in use** — Another process is using port 3000 or 4000. Stop it or change `API_PORT` / the Next.js port. `pnpm dev` keeps the web server running even when the API fails to bind, so the only browser symptom is "Cannot reach the API server" — check the `apps/api dev:` lines for the startup error.

**`apps/api/.env` not found** — Copy `apps/api/.env.example` as described above. The app will start but generation will use the mock adapter.

**SQLite locked** — Only one process should write to the database at a time. Stop any other running API instances.

**HEIC conversion fails** — `sharp` requires `libvips`. On macOS: `brew install vips`. On Linux: `apt install libvips-dev`.

**Automatic image generation failed** — Check `codex login status` reports ChatGPT
and Codex CLI is at least 0.164.0. If Codex is unavailable or its limits are reached,
Automatic displays a retryable Codex error for Ukiyo-e Woodblock and Goshuincho
Vermilion. For other styles, Automatic needs a paid `GEMINI_API_KEY` or
configured Vertex AI for fallback. Each local retry attempts Codex again.

**Placeholder images instead of real ones** — An explicit API model is selected
without its credentials. Nano Banana needs a paid `GEMINI_API_KEY` or Vertex AI
via `GEMINI_USE_VERTEXAI=true`; GPT Image needs `OPENAI_API_KEY`. Configure these
in `apps/api/.env` using `apps/api/.env.example`. Automatic never returns a mock.

## Workspace Layout

```
apps/
  api/     Raw Node.js HTTP server — routing, Drizzle/SQLite, local auth, image gen
  web/     Next.js 16 / React 19 frontend
packages/
  domain/        Pure domain models and rules (no framework dependencies)
  application/   Use cases and port interfaces
  shared/        DTO types shared across the API boundary
drizzle/         SQLite migration files
scripts/         Maintenance and seed scripts
data/            Local SQLite DB and uploaded files (gitignored)
```

See [docs/known-limitations.md](docs/known-limitations.md) for features intentionally excluded from this local version.

See [docs/ui-design.md](docs/ui-design.md) for web UI conventions and design tooling.

## License

Released under the [MIT License](LICENSE).

## Preview your photos

On the Photos page, choose **Play these photos** to preview candidate photos in their current order. Each photo stays on screen for three seconds. Pause, resume, replay, or press Escape to return. Playback uses local project images. Choose **Save as Film** in the preview to create one editable Chapter in the preview order. This reuses matching Storyboard scenes, adds missing ones and keeps any existing Film intact. A saved first cut uses original photos and template direction, with three seconds per photo, blank subtitles and background music off. From Film, choose **Export…** to play or download the complete MP4 without AI credentials. Chrome and FFmpeg are required for export. In Video settings you can turn off **Original photos with template direction** to use the Studio AI workflow.

## Make a film

After Review, open **Film**. The Film page is one editing workspace: the overall title, save status, **Save and check timing**, **Organize photos**, **Create AI direction** and **Export…** stay in the top bar, so a title edit never sends you looking for Save. New films start with all photos unassigned and the photo organizer open. Select several photo thumbnails and choose **New Chapter from selection** to name and create a Chapter in one action. Use **Move to Chapter** to choose a destination by its title and photo previews, or **Return to unassigned** to remove selected photos from the structure. The Unassigned and All photos filters let you organize photos in batches, including photos in previously saved Chapters; choose **Show photos** on a Chapter to reorder its photos with the arrow buttons. Opening and closing the organizer keeps the selected Chapter, scene and preview position. Existing saved structures are retained; no automatic reset is performed. Empty structures and Chapters can be saved while organizing, but must contain photos before rendering. Reduced motion, video size and the template are under **Video settings** in the top bar. **Watch samples / change** opens a template picker: each offered template (Quiet Cinema, Memory Board) plays a sample export of the same three photos, with sound, at your video size; a preview-only size switch shows the other sizes without changing the project. Choose **Use this template**, then save. The workspace preview draws exactly what the export draws. Each template sets a default layout for every video size: by default the photo box has the video's shape and the photo fills it (Memory Board shows it as a paper card, with the caption note overlapping the card's lower edge at 16:9 and below it at 9:16 and 1:1). Choose **Adjust layout** under the preview to change it: drag the photo or the caption to move it, drag the corner dot to resize it, or select one and use the arrow keys and +/−. **Photo shape** crops the photo landscape (16:9), portrait (9:16) or square (1:1) whatever the video size, and the caption moves with the photo's lower edge; without a choice the photo takes the video's shape. **Apply to** chooses **All photos** (the Film's layout) or **This photo only** (an override for the selected photo); **Reset to template default** and **Remove this photo's adjustment** undo them. The layout is saved with the Film, works for every video size and template, and never requires a new AI direction. Existing projects saved with Pulse Cut can keep using it, but it is not offered for new choices. Templates set the exported layout, transitions, caption style, color, and musical instrumentation. Scene direction controls use the active template’s choices. Changing the template keeps applied AI direction and uses the new template’s settings at export. Set **Chapter duration (seconds)** on a Chapter card while organizing photos to divide that time evenly across its photos. For example, 20 seconds across 10 photos gives each photo two seconds. The title fades in over the first photo with a dark backing for contrast, and photo windows play one after another with no overlap. The time per photo updates when photos move between Chapters. Enter up to 600 seconds and allow at least one second per photo. Clear the field to restore automatic timing, including the Chapter's time limit and any saved per-photo display times.

Below the organizer, a player shows the selected photo with its camera move and the subtitles for the current export language, and an ordered strip lists each Chapter and its scenes. Select a scene to open its only editor: Japanese and English subtitles (120 and 200 characters), display time in seconds (empty = automatic), image source (original or a generated image), and camera move, strength and focus point. Light, sound and ambience open on demand under **Light and sound**. Select a Chapter heading to edit its name, automatic timing limit, music and sound-effect level. An empty subtitle shows no text for that photo; **Use scene title** removes the override so the Storyboard scene title is used. Saved words stay with the photo when it moves between Chapters. On screens narrower than 760 px, **Edit this scene** opens the editor as a sheet over the preview. Edits are saved with **Save and check timing**, and pending edits are saved automatically before an AI request or an export. A failed save keeps every edit and offers **Retry save**.

### AI direction

In **Video settings**, use **Background music** to include or omit the score in new Chapter and full-film exports. It defaults to on. Save the Film to apply the choice. Sound effects and ambience keep their existing levels in either mode.

In AI-directed mode, every Chapter needs an applied AI direction before it can be rendered. **Create AI direction** (in the top bar and next to the photos) directs the whole film; Chapter and single-photo requests sit in the Chapter and scene editors. The button explains what the AI reads (your photos, their order and the Storyboard story), what it proposes (Chapter titles, camera moves, music, sound effects and Japanese/English subtitles) and that subtitles you entered are kept. A confirmation shows the scope, AI runtime (Claude or Codex, from Settings), the number of photos and an estimated time before any AI call; the same photos reuse the saved direction without another call. A ready draft opens in the same player and editors, marked **Previewing AI draft**. The organizer and Chapter strip show suggested titles. Select a Chapter heading to edit the proposed title before applying the draft. **Use this draft** (or the whole-film **Approve all N Chapters**) makes it the current version and leaves a compact **Applied** status. You can keep revising an applied camera, light, sound or music, and the saved subtitles, without another AI request. Applying an older draft never overwrites a Chapter name or subtitle you changed after the request (including a deliberately empty subtitle); when both you and the draft changed the same value, the editor lists each conflict and you choose which to keep. If a Chapter's photos, their order, or the video size change afterwards, the direction is marked as changed and must be made again. Failures are shown in the workspace with a retry. Rendering and downloading never call the AI. AI direction is not available with the API runtime.

Film direction can match travel photos with ocean surf, light rain, cicadas, rustling leaves, a passing train, a café cup clink, a camera shutter, or a wind chime. The AI chooses from the photo and story, and can leave a scene quiet. To add or remove a cue yourself, select the photo and open **Light and sound**. The cues are synthesized locally and play in the exported video.

**Try moves** in a scene's camera control opens a camera sample: every move plays on one bundled example photo with the same length, video size and focus, in gentle and strong versions, with play/pause and a start/middle/end frame comparison (the default when the system prefers reduced motion). The main preview then shows the chosen move on your own photo with its current size and focus, using the same camera path and framing code as the renderer. The preview omits atmosphere effects, walking sway, music and the renderer's subtitle typography.

**Export…** opens a compact dialog: export the whole film or one Chapter, in the current video size, with Both, Japanese only, English only, or None subtitles. It shows the version (revision) being exported, whether any Chapter still has an unapplied draft (only applied direction is exported), and a **Check subtitles** list whose **Edit** buttons close the dialog and open that scene's editor. The video size is changed under **Video settings**: 16:9 (1920×1080), 9:16 (1080×1920), or 1:1 (1080×1080).

Export saves pending edits, then renders. A complete-film job generates missing or changed Chapters automatically, reuses matching verified Chapter outputs, and joins them under the overall title. When the job finishes the dialog plays and downloads exactly that output; outputs of the current version for the chosen subtitle mode are shown as current, and earlier exports stay listed with their version as **earlier version**. Editing one Chapter invalidates that output and the complete film while other Chapters remain reusable.

Film rendering runs locally at 30 fps in the selected size. Install FFmpeg (`ffmpeg` and `ffprobe` on PATH) and Google Chrome. Chrome is detected in standard local install locations or PATH. For a custom installation, set `CHROME_PATH` in `apps/api/.env` to its executable and restart the API. An explicit invalid override reports an error; it never silently switches browsers. The detected Chrome path and version are included in the render fingerprint. Rendering itself does not call an AI provider; it materializes the approved direction into exact camera paths, footsteps with walking sway, per-photo light and ambience, sound events, and a locally synthesized score built from the approved key, tempo and instruments. Each photo fills its layout's photo box, so a square photo is cropped to a landscape box in 16:9; camera moves travel toward the chosen focus point inside the box, and a subdued blurred copy fills any part of the frame outside a full-frame box. Directions rendered before 2026-11-28 keep their original whole-photo framing. Subtitles wrap within the frame and are sized for phone viewing in 9:16 and 1:1. Bundled system fonts and procedural sound instruments run offline. New Recipes and user Capability code are not exposed.

The template picker plays the production sample exports listed in `/film-previews/templates/manifest.json` (Quiet Cinema and Memory Board at 16:9, 9:16 and 1:1). They play without the API or local render setup. The older top-level `/film-previews/*.mp4` files are archived examples of the earlier sparse renderer. Source photos, prompts, and the regeneration command are documented in [the preview asset notes](apps/web/public/film-previews/README.md).

Film settings and render jobs persist in SQLite. Render snapshots/cache files live under `data/film/`; downloadable MP4s live in local object storage. Interrupted queued/running jobs fail explicitly on API restart and can be rendered again. Rendering captures immutable image bytes, so an edit cannot change an already running job.

The project-scoped API provides GET/PUT `/api/projects/:projectId/film`, GET `.../film/recipes`, POST `.../film/chapters/:chapterId/renders`, POST `.../film/assembly-renders`, GET `.../film/jobs/:jobId`, and GET `.../film/artifacts/:jobId`. Complete-film rendering does not require individual Chapter jobs first; it schedules missing Chapters and reports failures on the parent job. Save requests include `expectedRevision`, optionally `chapters[].durationMs` in milliseconds for equal photo timing, optionally `outputAspect` (`"16:9"`, `"9:16"`, or `"1:1"`), optionally `sceneCaptions: { [sceneId]: { ja, en } }`, and optionally `layout` and `sceneLayouts: { [sceneId]: layout }`, where a layout is `{ photo?: { x, y, width, height, crop? }, caption?: { x, y, size } }` in fractions of the frame (photo center and size, with an optional `crop` of `"16:9"`, `"9:16"` or `"1:1"` that keeps the photo's shape at every video size, its height then following its width; caption center x, top y, and font size as a fraction of the shorter side). Each part falls back to the Film layout, then to the template's `frame` default for the video size (listed in GET `.../film/recipes`). Missing overrides use scene titles; explicit empty strings hide both lines. Caption and layout overrides must reference current project scenes; deleted-scene overrides are omitted when loading the treatment. Render requests include `revision` and optionally `subtitles` (`"both"` default, `"ja"`, `"en"`, or `"none"`); GET `.../film?subtitles=` returns preflight fingerprints for that mode. Rendering an AI-directed Chapter without a current approved direction returns 409. POST `.../film/first-cut` with ordered candidate `photoIds` creates the first Film atomically (201) or reports an existing Film (200). The persisted treatment flag `originalPhotoCut` selects original imagery and local template direction. POST `.../film/directions` with `{ scope: "film" | "chapter", chapterId?, regenerate?, sceneId? }` starts AI direction (202) and returns the proposals; planning runs in the background and the Film detail lists `directions` with `generating`, `proposed`, `approved` or `failed` status plus `directionInputDigests` for staleness. PATCH `.../film/directions/:id` with `{ content }` edits a proposed direction, or revises an applied one (camera, light, sound and music only; the saved treatment owns its name and subtitles). POST `.../film/directions/:id/approve` with `{ expectedRevision, resolutions? }` applies it and returns the updated Film detail. Each proposal records the Chapter name and subtitles it started from (`base`); a value changed both manually and by the draft returns 409 `direction_conflict` with `conflicts: [{ field, mine, draft }]` (`field` is `chapterName` or `caption:<sceneId>`), and `resolutions: { [field]: "mine" | "draft" }` resolves them. Artifact responses support byte ranges for seeking and `?download=1` for an attachment. POST `.../film/scenes/:sceneId/original` selects the original photo and clears generated-image adoption. Film routes apply the same organization authorization as other project routes.

Storyboard Motion fields have been removed: still-image generation no longer accepts or emits `motionDirection`. Legacy database values are retained for recovery but are not loaded into current contracts. Film motion comes from the selected template and the reduced-motion setting.
