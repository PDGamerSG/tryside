import { z } from "zod";
import { ApiError, clientIp, formFile, formText, json, limitCaller, parseWith, readForm, route } from "@/server/http";
import { clothsy } from "@/server/clothsy";
import { MAX_INPUT_BYTES } from "@/server/photo";
import { addOwnGarment } from "@/server/products";
import { FabricId, Kind } from "@/server/schemas";

const Fields = z.object({
  title: z.string().trim().min(1).max(120),
  kind: Kind,
  fabricId: FabricId,
  color: z.string().regex(/^#[0-9a-f]{6}$/i, "Use a colour like #1d2f4f."),
});

export const POST = route(async (request: Request) => {
  clothsy(); // Only a try-on needs this picture, so without one it is refused before it is read.
  limitCaller("own-garment", clientIp(request), 30);
  const form = await readForm(request, MAX_INPUT_BYTES + 65_536);
  const fields = parseWith(Fields, { title: formText(form, "title"), kind: formText(form, "kind"), fabricId: formText(form, "fabricId"), color: formText(form, "color") });
  const photo = await formFile(form, "photo");
  if (!photo) throw new ApiError(400, "PHOTO_MISSING", "Please choose a garment photo.");
  return json({ garmentId: await addOwnGarment(photo, fields) }, 201);
});
