import { z } from "zod";
import { clothsy } from "@/server/clothsy";
import { ApiError, clientIp, formFile, formText, json, parseWith, readForm, route } from "@/server/http";
import { MAX_INPUT_BYTES } from "@/server/photo";
import { Consent, Id } from "@/server/schemas";
import { addPhoto } from "@/server/tryon";

export const maxDuration = 60;

const Fields = z.object({ ...Consent, garmentId: Id.optional() });

export const POST = route(async (request: Request) => {
  clothsy(); // Fails here when try-on is off, before a photo is read.
  const form = await readForm(request, MAX_INPUT_BYTES + 65_536);
  const fields = parseWith(Fields, {
    consent: formText(form, "consent") === "true",
    adult: formText(form, "adult") === "true",
    garmentId: formText(form, "garmentId"),
  });
  const photo = await formFile(form, "photo");
  if (!photo) throw new ApiError(400, "PHOTO_MISSING", "Please choose a photo.");
  return json(await addPhoto(photo, clientIp(request), fields.garmentId), 201);
});
