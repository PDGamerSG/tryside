"use client";
import { useId } from "react";
import type { Fabric } from "@/contracts";
import { snugLimit } from "@/fit/rate";
import { useLab } from "@/lab/store";

/** How far the tightest place is stretched through the whole move. Drag along it to look at any moment. */
export function Trace({ trace, other, fabric, frames, worst, ready }: { trace: number[]; other?: number[]; fabric: Fabric; frames: number; worst: number; ready: boolean }) {
  const { frame, playing, set } = useLab(), id = useId();
  const last = Math.max(1, frames - 1), limit = snugLimit(fabric);
  const high = Math.max(fabric.maxStretch * 1.06, ...trace, ...(other ?? [])) * 1.08, H = 100;
  const y = (s: number) => H - 4 - (Math.min(s, high) / high) * (H - 12);
  const line = (t: number[]) => t.map((s, i) => `${i ? "L" : "M"}${((i / (t.length - 1)) * 100).toFixed(2)} ${y(s).toFixed(2)}`).join("");
  const at = Math.min(frame, last), now = trace[Math.round(at)] ?? 0;
  return (
    <div className="relative h-20 min-w-0 flex-1 sm:h-24">
      <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <defs><clipPath id={id}><rect x="0" y="0" width="100" height={y(limit)} /></clipPath></defs>
        <path d={`${line(trace)}L100 ${H}L0 ${H}Z`} fill="var(--color-ink)" opacity="0.13" />
        <path d={`${line(trace)}L100 ${H}L0 ${H}Z`} fill="var(--color-strain)" clipPath={`url(#${id})`} />
        <path d={`M0 ${y(limit)}H100`} stroke="var(--color-ink)" strokeWidth="1.5" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
        {other && <path d={line(other)} fill="none" stroke="var(--color-ink)" strokeWidth="1.5" opacity="0.55" vectorEffect="non-scaling-stroke" />}
        <path d={line(trace)} fill="none" stroke="var(--color-ink)" strokeWidth="2.25" vectorEffect="non-scaling-stroke" />
      </svg>
      <p className="pointer-events-none absolute left-0 mt-1 bg-ground px-1 text-[0.8rem] font-semibold leading-tight" style={{ top: `${y(limit)}%` }}>Pulls past {(limit * 100).toFixed(1).replace(".0", "")}%</p>
      <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-ink" style={{ left: `${(at / last) * 100}%` }}>
        <span className="absolute left-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-ink bg-paper" style={{ top: `${y(now)}%` }} />
      </div>
      <input type="range" min={0} max={last} step={1} value={Math.round(at)} disabled={!ready} aria-label="Position in the move" aria-valuetext={playing ? "Playing" : `${(at / 30).toFixed(1)} of ${(last / 30).toFixed(1)} seconds, stretched ${(now * 100).toFixed(1)}%${Math.abs(at - worst) < 1 ? ", the tightest moment" : ""}`}
        onChange={(e) => set({ playing: false, frame: Number(e.target.value) })} className="absolute inset-0 size-full cursor-ew-resize opacity-0 [&:focus-visible+span]:outline-3" />
      <span className="pointer-events-none absolute -inset-1 outline-offset-2 outline-ink" />
    </div>
  );
}
