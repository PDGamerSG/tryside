"use client";
import { useEffect, useRef, useState } from "react";
import { useLab } from "@/lab/store";
import { Measurements, UsualSizes } from "./measurements";
import { SizeTable, Verdict } from "./report";
import { TryOn } from "./tryon";

/** The panel beside the test in a store's window. First one question, then the answer and the button that ends it. */
export function StorePanel({ made }: { made: string }) {
  const { whose, report, early, garment } = useLab(), [measuring, setMeasuring] = useState(false);
  const best = (report ?? early)?.recommended ?? null, asked = whose.kind !== "sample";
  const choose = () => window.parent.postMessage({ type: "tryside:choose", size: best }, "*");
  // Each step replaces the last, so the keyboard's place and the view move to the start of the new one.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { if (asked || measuring) { top.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); } }, [asked, measuring]);
  return (
    <div ref={top} tabIndex={-1} role="group" aria-label="Your size" className="space-y-8 bg-paper px-5 py-7 outline-none sm:px-8 lg:order-last">
      {measuring ? <Measurements onDone={() => setMeasuring(false)} /> : asked ? (
        <>
          <div>
            <Verdict made={made} brief />
            {best && garment?.fabricId === made && window.parent !== window && <button onClick={choose} className="btn btn-ink mt-5 min-h-13 w-full text-lg">Choose {best}</button>}
          </div>
          <TryOn />
          <details className="group border-t-[1.5px] border-ink pt-1">
            <summary className="flex min-h-12 cursor-pointer items-center justify-between text-lg font-semibold">See details <span aria-hidden className="text-2xl group-open:hidden">+</span><span aria-hidden className="hidden text-2xl group-open:inline">&minus;</span></summary>
            <div className="space-y-10 pt-4"><Measurements /><SizeTable made={made} /></div>
          </details>
        </>
      ) : (
        <section aria-labelledby="first-h">
          <h2 id="first-h" className="text-3xl">What size do you usually wear?</h2>
          <div className="mt-5"><UsualSizes large /></div>
          <button onClick={() => setMeasuring(true)} className="link mt-5 min-h-11 text-lg">I have my measurements</button>
        </section>
      )}
    </div>
  );
}
