"use client";
import clsx from "clsx";
import { MOVES } from "@/contracts";
import { BackdropPicker } from "@/components/stage/backdrop";
import { key, useLab } from "@/lab/store";
import { MOVE_LABEL } from "@/lib/words";

/** Move tabs, scrubber and playback for the stage. */
export function Transport() {
  const { size, move, results, frame, playing, slow, heat, select, set } = useLab();
  const r = results[key(size, move)];
  const last = r ? r.frames - 1 : 1;
  const worst = r ? (r.summary.worstFrame / last) * 100 : 0;
  return (
    <div className="flex flex-col gap-3 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Move" className="flex rounded-full bg-black/10 p-1">
          {MOVES.map((m) => (
            <button key={m} role="tab" aria-selected={m === move} onClick={() => select(size, m)}
              className={clsx("min-h-10 rounded-full px-3 text-[0.95rem] font-semibold transition-colors sm:px-4", m === move ? "bg-ink text-paper" : "hover:bg-black/8")}>
              {MOVE_LABEL[m]}
            </button>
          ))}
        </div>
        <button aria-pressed={heat} onClick={() => set({ heat: !heat })} className={clsx("min-h-11 rounded-full px-4 text-[0.95rem] font-semibold", heat ? "bg-ink text-paper" : "shadow-[inset_0_0_0_2px_#000]")}>
          {heat ? "Strain shown" : "Show strain"}
        </button>
        <BackdropPicker />
      </div>
      <div className="flex items-center gap-3">
        <button onClick={() => set({ playing: !playing })} aria-label={playing ? "Pause" : "Play"} className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-paper active:scale-95">
          <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>{playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M4 1.5v13l10-6.5z" />}</svg>
        </button>
        <div className="relative flex-1">
          <input type="range" min={0} max={last} step={0.1} value={Math.min(frame, last)} disabled={!r} aria-label="Position in the move"
            onChange={(e) => set({ playing: false, frame: Number(e.target.value) })} className="block h-11 w-full accent-black" />
          {r && r.summary.zones.length > 0 && <span className="pointer-events-none absolute top-0.5 h-2.5 w-1 -translate-x-1/2 rounded-full bg-fail" style={{ left: `calc(${worst}% + ${8 - worst * 0.16}px)` }} title="Tightest moment" />}
        </div>
        <button aria-pressed={slow} onClick={() => set({ slow: !slow, playing: true })} disabled={!r} className={clsx("min-h-11 shrink-0 rounded-full px-4 text-[0.95rem] font-semibold", slow ? "bg-ink text-paper" : "shadow-[inset_0_0_0_2px_#000]")}>
          {slow ? "Full speed" : "Slow replay"}
        </button>
      </div>
    </div>
  );
}
