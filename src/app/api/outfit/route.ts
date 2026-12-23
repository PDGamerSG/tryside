import { z } from "zod";
import { clientIp, json, readJson, route } from "@/server/http";
import { Consent, Id, RequestId } from "@/server/schemas";
import { addToOutfit } from "@/server/tryon";

export const maxDuration = 60;

const Add = z.object({
  ...Consent,
  tryonId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, "Not a try-on id."),
  garmentId: Id,
  requestId: RequestId,
});

export const POST = route(async (request: Request) => json(await addToOutfit(await readJson(request, Add), clientIp(request)), 202));
