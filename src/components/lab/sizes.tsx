"use client";
import clsx from "clsx";
import { Ring } from "@/components/site/ring";
import { useLab } from "@/lab/store";
import { VERDICT_WORD } from "@/lib/words";
import { useRating } from "./rate";

/** Every size on one ruler, with what its rings do in this move. A second size can stand beside the first. */
export function Sizes({ row = false }: { row?: boolean }) {
  const { garment, size, against, move, early, report, select, set } = useLab(), rating = useRating();
  if (!garment) return null;
  const best = (report ?? early)?.recommended, labels = garment.sizes.map((s) => s.label);
  // The most useful neighbour: the advised size, or beside that the next one down.
  const at = labels.indexOf(size), beside = best && best !== size ? best : best ? labels[at - 1] ?? labels[at + 1] : labels[at + 1] ?? labels[at - 1];
  const compare = beside && (
    <button onClick={() => set({ against: against ? null : beside })} aria-pressed={!!against} className={clsx("link min-h-11 whitespace-nowrap text-[0.95rem]", !row && "mr-5")}>
      {against ? `Remove ${against}` : row ? `Compare ${beside}` : `Compare with ${beside}`}
    </button>
  );
  const pick = (label: string) => select(label, move);
  const name = (label: string) => { const r = rating(label, move); return `Size ${label}${r ? `, ${VERDICT_WORD[r.verdict]}` : ""}${label === best ? ", advised" : ""}`; };
  if (row) return (
    <div className="flex flex-wrap items-end justify-between gap-x-3 border-b-[1.5px] border-ink">
      <div role="group" aria-label="Size" className="-ml-1 flex">
        {labels.map((label) => {
          const r = rating(label, move), on = label === size || label === against;
          return (
            <button key={label} onClick={() => pick(label)} aria-pressed={label === size} aria-label={name(label)} className="flex min-h-14 min-w-10 flex-col items-center justify-end gap-1 px-1 pb-1">
              {r ? <Ring verdict={r.verdict} className="h-3 w-6" /> : <span className="h-3" />}
              <span className={clsx("display leading-none", on ? "text-[1.6rem]" : "text-lg opacity-75")}>{label}</span>
            </button>
          );
        })}
      </div>
      {compare}
    </div>
  );
  return (
    <div className="flex flex-col items-end gap-1">
      <div role="group" aria-label="Size" className="flex flex-col border-r-[1.5px] border-ink">
        {labels.map((label) => {
          const r = rating(label, move), on = label === size, second = label === against;
          return (
            <button key={label} onClick={() => pick(label)} aria-pressed={on} aria-label={name(label)} className="group flex min-h-11 items-center justify-end gap-2 pl-3">
              {r && <Ring verdict={r.verdict} />}
              <span className={clsx("display min-w-10 text-right", on || second ? "text-[2rem]" : "text-xl opacity-75 group-hover:opacity-100")}>{label}</span>
              <span className={clsx("h-[1.5px] bg-ink", on ? "w-6" : second ? "w-4" : "w-2.5")} />
            </button>
          );
        })}
      </div>
      {compare}
    </div>
  );
}
