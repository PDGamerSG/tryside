"use client";
import clsx from "clsx";
import { MOVES } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { rateSize } from "@/fit/rate";
import { key, useLab } from "@/lab/store";
import { MOVE_LABEL, VERDICT_BG, VERDICT_WORD, ZONE_LABEL } from "@/lib/words";

export function Report() {
  const { garment, body, size, move, results, measured, early, report, error, select } = useLab();
  if (!garment) return null;
  const fabric = getFabric(garment.fabricId)!;
  const total = garment.sizes.length * MOVES.length, done = Object.keys(results).length;
  const answer = report ?? early;
  const rating = (label: string, m: (typeof MOVES)[number]) => {
    const r = results[key(label, m)]?.summary ?? (measured[key(label, m)] && { ...measured[key(label, m)], rideUpCm: 0 });
    if (!r) return null;
    const s = garment.sizes.find((x) => x.label === label)!;
    return rateSize(garment, s, body, fabric, [r]).moves[0];
  };
  const now = rating(size, move), hem = results[key(size, move)]?.summary.rideUpCm;
  const show = (label: string, m: (typeof MOVES)[number]) => {
    select(label, m);
    // On small screens the person is above the table, out of sight.
    if (window.matchMedia("(min-width: 1024px)").matches) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("stage")?.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
  };

  return (
    <section aria-labelledby="report-h">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="report-h" className="text-xl">Test report</h2>
        {answer && !report && !error && <p className="text-[0.92rem] text-quiet">Fitting the cloth, {done} of {total}</p>}
      </div>
      {/* Tall enough for four reasons, so the table stays put when the last ones arrive. */}
      <div className="mt-3 min-h-[11rem]" aria-live="polite">
        {error ? (
          <p className="font-semibold text-fail">The test stopped: {error}. Move a slider to run it again.</p>
        ) : answer ? (
          <>
            <p className="text-3xl font-extrabold tracking-tight [font-variation-settings:'wdth'_112]">{answer.recommended ? `Get size ${answer.recommended}` : "Not sure"}</p>
            <ul className="mt-2 space-y-1 text-quiet">{answer.reasons.slice(0, 5).map((r) => <li key={r}>{r}</li>)}</ul>
          </>
        ) : (
          <>
            <p className="text-lg font-bold">Testing {garment.sizes.length} sizes, {done} of {total} runs done</p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-chalk"><div className="h-full bg-ink transition-[width] duration-300" style={{ width: `${(done / total) * 100}%` }} /></div>
          </>
        )}
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-separate border-spacing-1 text-center text-[0.92rem]">
          <thead><tr><th className="w-12 text-left font-semibold text-quiet">Size</th>{MOVES.map((m) => <th key={m} scope="col" className="pb-1 font-semibold text-quiet">{MOVE_LABEL[m]}</th>)}</tr></thead>
          <tbody>
            {garment.sizes.map((s) => (
              <tr key={s.label}>
                <th scope="row" className={clsx("text-left text-lg font-extrabold", answer?.recommended === s.label && "underline decoration-signal decoration-4 underline-offset-4")}>{s.label}</th>
                {MOVES.map((m) => {
                  const v = rating(s.label, m), on = s.label === size && m === move;
                  return (
                    <td key={m} className="p-0">
                      <button onClick={() => show(s.label, m)} aria-pressed={on} aria-label={`Size ${s.label}, ${MOVE_LABEL[m]}: ${v ? VERDICT_WORD[v.verdict] : "testing"}`}
                        className={clsx("h-11 w-full min-w-13 rounded-lg font-bold text-white transition-transform active:scale-95", v ? VERDICT_BG[v.verdict] : "animate-pulse bg-chalk", on && "ring-3 ring-ink ring-offset-2")}>
                        {v ? VERDICT_WORD[v.verdict] : ""}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {now && (
        <dl className="mt-4 grid grid-cols-3 gap-4 border-t-2 border-ink pt-3">
          <div><dt className="text-[0.92rem] text-quiet">Tightest at</dt><dd className="text-lg font-bold">{now.tightestZone ? ZONE_LABEL[now.tightestZone] : "nowhere"}</dd></div>
          <div><dt className="text-[0.92rem] text-quiet">Fabric stretched</dt><dd className="text-lg font-bold">{(now.peakStrain * 100).toFixed(1)}%</dd></div>
          <div><dt className="text-[0.92rem] text-quiet">Hem rides up</dt><dd className="text-lg font-bold">{hem === undefined ? "Measuring…" : `${Math.max(0, hem).toFixed(1)} cm`}</dd></div>
        </dl>
      )}
    </section>
  );
}
