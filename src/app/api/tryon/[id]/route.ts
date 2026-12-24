import { after } from "next/server";
import { z } from "zod";
import { clientIp, json, limitCaller, parseWith, route } from "@/server/http";
import { getTryOn, pendingCheck } from "@/server/tryon";

export const maxDuration = 60;

const Query = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, "Not a try-on id."),
  wait: z.coerce.number().min(0).max(25).default(0),
});

export const GET = route(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  limitCaller("poll", clientIp(request), 300, 60_000);
  const { id, wait } = parseWith(Query, {
    id: (await context.params).id,
    wait: new URL(request.url).searchParams.get("wait") ?? undefined,
  });
  const state = await getTryOn(id, wait * 1000, request.signal);
  const check = state.verifyStatus === "running" ? pendingCheck(id) : null;
  if (check) keepAlive(check);
  return json(state);
});

/** Serverless hosts freeze a function once it has answered, unless told that work is still going on. */
function keepAlive(work: Promise<void>): void {
  try {
    after(work);
  } catch {
    // Outside a Next.js request there is nothing to keep alive.
  }
}
