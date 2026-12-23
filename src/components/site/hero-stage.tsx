"use client";
import clsx from "clsx";
import { useEffect } from "react";
import { rateSize } from "@/fit/rate";
import { getFabric } from "@/fit/fabrics";
import { Stage } from "@/components/stage/lazy";
import { key, useLab } from "@/lab/store";
import { getGarment } from "@/lib/catalog";
import { VERDICT_WORD, ZONE_LABEL } from "@/lib/words";

/** The home page demo is the real test, not a recording: same solver, live in the browser. */
export function HeroStage() {
  const { open, garment, body, results, size, select } = useLab();
  useEffect(() => { const g = getGarment("rigid-jean-f")!; open(g); select("S", "sit"); }, [open, select]);
  const r = results[key(size, "sit")];
  const s = garment?.sizes.find((x) => x.label === size);
  const v = r && s && garment ? rateSize(garment, s, { ...body, girths: { ...r.shape.girths, ...body.girths } }, getFabric(garment.fabricId)!, [r.summary]).moves[0] : null;
  return (
    <div className="relative h-full min-h-[30rem]">
      <Stage controls={false} wide />
      <div className="absolute inset-x-0 bottom-4 flex flex-col items-center gap-3 px-5">
        <p className="min-h-7 text-center text-lg font-bold" aria-live="polite">
          {v ? (v.verdict === "good" ? `Size ${size} sits comfortably` : `Size ${size} ${v.verdict === "snug" ? "is snug" : v.verdict === "tight" ? "pulls" : "won't close"} at the ${v.tightestZone ? ZONE_LABEL[v.tightestZone] : "seam"} when she sits`) : "Running the sit test…"}
        </p>
        <div className="flex rounded-full bg-ink p-1" role="group" aria-label="Jean size">
          {["XS", "S", "M", "L", "XL"].map((x) => {
            const done = results[key(x, "sit")];
            return (
              <button key={x} disabled={!done} onClick={() => select(x, "sit")} aria-pressed={x === size} aria-label={`Size ${x}${v && x === size ? `, ${VERDICT_WORD[v.verdict]}` : ""}`}
                className={clsx("size-12 rounded-full font-bold transition-colors", x === size ? "bg-signal text-ink" : "text-paper disabled:text-white/35")}>{x}</button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
