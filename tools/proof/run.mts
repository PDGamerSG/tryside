// pnpm tsx tools/proof/run.mts <site> <photo.jpg> <f|m>: tries every catalogue garment on one consenting adult, once each, through the
// running site, and keeps the pictures and times in proof/. One credit a garment: 5 for f, 3 for m. Then run score.mts.
// For more than one person of a sex, set PROOF_DIR=proof/<letter> for each. Garments already in that folder are skipped, so a run that stops half way can go on without paying twice.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { GARMENTS } from "@/lib/catalog";

const [site, photo, sex] = process.argv.slice(2), OUT = process.env.PROOF_DIR ?? "proof";
if (!site || !photo || !["f", "m"].includes(sex)) throw new Error("Usage: run.mts <site> <photo.jpg> <f|m>");
interface View { id: string; status: string; resultUrl: string | null; message: string | null; testServer: boolean; error?: string }
const json = async <T,>(r: Response): Promise<T> => { const body = await r.json(); if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(body)}`); return body as T; };
const status = await json<{ tryon: { state: string; testServer: boolean } }>(await fetch(`${site}/api/status`));
if (status.tryon.state !== "ready") throw new Error(`Photo try-on is ${status.tryon.state} on ${site}. Add the Clothsy key first.`);
if (status.tryon.testServer && process.env.REHEARSE !== "1") throw new Error("This site uses a stand-in for Clothsy. Its numbers would mean nothing. Set REHEARSE=1 to practise.");
mkdirSync(OUT, { recursive: true });
const log = `${OUT}/runs.json`, runs: Record<string, unknown>[] = existsSync(log) ? JSON.parse(readFileSync(log, "utf8")) : [];
const person = readFileSync(photo);
writeFileSync(`${OUT}/person-${sex}.jpg`, person);
for (const g of GARMENTS.filter((x) => x.sex === sex)) {
  if (runs.some((r) => r.garment === g.id && r.ok)) { console.log(g.id, "already done"); continue; }
  const began = performance.now(), run: Record<string, unknown> = { garment: g.id, sex, at: new Date().toISOString(), rehearsal: status.tryon.testServer };
  try {
    // From choosing the photo to holding the picture, as a shopper would wait. The photo is sent anew each time.
    const form = new FormData();
    form.set("photo", new Blob([new Uint8Array(person)], { type: "image/jpeg" }), "photo.jpg");
    form.set("consent", "true"); form.set("adult", "true"); form.set("garmentId", g.id);
    const { photoId } = await json<{ photoId: string }>(await fetch(`${site}/api/photo`, { method: "POST", body: form }));
    let view = await json<View>(await fetch(`${site}/api/tryon`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ photoId, garmentId: g.id, consent: true, adult: true, requestId: randomUUID() }) }));
    while (view.status === "pending") view = await json<View>(await fetch(`${site}/api/tryon/${view.id}?wait=20`));
    if (view.status !== "success" || !view.resultUrl) throw new Error(view.message ?? view.status);
    const picture = Buffer.from(await (await fetch(new URL(view.resultUrl, site))).arrayBuffer());
    run.ms = Math.round(performance.now() - began);
    writeFileSync(`${OUT}/${g.id}.jpg`, picture);
    run.ok = true;
  } catch (e) {
    run.ok = false;
    run.why = (e as Error).message.slice(0, 200);
  }
  runs.push(run);
  writeFileSync(log, JSON.stringify(runs, null, 1));
  console.log(g.id, run.ok ? `${((run.ms as number) / 1000).toFixed(1)} s` : `failed: ${run.why}`);
}
