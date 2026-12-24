/// <reference lib="webworker" />
import type { GarmentTemplate } from "@/contracts";
import type { Collider } from "@/body/shape";
import { personFiles, labFiles } from "./files";
import type { FromWorker, ToWorker } from "./protocol";
import { emptyMemo, measure, readSkeleton, runJob } from "./run";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const files = new Map<string, Promise<unknown>>();
const memo = emptyMemo();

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
    const url = personFiles(job.body.sex);
    const person = Promise.all([
      load(url.collider, (r) => r.json() as Promise<Collider>),
      load(url.rig, async (r) => readSkeleton(await r.arrayBuffer())),
    ]);
    if ("sizes" in job) {
      const [collider, skeleton] = await person;
      scope.postMessage({ id, result: measure(job, { collider, skeleton }, memo) } satisfies FromWorker);
      return;
    }
    const cloth = load(labFiles(job, job.body.sex).template, (r) => r.json() as Promise<GarmentTemplate>);
    const [[collider, skeleton], template] = await Promise.all([person, cloth]);
    const result = runJob(job, { collider, skeleton, template }, memo);
    scope.postMessage({ id, result } satisfies FromWorker, [result.positions.buffer, result.strain.buffer]);
  } catch (e) {
    scope.postMessage({ id, error: e instanceof Error ? e.message : String(e) } satisfies FromWorker);
  }
};
