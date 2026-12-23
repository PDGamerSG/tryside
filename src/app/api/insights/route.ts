import { z } from "zod";
import { bodyBand, graph } from "@/server/graph";
import { ApiError, clientIp, json, limitCaller, readJson, route } from "@/server/http";
import { findGarment, inCatalogue } from "@/server/products";
import { Body, Id, Report, RequestId } from "@/server/schemas";

const Ask = z
  .object({
    garmentId: Id,
    body: Body,
    /** Both are sent to add this simulation to the shared statistics. */
    report: Report.optional(),
    reportId: RequestId.optional(),
  })
  .refine((v) => !v.report === !v.reportId, "Send report and reportId together.")
  .refine((v) => !v.report || v.report.garmentId === v.garmentId, "The report is for another garment.");

/** POST, so that body measurements never end up in a URL or an access log. */
export const POST = route(async (request: Request) => {
  limitCaller("insights", clientIp(request), 120);
  const { garmentId, body, report, reportId } = await readJson(request, Ask);
  const garment = findGarment(garmentId);
  const band = bodyBand(body, garment.kind);
  if (!band) {
    const zone = garment.kind === "tee" || garment.kind === "shirt" ? "chest" : "hip";
    throw new ApiError(400, "MEASUREMENT_MISSING", `Add a ${zone} measurement to compare with similar bodies.`);
  }
  const store = graph();
  if (report && reportId) {
    const known = new Set(garment.sizes.map((s) => s.label));
    if (!report.sizes.every((s) => known.has(s.size))) {
      throw new ApiError(400, "INVALID_REQUEST", "The report has a size this garment doesn't come in.");
    }
    await store.recordOutcome({ reportId, garment, band, report });
  }
  const insights = await store.insights({ bandKey: band.key, kind: garment.kind, fabricId: garment.fabricId });
  return json({
    band,
    kind: garment.kind,
    fabricId: garment.fabricId,
    recorded: Boolean(report),
    store: store.kind,
    ...insights,
    // Garments saved through the store API belong to those stores and are not named here.
    better: insights.better.filter((g) => inCatalogue(g.garmentId)).slice(0, 5),
  });
});
