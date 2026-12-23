import { z } from "zod";
import { features } from "@/server/env";
import { ApiError, clientIp, formText, json, limitCaller, parseWith, readForm, route, toApiError } from "@/server/http";
import { Report } from "@/server/schemas";
import { LANGUAGES, type Language, listen, speak, stylist } from "@/server/voice";

export const maxDuration = 60;

const language = z.enum(Object.keys(LANGUAGES) as [Language, ...Language[]]);
const Fields = z.object({
  text: z.string().trim().min(1).max(500).optional(),
  language: language.optional(),
  report: z.preprocess((v) => {
    try {
      return JSON.parse(String(v));
    } catch {
      return undefined;
    }
  }, Report),
  speak: z.boolean(),
});

export const POST = route(async (request: Request) => {
  limitCaller("voice", clientIp(request), 60);
  const form = await readForm(request, 4 * 1024 * 1024);
  const fields = parseWith(Fields, {
    text: formText(form, "text"),
    language: formText(form, "language"),
    report: formText(form, "report"),
    speak: formText(form, "speak") !== "false",
  });
  const audio = form.get("audio");
  let question: { text: string; language: Language };
  if (fields.text) question = { text: fields.text, language: fields.language ?? "en-IN" };
  else if (audio instanceof Blob && audio.size > 0) question = await listen(audio, fields.language ?? "unknown");
  else throw new ApiError(400, "INVALID_REQUEST", "Send a recording or some text.");

  const reply = await stylist(question.text, fields.report, question.language);
  let spoken: { mime: string; base64: string } | null = null;
  if (fields.speak && features().sarvam) {
    // The written answer is still useful when speech fails.
    spoken = await speak(reply.answer, reply.language).catch((error) => {
      console.error("[voice]", toApiError(error).code);
      return null;
    });
  }
  return json({ question: question.text, questionLanguage: question.language, ...reply, audio: spoken });
});
