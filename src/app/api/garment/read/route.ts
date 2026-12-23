import { z } from "zod";
import { readGarment } from "@/server/garment";
import { clientIp, formFile, formText, json, limitCaller, parseWith, readForm, route } from "@/server/http";
import { MAX_INPUT_BYTES, toCleanJpeg } from "@/server/photo";
import { Kind } from "@/server/schemas";

export const maxDuration = 60;

const Fields = z.object({
  chartText: z.string().max(20_000).optional(),
  kind: Kind.optional(),
  chartMeasures: z.enum(["garment", "flat", "body"]).optional(),
});

export const POST = route(async (request: Request) => {
  limitCaller("read", clientIp(request), 30);
  const form = await readForm(request, 2 * MAX_INPUT_BYTES + 65_536);
  const fields = parseWith(Fields, {
    chartText: formText(form, "chartText"),
    kind: formText(form, "kind"),
    chartMeasures: formText(form, "chartMeasures"),
  });
  const [photo, chartImage] = await Promise.all(
    ["photo", "chart"].map(async (name) => {
      const file = await formFile(form, name);
      return file && (await toCleanJpeg(file)).jpeg;
    }),
  );
  return json(await readGarment({ ...fields, photo, chartImage }));
});
