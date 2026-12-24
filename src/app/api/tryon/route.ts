import { z } from "zod";
import { clientIp, json, readJson, route } from "@/server/http";
import { Consent, Id, PhotoId, RequestId } from "@/server/schemas";
import { startTryOn } from "@/server/tryon";

export const maxDuration = 60;

const Start = z.object({ ...Consent, photoId: PhotoId, garmentId: Id, requestId: RequestId });

export const POST = route(async (request: Request) => json(await startTryOn(await readJson(request, Start), clientIp(request)), 202));
