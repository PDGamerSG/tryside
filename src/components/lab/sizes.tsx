"use client";
import clsx from "clsx";
import { Ring } from "@/components/site/ring";
import { useLab } from "@/lab/store";
import { VERDICT_WORD } from "@/lib/words";
import { useRating } from "./rate";

/** Every size on one ruler, with what its rings do in this move. A second size can stand beside the first. */
export function Sizes() {
  const { garment, size, against, move, early, report, select, set } = useLab(), rating = useRating();
  if (!garment) return null;
  const best = (report ?? early)?.recommended, labels = garment.sizes.map((s) => s.label);
  // The most useful neighbour: the advised size, or else the next one up.
  const beside = best && best !== size ? best : labels[labels.indexOf(size) + 1] ?? labels[labels.indexOf(size) - 1];
  return (
    <div className="flex flex-col items-end gap-3">
      <div role="group" aria-label="Size" className="flex flex-col border-r-[1.5px] border-ink">
        {labels.map((label) => {
          const r = rating(label, move), on = label === size, second = label === against;
          return (
            <button key={label} onClick={() => { if (second) set({ against: null }); select(label, move); }} aria-pressed={on} aria-label={`Size ${label}${r ? `, ${VERDICT_WORD[r.verdict]}` : ""}${label === best ? ", advised" : ""}`}
              className="group flex min-h-11 items-center justify-end gap-2 pl-3">
              {r && <Ring verdict={r.verdict} />}
              <span className={clsx("display min-w-10 text-right", on || second ? "text-[2rem]" : "text-xl opacity-70 group-hover:opacity-100")}>{label}</span>
              <span className={clsx("h-[1.5px] bg-ink", on ? "w-6" : second ? "w-4" : "w-2.5")} />
            </button>
          );
        })}
      </div>
      {beside && (
        <button onClick={() => set({ against: against ? null : beside })} aria-pressed={!!against} className="mr-5 whitespace-nowrap text-right text-[0.95rem] font-semibold leading-tight underline decoration-[1.5px] underline-offset-4">
          {against ? `Remove ${against}` : `Compare with ${beside}`}
        </button>
      )}
    </div>
  );
}
