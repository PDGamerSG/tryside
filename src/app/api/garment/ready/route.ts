import { z } from "zod";
import { clothsy } from "@/server/clothsy";
import { clientIp, json, limitCaller, readJson, route } from "@/server/http";
import { garmentPhoto, inCatalogue, findGarment } from "@/server/products";
import { Id } from "@/server/schemas";

const Ready = z.object({ garmentId: Id.refine(inCatalogue, "Only garments from our own list.") });

/** Sends one of our own product photos to Clothsy before anyone asks for a try-on. It holds nothing about the shopper. */
export const POST = route(async (request: Request) => {
  limitCaller("ready", clientIp(request), 60);
  const service = clothsy();
  const { garmentId } = await readJson(request, Ready);
  // The answer does not wait: the page has nothing to show for it.
  garmentPhoto(findGarment(garmentId)).then((jpeg) => service.uploadOnce(jpeg)).catch(() => {});
  return json({ ok: true }, 202);
});
