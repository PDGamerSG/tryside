/// <reference lib="webworker" />
import type { GarmentTemplate } from "@/contracts";
import { templatePath } from "@/lib/catalog";
import type { Collider } from "@/body/shape";
import type { FromWorker, ToWorker } from "./protocol";
import { readSkeleton, runJob, type Assets, type Memo } from "./run";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const files = new Map<string, Promise<unknown>>();
const memo: Memo = new Map();

function load<T>(url: string, read: (r: Response) => Promise<T>): Promise<T> {
  let hit = files.get(url) as Promise<T> | undefined;
  if (!hit) {
    hit = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${url}`);
      return read(r);
    });
    hit.catch(() => files.delete(url));
    files.set(url, hit);
  }
  return hit;
}

scope.onmessage = async ({ data: { id, job } }: MessageEvent<ToWorker>) => {
  try {
    const sex = job.body.sex;
    const [collider, skeleton, template] = await Promise.all([
      load(`/models/${sex}.collider.json`, (r) => r.json() as Promise<Collider>),
      load(`/models/${sex}.glb`, async (r) => readSkeleton(await r.arrayBuffer())),
      load(templatePath(job, sex), (r) => r.json() as Promise<GarmentTemplate>),
    ]);
    const result = runJob(job, { collider, skeleton, template } satisfies Assets, memo);
    scope.postMessage({ id, result } satisfies FromWorker, [result.positions.buffer, result.strain.buffer]);
  } catch (e) {
    scope.postMessage({ id, error: e instanceof Error ? e.message : String(e) } satisfies FromWorker);
  }
};
