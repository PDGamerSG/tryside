import { ApiError, clientIp, json, limitCaller, route, toApiError } from "@/server/http";
import { clothsy } from "@/server/clothsy";
import { clothsyBaseUrl, env, features } from "@/server/env";
import { graph } from "@/server/graph";
import { latency } from "@/server/tryon";

export const GET = route(async (request: Request) => {
  // Reading the request also keeps this answer from being fixed at build time.
  limitCaller("status", clientIp(request), 120, 60_000);
  const on = features();
  return json({
    tryon: { on: on.clothsy, state: on.clothsy ? await tryonState() : "off", testServer: Boolean(clothsyBaseUrl()) },
    garmentReading: { on: on.claude },
    accuracyCheck: { colour: true, details: on.claude },
    graph: { on: on.neo4j, store: graph().kind },
    voice: { listen: on.sarvam, speak: on.sarvam, stylist: on.claude ? "claude" : "facts" },
    storeApi: { on: Boolean(env().TRYSIDE_API_KEYS) },
    latency: latency(),
  });
});

async function tryonState(): Promise<"ready" | "out-of-credits" | "unavailable"> {
  const slow = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new ApiError(504, "SLOW", "Slow")), 3000).unref();
  });
  try {
    return (await Promise.race([clothsy().canStart(), slow])) ? "ready" : "out-of-credits";
  } catch (error) {
    console.error("[status]", toApiError(error).code);
    return "unavailable";
  }
}
