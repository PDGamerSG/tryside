"use client";
import clsx from "clsx";
import { useState } from "react";
import { MOVES } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { key, useLab } from "@/lab/store";
import { MOVE_LABEL } from "@/lib/words";
import { Trace } from "./trace";

const MARKS = { rings: "Rings", heat: "Heat", none: "Off" } as const;

/** Moves, playback and the stretch trace under the stage. `brief` puts the other ways of looking behind a button. */
export function Transport({ brief = false }: { brief?: boolean }) {
  const [more, setMore] = useState(false), all = !brief || more;
  const { garment, size, against, move, results, measured, playing, slow, marks, person, select, set } = useLab();
  const r = results[key(size, move)], m = r?.summary ?? measured[key(size, move)];
  const other = against ? (results[key(against, move)]?.summary ?? measured[key(against, move)]) : undefined;
  const fabric = garment && getFabric(garment.fabricId);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div role="group" aria-label="Move" className="-ml-2 flex max-sm:w-[calc(100%+1rem)] max-sm:justify-between">
          {MOVES.map((x) => (
            <button key={x} aria-pressed={x === move} onClick={() => select(size, x)}
              className={clsx("display min-h-11 px-1.5 text-[1.15rem] underline-offset-[0.35em] xs:text-[1.3rem] sm:px-2.5 min-[1400px]:text-2xl", x === move ? "underline decoration-[3px]" : "opacity-75 hover:opacity-100")}>
              {MOVE_LABEL[x]}
            </button>
          ))}
        </div>
        {!all && <button onClick={() => setMore(true)} className="link min-h-11 text-[0.95rem] lg:min-h-9">More views</button>}
        {all && <div className="flex items-center gap-4 text-[0.95rem] font-semibold">
          <div role="group" aria-label="Show stretch as" className="flex items-center gap-1">
            <span className="mr-1 font-medium lg:max-[1400px]:sr-only">Stretch</span>
            {(Object.keys(MARKS) as (keyof typeof MARKS)[]).map((k) => (
              <button key={k} aria-pressed={k === marks} onClick={() => set({ marks: k })} className={clsx("min-h-11 rounded-sm px-2.5 lg:min-h-9", k === marks ? "bg-ink text-paper" : "hover:bg-ink/10")}>{MARKS[k]}</button>
            ))}
          </div>
          <div role="group" aria-label="Wearer" className="hidden items-center gap-1 sm:flex">
            {([["Dummy", false], ["Person", true]] as const).map(([label, on]) => (
              <button key={label} aria-pressed={on === person} onClick={() => set({ person: on })} className={clsx("min-h-11 rounded-sm px-2.5 lg:min-h-9", on === person ? "bg-ink text-paper" : "hover:bg-ink/10")}>{label}</button>
            ))}
          </div>
        </div>}
      </div>
      <div className="flex items-stretch gap-3">
        <button onClick={() => set({ playing: !playing })} aria-label={playing ? "Pause" : "Play"} className="grid w-12 shrink-0 place-items-center rounded-sm bg-ink text-paper active:scale-[0.98]">
          <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>{playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M4 1.5v13l10-6.5z" />}</svg>
        </button>
        {m && fabric ? <Trace trace={m.trace} other={other?.trace} fabric={fabric} frames={m.frames} worst={m.worstFrame} ready={!!r} /> : <div className="h-20 flex-1 bg-ink/5 sm:h-24" />}
        {all && <button aria-pressed={slow} onClick={() => set({ slow: !slow, playing: true })} disabled={!r} className={clsx("w-20 shrink-0 rounded-sm text-[0.95rem] font-semibold leading-tight", slow ? "bg-ink text-paper" : "shadow-[inset_0_0_0_1.5px_var(--color-ink)] hover:bg-ink/10")}>
          {slow ? "Full speed" : "Slow motion"}
        </button>}
      </div>
    </div>
  );
}
