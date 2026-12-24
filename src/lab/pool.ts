import type { FromWorker, LabJob, LabResult, MeasureJob, Measured } from "./protocol";

type Answer = LabResult | Measured[];
interface Waiting { id: number; job: LabJob | MeasureJob; group: string; done: (r: Answer) => void; fail: (e: Error) => void }

/** A small worker pool. Jobs run in order of arrival, and a whole group can be dropped at once. */
class LabPool {
  private idle: Worker[] = [];
  private busy = new Map<Worker, Waiting>();
  private queue: Waiting[] = [];
  private next = 1;
  private started = 0;
  private readonly limit = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));

  run(job: LabJob, group: string): Promise<LabResult>;
  run(job: MeasureJob, group: string): Promise<Measured[]>;
  run(job: LabJob | MeasureJob, group: string): Promise<Answer> {
    return new Promise((done, fail) => {
      this.queue.push({ id: this.next++, job, group, done, fail });
      this.pump();
    });
  }

  /** Gets the workers' script while the page is still setting itself up. */
  warm() {
    while (this.started < this.limit) this.idle.push(this.spawn());
  }

  /** Moves waiting jobs to the front, keeping their order. */
  hurry(wanted: (job: LabJob | MeasureJob) => boolean) {
    const urgent = this.queue.filter((w) => wanted(w.job));
    if (urgent.length) this.queue = [...urgent, ...this.queue.filter((w) => !urgent.includes(w))];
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
    // The worker answers its own errors, so this one never started. It is dropped, or it would swallow jobs for good.
    worker.onerror = (e) => {
      const item = this.busy.get(worker);
      this.busy.delete(worker);
      this.idle = this.idle.filter((w) => w !== worker);
      this.started--;
      worker.terminate();
      item?.fail(new Error(e.message || "The movement test stopped"));
      this.pump();
    };
    return worker;
  }
}

let pool: LabPool | null = null;
export const labPool = () => (pool ??= new LabPool());
