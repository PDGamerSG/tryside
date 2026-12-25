"use client";
import clsx from "clsx";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getFabric } from "@/fit/fabrics";
import { rateSize, snugLimit } from "@/fit/rate";
import { Stage } from "@/components/stage/lazy";
import { key, useLab } from "@/lab/store";
import { getGarment } from "@/lib/catalog";
import { ZONE_LABEL } from "@/lib/words";
import { Ring } from "./ring";

const WIDE = "(min-width: 1024px)";
const listen = (f: () => void) => { const m = window.matchMedia(WIDE); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
const ROOM = { wide: { left: 0.4, right: 0.02, top: 0.06, bottom: 0.19, turn: 0.85 }, phone: { left: 0.02, right: 0.02, top: 0.24, bottom: 0.02, turn: 0.85 } };
const SMALL = "M", LARGE = "L";
/** Middle frame of the sitting move. */
const OPENING = 45;

/** The home page demo is the real test, not a recording: the same solver, live in the browser, in two sizes at once. */
export function HeroStage() {
  const { open, garment, body, measured } = useLab();
  useEffect(() => open(getGarment("rigid-jean-f")!, undefined, { size: SMALL, move: "sit", against: LARGE, frame: OPENING }), [open]);
  // A visitor may come back from a test where they paused it or chose another view. This demo has its own settings.
  useEffect(() => useLab.setState({ playing: !window.matchMedia("(prefers-reduced-motion: reduce)").matches, slow: false, marks: "rings", person: false, empty: false, turned: 0 }), []);
  const { playing, set } = useLab(), names = useRef<(HTMLElement | null)[]>([]);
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
  const limit = garment ? +(snugLimit(getFabric(garment.fabricId)!) * 100).toFixed(1) : 0;
  return (
    <div className="relative flex min-h-[calc(100svh-4rem)] flex-col lg:min-h-0 lg:flex-1">
      <div className="relative order-2 mt-4 h-[46svh] overflow-x-clip lg:mt-0 [--color-strain:#a51d00] min-h-80 lg:absolute lg:inset-0 lg:h-auto">
        {/* The seated moment as a picture, so the page never opens empty. The live test takes over where it leaves off. */}
        <div className={clsx("absolute inset-0 transition-opacity duration-150", live && "opacity-0")}>
          <picture>
            <source media={WIDE} srcSet="/site/hero-wide.webp" />
            {/* eslint-disable-next-line @next/next/no-img-element -- already the right size, and only one of the two may load */}
            <img src="/site/hero-phone.webp" alt="" fetchPriority="high" className="absolute inset-0 size-full object-contain lg:object-cover lg:object-right" />
          </picture>
        </div>
        <div className={clsx("absolute inset-0 transition-opacity duration-300", live ? "opacity-100" : "opacity-0")}><Stage of="rigid-jean-f" labels={names} controls={false} room={wide ? ROOM.wide : ROOM.phone} onDrawn={onDrawn} /></div>
        <div className="absolute inset-x-0 top-0 h-22 lg:bottom-7 lg:top-auto">
          {[SMALL, LARGE].map((label, i) => {
            const v = says(label), easy = v?.verdict === "good";
            return (
              <p key={label} ref={(el) => { names.current[i] = el; }} className={clsx("absolute bottom-0 -translate-x-1/2 whitespace-nowrap text-center", i ? "left-[calc(50%+max(14.7svh,6.4rem))] lg:left-[calc(72%+20svh)]" : "left-[calc(50%-max(8.3svh,3.6rem))] lg:left-[calc(72%-20svh)]")}>
                <span className="display block text-4xl lg:text-5xl">{label}</span>
                <span className="mt-1 flex min-h-7 justify-center items-center gap-2 whitespace-nowrap text-base font-semibold lg:text-lg">{v && <><Ring verdict={v.verdict} />{easy ? "sits freely" : `${v.verdict === "snug" ? "is snug" : "pulls"} at the ${v.tightestZone ? ZONE_LABEL[v.tightestZone] : "seam"}`}</>}</span>
                <span className="block min-h-[1.25em] text-[0.85rem] font-medium leading-tight lg:text-base">{v && (v.tightestZone ? `${(v.peakStrain * 100).toFixed(1)}% stretch, limit ${limit}%` : "No stretch needed")}</span>
              </p>
            );
          })}
        </div>
        <button onClick={() => set({ playing: !playing })} aria-label={playing ? "Pause the demo" : "Play the demo"} className="absolute bottom-0 right-0 grid size-12 place-items-center hover:bg-ink/10 lg:bottom-auto lg:right-4 lg:top-0">
          <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>{playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M4 1.5v13l10-6.5z" />}</svg>
        </button>
      </div>
      <div className="pointer-events-none relative order-1 mx-auto flex w-full max-w-[100rem] flex-1 flex-col justify-center px-5 pb-2 pt-4 sm:px-8 lg:pb-24">
        <h1 className="text-[clamp(2.6rem,14vw,5.6rem)] leading-[0.88] lg:text-[clamp(4rem,7.1vw,7.6rem)]">
          Can you<br />
          <span ref={word} className="inline-block whitespace-nowrap [--pull:1] [font-variation-settings:'wdth'_calc(68_+_72*var(--pull))]">sit down</span><br />
          in it?
        </h1>
        <p className="mt-5 max-w-[34ch] text-lg font-medium lg:mt-7 lg:text-xl">Photos show clothes standing still. Tryside tests every size while your body moves.</p>
        <div className="pointer-events-auto mt-6 flex flex-wrap items-center gap-x-7 gap-y-3 lg:mt-8">
          <Link href="/test/rigid-jean-f" className="btn btn-ink">Test my size</Link>
          <Link href="/test/new" className="link hidden min-h-11 items-center lg:flex">Use a photo of my own garment</Link>
        </div>
      </div>
      <Link href="/test/new" className="link order-3 mx-5 my-4 flex min-h-11 items-center self-start sm:mx-8 lg:hidden">Use a photo of my own garment</Link>
    </div>
  );
}
