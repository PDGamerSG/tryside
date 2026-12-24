import type { FromWorker, LabJob, LabResult } from "./protocol";

interface Waiting { id: number; job: LabJob; group: string; done: (r: LabResult) => void; fail: (e: Error) => void }

/** A small worker pool. Jobs run in order of arrival, and a whole group can be dropped at once. */
class LabPool {
  private idle: Worker[] = [];
  private busy = new Map<Worker, Waiting>();
  private queue: Waiting[] = [];
  private next = 1;
  private started = 0;
  private readonly limit = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));

  run(job: LabJob, group: string, first = false): Promise<LabResult> {
    return new Promise((done, fail) => {
      const item = { id: this.next++, job, group, done, fail };
      if (first) this.queue.unshift(item);
      else this.queue.push(item);
      this.pump();
    });
  }

  drop(group: string) {
    this.queue = this.queue.filter((w) => w.group !== group);
  }

  private pump() {
    while (this.queue.length) {
      const worker = this.idle.pop() ?? (this.started < this.limit ? this.spawn() : null);
      if (!worker) return;
      const item = this.queue.shift()!;
      this.busy.set(worker, item);
      worker.postMessage({ id: item.id, job: item.job });
    }
  }

  private spawn(): Worker {
    this.started++;
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const settle = (act: (w: Waiting) => void) => {
      const item = this.busy.get(worker);
      this.busy.delete(worker);
      this.idle.push(worker);
      if (item) act(item);
      this.pump();
    };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => settle((w) => ("result" in data ? w.done(data.result) : w.fail(new Error(data.error))));
    worker.onerror = (e) => settle((w) => w.fail(new Error(e.message || "The movement test stopped")));
    return worker;
  }
}

let pool: LabPool | null = null;
export const labPool = () => (pool ??= new LabPool());
