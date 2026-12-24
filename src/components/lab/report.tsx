"use client";
import clsx from "clsx";
import { MOVES } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { Ring } from "@/components/site/ring";
import { key, useLab } from "@/lab/store";
import { MOVE_LABEL, VERDICT_WORD, ZONE_LABEL } from "@/lib/words";
import { useRating } from "./rate";

export function Report() {
  const { garment, body, size, move, results, early, report, error, select } = useLab(), rating = useRating();
  if (!garment) return null;
  const total = garment.sizes.length * MOVES.length, done = Object.keys(results).length;
  const answer = report ?? early, fabric = getFabric(garment.fabricId)!;
  const now = rating(size, move), hem = results[key(size, move)]?.summary.rideUpCm;
  const show = (label: string, m: (typeof MOVES)[number]) => {
    select(label, m);
    // On small screens the dummy is above the table, out of sight.
    if (window.matchMedia("(min-width: 1024px)").matches) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("stage")?.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
  };

  return (
    <section aria-label="Test report">
      {/* Tall enough for four reasons, so the table stays put when the last ones arrive. */}
      <div className="min-h-[12rem]" aria-live="polite">
        {error ? (
          <p className="font-semibold text-strain">The test stopped: {error}. Move a slider to run it again.</p>
        ) : answer ? (
          <>
            <h2 className="text-[4.25rem] [font-variation-settings:'wdth'_110]">{answer.recommended ? `Get ${answer.recommended}` : "Not sure"}</h2>
            <p className="mt-3 text-lg font-semibold leading-snug">{answer.reasons[0]}</p>
            <ul className="mt-2 space-y-0.5 text-quiet">{answer.reasons.slice(1, 5).map((r) => <li key={r}>{r}</li>)}</ul>
          </>
        ) : (
          <>
            <h2 className="text-4xl">Testing {garment.sizes.length} sizes</h2>
            <p className="mt-3 text-quiet">{done} of {total} runs done</p>
          </>
        )}
      </div>
      <div className="mt-6 overflow-x-auto">
        <table className="w-full border-collapse text-[0.92rem]">
          <thead><tr className="border-b-[1.5px] border-ink text-left"><th scope="col" className="py-2 font-semibold"><span className="sr-only">Size</span></th>{MOVES.map((m) => <th key={m} scope="col" className="px-1 py-2 text-center font-semibold">{MOVE_LABEL[m]}</th>)}</tr></thead>
          <tbody>
            {garment.sizes.map((s) => {
              const best = answer?.recommended === s.label;
              return (
                <tr key={s.label} className={clsx("border-b border-rule", best && "bg-mist")}>
                  <th scope="row" className={clsx("display pl-2 text-left", best ? "text-3xl" : "text-lg")}>{s.label}</th>
                  {MOVES.map((m) => {
                    const v = rating(s.label, m), on = s.label === size && m === move, bad = v?.verdict === "tight" || v?.verdict === "fail";
                    return (
                      <td key={m} className="p-0">
                        <button onClick={() => show(s.label, m)} aria-pressed={on} aria-label={`Size ${s.label}, ${MOVE_LABEL[m]}: ${v ? VERDICT_WORD[v.verdict] : "testing"}`}
                          className={clsx("flex w-full flex-col items-center justify-center gap-0.5 px-0.5 text-[0.8rem] font-semibold leading-tight hover:bg-ink/6", best ? "h-18" : "h-13", bad && "text-strain", on && "shadow-[inset_0_0_0_2px_var(--color-ink)]")}>
                          {v ? <><Ring verdict={v.verdict} />{VERDICT_WORD[v.verdict]}</> : <span className="h-4 w-7 animate-pulse bg-mist" />}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {now && (
        <dl className="mt-5 grid grid-cols-3 gap-4">
          <div><dt className="text-[0.92rem] text-quiet">{size} is tightest at</dt><dd className="text-xl font-semibold">{now.tightestZone ? ZONE_LABEL[now.tightestZone] : "nowhere"}</dd></div>
          <div><dt className="text-[0.92rem] text-quiet">Cloth stretched</dt><dd className="text-xl font-semibold">{(now.peakStrain * 100).toFixed(1)}%</dd></div>
          <div><dt className="text-[0.92rem] text-quiet">Hem rides up</dt><dd className="text-xl font-semibold">{hem === undefined ? "Measuring…" : `${Math.max(0, hem).toFixed(1)} cm`}</dd></div>
        </dl>
      )}
      <p className="mt-5 text-[0.92rem] text-quiet">
        An estimate for a body of {Math.round(body.heightCm)} cm in {fabric.label.toLowerCase()}, which gives {(fabric.comfortStretch * 100).toFixed(1).replace(".0", "")}% in comfort and {Math.round(fabric.maxStretch * 100)}% at most. <a className="link" href="https://github.com/PDGamerSG/tryside/blob/main/docs/measured.md">How it compares with real bodies</a>
      </p>
    </section>
  );
}
