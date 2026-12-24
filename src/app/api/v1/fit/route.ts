import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireStore } from "@/server/apikeys";
import { bodyBand, graph } from "@/server/graph";
import { ApiError, json, limitCaller, parseWith, readJson, route } from "@/server/http";
import { Body, FabricId, Id, Kind, Report, RequestId } from "@/server/schemas";

const Save = z
  .object({
    /** Send the same id again to repeat a call safely. */
    id: RequestId.optional(),
    garment: z.object({ id: Id, title: z.string().trim().min(1).max(120), kind: Kind, fabricId: FabricId }),
    report: Report,
    /** Used only to choose a body band, then dropped. */
    body: Body.optional(),
  })
  .refine((v) => v.report.garmentId === v.garment.id, "report.garmentId must equal garment.id.");

const Fetch = z.union([
  z.object({ id: RequestId }),
  z.object({ garmentId: Id, limit: z.coerce.number().int().min(1).max(100).default(20) }),
]);

function authorise(request: Request): string {
  const store = requireStore(request);
  limitCaller("v1", store, 120, 60_000);
  return store;
}

export const POST = route(async (request: Request) => {
  const store = authorise(request);
  const { id = randomUUID(), garment, report, body } = await readJson(request, Save);
  const db = graph();
  // Two stores may both have a garment "1", so the shared graph sees them apart.
  const scoped = { ...garment, id: `${store}:${garment.id}` };
  const savedAt = (await db.getRating(store, id))?.savedAt ?? new Date().toISOString();
  await db.saveRating(store, { id, garment: scoped, report, savedAt });
  const band = body ? bodyBand(body, garment.kind) : null;
  if (band) await db.recordOutcome({ reportId: `${store}-${id}`, garment: scoped, band, report });
  return json({ id, savedAt, countedInInsights: Boolean(band), store: db.kind }, 201);
});

export const GET = route(async (request: Request) => {
  const store = authorise(request);
  const query = parseWith(Fetch, Object.fromEntries(new URL(request.url).searchParams));
  const db = graph();
  const unscope = <T extends { garment: { id: string } }>(r: T): T => ({
    ...r,
    garment: { ...r.garment, id: r.garment.id.slice(store.length + 1) },
  });
  if ("id" in query) {
    const rating = await db.getRating(store, query.id);
    if (!rating) throw new ApiError(404, "NOT_FOUND", "There is no rating with that id.");
    return json(unscope(rating));
  }
  const ratings = await db.listRatings(store, `${store}:${query.garmentId}`, query.limit);
  return json({ ratings: ratings.map(unscope) });
});
