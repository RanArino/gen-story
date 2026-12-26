import { readFile } from "node:fs/promises";
import {
  FACE_CHOICES,
  MOTION_LIMITS,
  MOTION_REAL_PHOTOS,
  PERSON_FILM_LIMITS,
} from "@gen-story/domain";
import { z } from "zod";
import type { ApiDependencies } from "../app/create-api-context";
import { readJsonBody, sendJson } from "../http/json";
import { sendRanged } from "../http/ranged";
import { getParam, type RouteHandler, type Router } from "../http/router";
import { MotionRequestError } from "./service";

const line = z.string().trim().max(400).default("");
const createSchema = z
  .object({
    mode: z.literal("place").default("place"),
    start: z.enum(["new", "reuse", "develop"]),
    from: z.string().max(80).nullable().default(null),
    photoIds: z.array(z.string().min(1)).min(1).max(MOTION_LIMITS.filmPhotos),
    line,
    song: z.string().trim().max(120).default(""),
    realPhotos: z.enum(MOTION_REAL_PHOTOS).default("none"),
  })
  .strict();
const createWithPersonSchema = z
  .object({
    mode: z.literal("person"),
    photoIds: z.array(z.string().min(1)).min(1).max(PERSON_FILM_LIMITS.photos),
    line,
    expression: z.enum(FACE_CHOICES),
    character: z.string().max(80).nullable().default(null),
  })
  .strict();
const approveSchema = z
  .object({ existing: z.record(z.string(), z.string()).default({}) })
  .strict();
const reviseSchema = z
  .object({ request: z.string().trim().min(1).max(400) })
  .strict();
const settings = { strength: z.number(), length: z.number() };
const adjustSchema = z
  .object({
    settings: z
      .object({ ...settings, realPhotos: z.enum(MOTION_REAL_PHOTOS) })
      .strict(),
    scenes: z
      .array(
        z
          .object({
            ...settings,
            focus: z.tuple([z.number(), z.number()]).nullable(),
            off: z.array(z.string()).max(MOTION_LIMITS.params),
          })
          .strict(),
      )
      .max(MOTION_LIMITS.filmPhotos),
  })
  .strict();
const previewSchema = z.enum(["preview.mp4", "preview.jpg"]);

export function registerMotionRoutes(router: Router, deps: ApiDependencies) {
  const service = deps.motion;
  if (!service) return;
  const fail = (
    res: Parameters<RouteHandler>[1],
    status: number,
    code: string,
    message: string,
  ) => sendJson(res, status, { error: { code, message } });

  const guarded =
    (
      handler: (
        req: Parameters<RouteHandler>[0],
        res: Parameters<RouteHandler>[1],
        params: Parameters<RouteHandler>[2],
        projectId: string,
      ) => Promise<void>,
    ): RouteHandler =>
    async (req, res, params) => {
      const principal = await deps.authContext.getCurrentPrincipal();
      if (!principal) return fail(res, 401, "unauthorized", "Sign in first.");
      const projectId = params._params.get("projectId") ?? "";
      if (projectId) {
        const project = await deps.projects.findById(projectId);
        if (!project || project.deletedAt !== null)
          return fail(res, 404, "not_found", "Project not found.");
        if (project.organizationId !== principal.organization.id)
          return fail(res, 403, "forbidden", "Access denied.");
      }
      try {
        await handler(req, res, params, projectId);
      } catch (error) {
        if (!(error instanceof MotionRequestError)) throw error;
        fail(res, 422, "invalid_state", error.message);
      }
    };

  router.add(
    "GET",
    "/api/motions/:slug/:file",
    guarded(async (req, res, params) => {
      const name = previewSchema.safeParse(getParam(params, "file"));
      const path = name.success
        ? await service.library
            .file(getParam(params, "slug"), name.data)
            .catch(() => null)
        : null;
      if (!path) return fail(res, 404, "not_found", "Preview not found.");
      sendRanged(req, res, await readFile(path), {
        "content-type": path.endsWith(".mp4") ? "video/mp4" : "image/jpeg",
        "cache-control": "private, no-cache",
      });
    }),
  );

  router.add(
    "GET",
    "/api/characters/:slug/sheet.png",
    guarded(async (_req, res, params) => {
      const sheet = await (async () =>
        service.characters.sheet(getParam(params, "slug")))().catch(() => null);
      if (!sheet) return fail(res, 404, "not_found", "Person not found.");
      res.writeHead(200, {
        "content-type": "image/png",
        "cache-control": "private, no-cache",
      });
      res.end(sheet);
    }),
  );

  const base = "/api/projects/:projectId/motion";
  router.add(
    "GET",
    base,
    guarded(async (_req, res, _params, id) =>
      sendJson(res, 200, await service.studio(id)),
    ),
  );
  router.add(
    "POST",
    base,
    guarded(async (req, res, _params, id) => {
      const input = z
        .union([createWithPersonSchema, createSchema])
        .parse(await readJsonBody(req));
      sendJson(
        res,
        202,
        await (input.mode === "person"
          ? service.createWithPerson(id, input)
          : service.create(id, input)),
      );
    }),
  );
  router.add(
    "DELETE",
    `${base}/:pieceId`,
    guarded(async (_req, res, params, id) => {
      await service.remove(id, getParam(params, "pieceId"));
      sendJson(res, 200, {});
    }),
  );
  router.add(
    "POST",
    `${base}/:pieceId/approve`,
    guarded(async (req, res, params, id) => {
      const { existing } = approveSchema.parse(await readJsonBody(req));
      sendJson(
        res,
        202,
        await service.approve(id, getParam(params, "pieceId"), existing),
      );
    }),
  );
  router.add(
    "POST",
    `${base}/:pieceId/retry`,
    guarded(async (_req, res, params, id) =>
      sendJson(res, 202, await service.retry(id, getParam(params, "pieceId"))),
    ),
  );
  router.add(
    "POST",
    `${base}/:pieceId/revise`,
    guarded(async (req, res, params, id) => {
      const { request } = reviseSchema.parse(await readJsonBody(req));
      sendJson(
        res,
        202,
        await service.revise(id, getParam(params, "pieceId"), request),
      );
    }),
  );
  router.add(
    "POST",
    `${base}/:pieceId/decline`,
    guarded(async (_req, res, params, id) => {
      await service.decline(id, getParam(params, "pieceId"));
      sendJson(res, 200, {});
    }),
  );
  router.add(
    "POST",
    `${base}/:pieceId/adjust`,
    guarded(async (req, res, params, id) => {
      const input = adjustSchema.parse(await readJsonBody(req));
      sendJson(
        res,
        202,
        await service.adjust(id, getParam(params, "pieceId"), input),
      );
    }),
  );
  router.add(
    "POST",
    `${base}/:pieceId/cancel`,
    guarded(async (_req, res, params, id) => {
      service.cancel(id, getParam(params, "pieceId"));
      sendJson(res, 202, {});
    }),
  );
  router.add(
    "POST",
    `${base}/:pieceId/save`,
    guarded(async (_req, res, params, id) =>
      sendJson(
        res,
        201,
        await service.saveMotion(id, getParam(params, "pieceId")),
      ),
    ),
  );
  router.add(
    "GET",
    `${base}/:pieceId/film`,
    guarded(async (req, res, params, id) => {
      const piece = service.find(id, getParam(params, "pieceId"));
      const body =
        piece.videoKey && (await deps.objectStorage.getObject(piece.videoKey));
      if (!body) return fail(res, 404, "not_found", "Film not found.");
      const download = new URL(req.url!, "http://localhost").searchParams.has(
        "download",
      );
      sendRanged(req, res, Buffer.from(body), {
        "content-type": "video/mp4",
        "cache-control": "private, no-store",
        "content-disposition": `${download ? "attachment" : "inline"}; filename="${piece.plan?.slug.replace(/[^a-z0-9-]/g, "") || "motion"}.mp4"`,
      });
    }),
  );
}
