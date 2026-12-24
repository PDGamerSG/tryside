"use client";
import clsx from "clsx";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { rateSize } from "@/fit/rate";
import { getFabric } from "@/fit/fabrics";
import { Stage } from "@/components/stage/lazy";
import still from "./hero-still.webp";
import { key, useLab } from "@/lab/store";
import { getGarment } from "@/lib/catalog";
import { VERDICT_WORD, ZONE_LABEL } from "@/lib/words";

/** The home page demo is the real test, not a recording: same solver, live in the browser. */
export function HeroStage() {
  const { open, garment, body, results, measured, select } = useLab();
  // Before the test opens, the store still holds its own default size.
  const size = useLab((l) => (l.garment ? l.size : "S"));
  useEffect(() => open(getGarment("rigid-jean-f")!, undefined, { size: "S", move: "sit" }), [open]);
  const [live, setLive] = useState(false);
  const onDrawn = useCallback(() => setLive(true), []);
  const r = measured[key(size, "sit")];
  const s = garment?.sizes.find((x) => x.label === size);
  const v = r && s && garment ? rateSize(garment, s, body, getFabric(garment.fabricId)!, [{ ...r, rideUpCm: 0 }]).moves[0] : null;
  return (
    <div className="relative lg:h-full lg:min-h-[30rem]">
      <div className="relative h-[30rem] lg:absolute lg:inset-0 lg:h-auto">
        {/* The first frame of the test as a picture, sized the way the camera frames it, so the page never opens empty. */}
        {!live && (
          <div className="absolute inset-0 overflow-hidden">
            <Image src={still} alt="" preload unoptimized decoding="sync" className="absolute left-1/2 h-full w-auto max-w-none -translate-x-1/2" />
          </div>
        )}
        <Stage controls={false} wide onDrawn={onDrawn} />
      </div>
      {/* On a phone the caption can take two lines, so it grows downwards from below the shoes. */}
      <div className="relative -mt-20 flex flex-col items-center gap-3 px-5 pb-4 lg:absolute lg:inset-x-0 lg:bottom-0 lg:mt-0">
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
