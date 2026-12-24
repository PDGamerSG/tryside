"use client";
import clsx from "clsx";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getFabric } from "@/fit/fabrics";
import { rateSize } from "@/fit/rate";
import { Stage } from "@/components/stage/lazy";
import { key, useLab } from "@/lab/store";
import { getGarment } from "@/lib/catalog";
import { ZONE_LABEL } from "@/lib/words";
import { Ring } from "./ring";

const WIDE = "(min-width: 1024px)";
const listen = (f: () => void) => { const m = window.matchMedia(WIDE); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
const ROOM = { wide: { left: 0.4, right: 0.02, top: 0.07, bottom: 0.16, turn: 0.5 }, phone: { left: 0.02, right: 0.02, top: 0.02, bottom: 0.2, turn: 0.5 } };
const SMALL = "M", LARGE = "L";
/** Middle frame of the sitting move. */
const OPENING = 45;

/** The home page demo is the real test, not a recording: the same solver, live in the browser, in two sizes at once. */
export function HeroStage() {
  const { open, garment, body, measured } = useLab();
  useEffect(() => open(getGarment("rigid-jean-f")!, undefined, { size: SMALL, move: "sit", against: LARGE, frame: OPENING }), [open]);
  const wide = useSyncExternalStore(listen, () => window.matchMedia(WIDE).matches, () => true);
  const [live, setLive] = useState(false);
  const onDrawn = useCallback(() => setLive(true), []);
  const word = useRef<HTMLSpanElement>(null);

  // The word stretches with the cloth: the same number that turns the rings oval sets its width.
  useEffect(() => useLab.subscribe((s) => {
    const m = s.results[key(SMALL, "sit")]?.summary;
    if (!m || !word.current) return;
    const most = Math.max(...m.trace) || 1;
    word.current.style.setProperty("--pull", String(m.trace[Math.min(m.frames - 1, Math.round(s.frame))] / most));
  }), []);

  const says = (label: string) => {
    const r = measured[key(label, "sit")], size = garment?.sizes.find((x) => x.label === label);
    if (!r || !size || !garment) return null;
    return rateSize(garment, size, body, getFabric(garment.fabricId)!, [{ ...r, rideUpCm: 0 }]).moves[0];
  };
  return (
    <div className="relative flex min-h-[calc(100svh-4rem)] flex-col lg:min-h-0 lg:flex-1">
      <div className="relative order-2 h-[62svh] min-h-96 lg:absolute lg:inset-0 lg:h-auto">
        {/* The seated moment as a picture, so the page never opens empty. The live test takes over where it leaves off. */}
        <div className={clsx("absolute inset-0 transition-opacity delay-150 duration-300", live && "opacity-0")}>
          <Image src="/site/hero-wide.webp" alt="" fill preload unoptimized className="object-cover object-right max-lg:hidden" />
          <Image src="/site/hero-phone.webp" alt="" fill preload unoptimized className="object-contain lg:hidden" />
        </div>
        <div className={clsx("absolute inset-0 transition-opacity duration-300", live ? "opacity-100" : "opacity-0")}><Stage controls={false} room={wide ? ROOM.wide : ROOM.phone} onDrawn={onDrawn} /></div>
        <div className="absolute inset-x-0 bottom-3 grid grid-cols-2 gap-4 px-5 lg:bottom-7 lg:left-[43%] lg:right-0 lg:gap-0 lg:px-0" aria-live="polite">
          {[SMALL, LARGE].map((label) => {
            const v = says(label), easy = v?.verdict === "good";
            return (
              <p key={label} className="text-center">
                <span className="display block text-4xl lg:text-5xl">{label}</span>
                <span className="mt-1 inline-flex min-h-7 items-center gap-2 text-base font-semibold lg:text-lg">{v && <><Ring verdict={v.verdict} />{easy ? "sits freely" : `pulls at the ${v.tightestZone ? ZONE_LABEL[v.tightestZone] : "seam"}`}</>}</span>
              </p>
            );
          })}
        </div>
      </div>
      <div className="pointer-events-none relative order-1 mx-auto flex w-full max-w-[100rem] flex-1 flex-col justify-center px-5 pb-2 pt-4 sm:px-8 lg:pb-24">
        <h1 className="text-[clamp(3.1rem,14vw,5.6rem)] leading-[0.88] lg:text-[clamp(4rem,7.1vw,7.6rem)]">
          Can you<br />
          <span ref={word} className="inline-block whitespace-nowrap [--pull:1] [font-variation-settings:'wdth'_calc(68_+_72*var(--pull))]">sit down</span><br />
          in it?
        </h1>
        <p className="mt-5 max-w-[34ch] text-lg font-medium lg:mt-7 lg:text-xl">Photos show clothes standing still. Tryside tests every size while your body moves.</p>
        <div className="pointer-events-auto mt-6 flex flex-wrap items-center gap-x-7 gap-y-3 lg:mt-8">
          <Link href="/test/rigid-jean-f" className="btn btn-ink">Test my size</Link>
          <Link href="/test/new" className="link">Use a photo of my own garment</Link>
        </div>
      </div>
    </div>
  );
}
