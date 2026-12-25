"use client";
import clsx from "clsx";
import Link from "next/link";
import { useEffect } from "react";
import { MOVES, type GarmentKind } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { byLetter, sizeFor } from "@/lab/defaults";
import { lead, snugWaist } from "@/fit/waist";
import { buildReport, NONE_FIT, snugLimit, WHEN } from "@/fit/rate";
import { Ring } from "@/components/site/ring";
import { key, useLab } from "@/lab/store";
import { MOVE_LABEL, VERDICT_WORD, ZONE_LABEL } from "@/lib/words";
import { useRating } from "./rate";

/** `brief` leaves out the body it was worked out for, and adds why the next size down will not do. */
export function Verdict({ made, brief = false }: { made: string; brief?: boolean }) {
  const { garment, body, early, report, error, results, measured, whose, move, setFabric } = useLab(), rating = useRating(), answer = report ?? early;
  const best = answer?.recommended ?? null, none = answer?.reasons[0] === NONE_FIT;
  // On a store's page, the store hears which size was advised, and nothing about the body. A what-if fabric is not
  // what it sells, and an earlier answer no longer counts, so in both cases it hears that there is none.
  const sold = garment?.fabricId === made ? best : null;
  useEffect(() => { if (window.parent !== window && whose.kind !== "sample") window.parent.postMessage({ type: "tryside:advice", size: sold }, "*"); }, [sold, whose]);
  if (!garment) return null;
  const total = garment.sizes.length * MOVES.length, done = Object.keys(results).length;
  const about = `${Math.round(body.heightCm)} cm tall, chest ${Math.round(body.girths.bust ?? 0)}, waist ${Math.round(body.girths.waist ?? 0)}, hip ${Math.round(body.girths.hip ?? 0)}`;
  const down = best ? garment.sizes[garment.sizes.findIndex((s) => s.label === best) - 1]?.label : undefined;
  const seen = down ? rating(down, move) : null, bad = seen?.verdict === "tight" ? "pulls" : seen?.verdict === "fail" ? "is too small" : null;
  // The report's own sentence about the smaller size comes late, because it may name its hem. The move on the stage is known at once.
  const smaller = down && (answer?.reasons.slice(1).find((r) => r.startsWith(`${down} `)) ?? (bad && `${down} ${bad}${seen?.tightestZone ? ` at the ${ZONE_LABEL[seen.tightestZone]}` : ""} ${WHEN[move]}.`));
  const waist = !!best && snugWaist(garment, best, body);
  const first = answer ? lead(garment, body, answer) : "", said = waist && first !== answer?.reasons[0];
  // A size that is not their usual letter needs a reason: where that one fails, and by how much.
  const letter = whose.kind === "sample" ? undefined : whose.size, own = letter && sizeFor(garment.sizes, letter), fabric = getFabric(garment.fabricId)!;
  const worst = own && best && own !== best ? MOVES.map((m) => rating(own, m)).filter((r) => r !== null).sort((a, b) => b.peakStrain - a.peakStrain)[0] : undefined;
  const cm = worst?.tightestZone && garment.sizes.find((x) => x.label === own)?.girths[worst.tightestZone];
  const differs = worst && cm && worst.peakStrain > fabric.comfortStretch ? `You usually wear ${letter}. Here ${own} is ${Math.round(cm)} cm at the ${ZONE_LABEL[worst.tightestZone!]}, and would have to stretch ${percent(worst.peakStrain)} ${WHEN[worst.move]}. ${fabric.label} is easy up to ${percent(fabric.comfortStretch)}.`
    : whose.kind === "usual" && best && !own ? (byLetter(garment.sizes) ? `It is not sold in ${letter}. ${best} is the closest that works.` : "It is not sold by letter, so this goes by its measurements.") : null;
  // How far the cloth has to stretch does not depend on the fabric, so another fabric can be judged from the same runs.
  const runs = Object.values(measured).map((r) => ({ ...r, rideUpCm: 0 }));
  const other = none && runs.length === total ? CLOTHS[garment.kind].filter((id) => id !== garment.fabricId).map((id) => ({ id, size: buildReport(garment, body, getFabric(id)!, runs, own || undefined).recommended })).find((x) => x.size) : undefined;
  return (
    <section aria-label="Size advice" aria-live="polite" className="min-h-[10.5rem]">
      {error ? (
        <p className="font-semibold text-strain">The test stopped: {error}. Move a slider to run it again.</p>
      ) : answer ? (
        <>
          {garment.fabricId !== made && <p className="mb-2 border-l-4 border-ink bg-mist px-3 py-2 font-semibold">If it were {getFabric(garment.fabricId)!.label.toLowerCase()}. It is sold in {getFabric(made)!.label.toLowerCase()}.</p>}
          <h2 className={clsx("[font-variation-settings:'wdth'_110]", best ? "text-[4.25rem]" : "text-5xl")}>{best ? `${whose.kind === "own" ? "Get" : "Size"} ${best}` : none ? "None of these fits" : "Not sure"}</h2>
          {whose.kind === "sample" && <p className="mt-3">For our sample body: {about}. Set yours below.</p>}
          {whose.kind === "usual" && <p className="mt-3">Estimated for someone who usually wears {whose.size}{brief ? "" : `: ${about}`}. A tape measure makes it surer.</p>}
          <p className={clsx("text-lg font-semibold leading-snug", whose.kind === "own" ? "mt-3" : "mt-1")}>{none ? answer.reasons[1] ?? answer.reasons[0] : first}{brief && smaller && ` ${smaller}`}</p>
          {differs && <p className="mt-2">{differs}</p>}
          {waist && <p className="mt-2 text-quiet">{!said && `The waistband of ${best} may feel tight when you sit. `}Real waists grow by 1% to 8% when people sit, and our dummy&apos;s does not.</p>}
          {other && <button className="btn btn-line mt-3 min-h-11 text-left" onClick={() => setFabric(other.id)}>In {getFabric(other.id)!.label.toLowerCase()}, {other.size} would work</button>}
        </>
      ) : (
        <>
          <h2 className="text-4xl">Testing {garment.sizes.length} sizes</h2>
          <p className="mt-3 text-quiet">{done} of {total} runs done</p>
        </>
      )}
    </section>
  );
}

const percent = (x: number) => `${(x * 100).toFixed(1).replace(".0", "")}%`;

/** Fabrics that a garment of each kind is really made in. */
const CLOTHS: Record<GarmentKind, string[]> = {
  trousers: ["rigid-denim", "stretch-denim", "wool-suiting", "linen"], shirt: ["cotton-poplin", "linen", "cotton-jersey"], tee: ["cotton-jersey", "rib-knit", "linen"], dress: ["silk-satin", "cotton-jersey", "linen"],
};

/** `bare` leaves out the title, where the fold around it already says it. */
export function SizeTable({ bare = false }: { bare?: boolean }) {
  const { garment, body, size, move, results, early, report, select } = useLab(), rating = useRating();
  if (!garment) return null;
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
      {!bare && <h2 className="mb-3 text-2xl">Every size, every move</h2>}
      <div className="overflow-x-auto">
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
                    const doubt = m === "sit" && v?.verdict === "good" && snugWaist(garment, s.label, body);
                    return (
                      <td key={m} className="p-0">
                        <button onClick={() => show(s.label, m)} aria-pressed={on} aria-label={`Size ${s.label}, ${MOVE_LABEL[m]}: ${v ? VERDICT_WORD[v.verdict] : "testing"}${doubt ? ", but the waistband may feel tight" : ""}`}
                          className={clsx("flex w-full flex-col items-center justify-center gap-0.5 px-0.5 text-[0.8rem] font-semibold leading-tight hover:bg-ink/6", best ? "h-18" : "h-13", bad && "text-strain", on && "shadow-[inset_0_0_0_2px_var(--color-ink)]")}>
                          {v ? <><Ring verdict={v.verdict} />{doubt ? "Waist?" : VERDICT_WORD[v.verdict]}</> : <span className="h-4 w-7 animate-pulse bg-mist" />}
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
      {answer && answer.reasons.length > 1 && <ul className="mt-4 space-y-1">{answer.reasons.slice(1, 5).map((r) => <li key={r}>{r}</li>)}</ul>}
      {now && (
        <dl className="mt-5 grid grid-cols-3 gap-4">
          <div><dt className="text-[0.92rem] text-quiet">{now.tightestZone ? `${size} is tightest at` : `Size ${size}`}</dt><dd className="text-xl font-semibold">{now.tightestZone ? ZONE_LABEL[now.tightestZone] : "no tight spot"}</dd></div>
          <div><dt className="text-[0.92rem] text-quiet">Cloth stretched</dt><dd className="text-xl font-semibold">{(now.peakStrain * 100).toFixed(1)}%</dd></div>
          <div><dt className="text-[0.92rem] text-quiet">Hem rides up</dt><dd className="text-xl font-semibold">{hem === undefined ? "Measuring…" : `${Math.max(0, hem).toFixed(1)} cm`}</dd></div>
        </dl>
      )}
      <p className="mt-5 text-[0.92rem] text-quiet">
        An estimate for a body of {Math.round(body.heightCm)} cm. {fabric.label} is easy up to {percent(fabric.comfortStretch)} of stretch, pulls past {percent(snugLimit(fabric))}, and gives {percent(fabric.maxStretch)} at most. <Link className="link" href="/accuracy">How it compares with real bodies</Link>
      </p>
    </section>
  );
}

/** The same cut in other cloth. The gap stays the same, and only what the fabric can give changes. */
export function Fabrics({ made }: { made: string }) {
  const { garment, setFabric } = useLab();
  if (!garment) return null;
  return (
    <section aria-labelledby="cloth-h">
      <h2 id="cloth-h" className="text-2xl">Same cut, other fabric</h2>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {[...new Set([made, ...CLOTHS[garment.kind]])].map((id) => <button key={id} aria-pressed={id === garment.fabricId} onClick={() => setFabric(id)} className={clsx("min-h-11 rounded-sm px-3 text-[0.92rem] font-semibold", id === garment.fabricId ? "bg-ink text-paper" : "bg-mist hover:bg-rule")}>{getFabric(id)?.label}</button>)}
      </div>
      {garment.fabricId !== made && <p className="mt-2 font-semibold">A what-if. This garment is sold in {getFabric(made)?.label.toLowerCase()}.</p>}
    </section>
  );
}
