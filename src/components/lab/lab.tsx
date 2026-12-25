"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Garment } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { Stage } from "@/components/stage/lazy";
import { EXAGGERATED } from "@/lib/strain";
import { key, useLab } from "@/lab/store";
import { Ask } from "./ask";
import { Look } from "./look";
import { Measurements } from "./measurements";
import { SizeTable, Verdict } from "./report";
import { Similar } from "./similar";
import { Sizes } from "./sizes";
import { Transport } from "./transport";
import { SaveCard } from "./card";
import { TryOn, useLook } from "./tryon";

const DESK = "(min-width: 1024px)";
const listen = (f: () => void) => { const m = window.matchMedia(DESK); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
export function Lab(props: { garment: Garment; note?: string }) {
  // A new garment starts from an empty stage, never from the last one's clothes.
  return <Test key={props.garment.id} {...props} />;
}

function Test({ garment, note }: { garment: Garment; note?: string }) {
  const { open, results, size, against, move, marks } = useLab();
  useEffect(() => open(garment), [garment, open]);
  const desk = useSyncExternalStore(listen, () => window.matchMedia(DESK).matches, () => true);
  const cloth = useLab((l) => (l.garment?.id === garment.id ? l.garment.fabricId : garment.fabricId));
  const beside = useLook((l) => l.phase.at === "working" || l.phase.at === "done");
  const failed = useLab((l) => l.unseen);
  // The controls lie over the stage on a wide screen. The body is framed in what they leave free, however many rows they take.
  const stage = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), [cover, setCover] = useState(0.27);
  useEffect(() => {
    const measure = new ResizeObserver(() => stage.current && bar.current && setCover(Math.round((bar.current.offsetHeight / stage.current.offsetHeight + 0.02) * 100) / 100));
    if (stage.current) measure.observe(stage.current);
    if (bar.current) measure.observe(bar.current);
    return () => measure.disconnect();
  }, []);
  const room = useMemo(() => (desk ? { left: beside ? 0.4 : 0.02, right: beside ? 0.06 : 0.1, top: beside ? 0.2 : 0.1, bottom: cover, turn: 0.42 } : { left: 0, right: 0, top: 0.1, bottom: 0.01, turn: 0.42 }), [desk, cover, beside]);
  // The cloth can be ready long before the dummy has arrived over a slow line.
  const [drawn, setDrawn] = useState(false);
  const onDrawn = useCallback(() => setDrawn(true), []);
  const ready = drawn && Boolean(results[key(size, move)]) && (!against || Boolean(results[key(against, move)]));
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_27rem] 2xl:grid-cols-[minmax(0,1fr)_31rem]">
      {/* Red has to stand out from the blue here, so it is darker than on white. */}
      <div id="stage" ref={stage} className="relative flex h-[92svh] min-h-[42rem] flex-col bg-ground [--color-strain:#a51d00] lg:sticky lg:top-0 lg:h-[calc(100svh-var(--bar,0px))] lg:max-h-[76rem] lg:min-h-[34rem]">
        <div className="relative min-h-0 flex-1 lg:absolute lg:inset-0">
          <Stage of={garment.id} onDrawn={onDrawn} room={room} broken={<p className="absolute inset-x-0 top-[38%] px-8 text-center text-lg font-semibold">The 3D view could not start here. The size results still work.</p>} />
          <div className="pointer-events-none absolute left-5 top-3 sm:left-8 lg:top-5">
            <h1 className="max-w-[80vw] pr-[var(--close,0px)] text-[1.45rem] sm:text-3xl lg:max-w-[26rem]">{garment.title.replace(/-/g, "\u2011")}</h1>
            <p className="mt-1 font-semibold">{getFabric(cloth)?.label}</p>
            {!beside && <div className="pointer-events-auto max-lg:hidden"><Turn /></div>}
          </div>
          <div className={beside ? "absolute bottom-2 right-3 lg:bottom-[calc(var(--cover)+0.25rem)] lg:right-6" : "absolute bottom-2 right-3 lg:hidden"} style={{ "--cover": `${cover * 100}%` } as React.CSSProperties}><Turn /></div>
          <div className="absolute right-0 top-5 max-lg:hidden"><Sizes /></div>
          {beside && desk && <div className="absolute left-8 top-[6.5rem] w-[36%]" style={{ bottom: `${cover * 100}%` }}><Look /></div>}
          {beside && desk && <h2 className="pointer-events-none absolute left-[46%] top-[6.5rem] text-2xl">How it moves</h2>}
          {!ready && !failed && <p className="absolute inset-x-0 top-[38%] text-center text-lg font-semibold" role="status">Dressing the dummy…</p>}
        </div>
        <div ref={bar} className="relative px-5 pb-4 pt-2 sm:px-8 lg:absolute lg:inset-x-0 lg:bottom-0 lg:pb-5">
          <div className="mb-2 lg:hidden"><Sizes row /></div>
          <Transport />
          {marks === "rings" && <p className="mt-2 text-[0.85rem] font-medium">Rings are printed on the cloth. Round is easy, oval is stretched, red pulls. Drawn up to {EXAGGERATED} times larger than real.</p>}
        </div>
      </div>
      <div className="space-y-12 bg-paper px-5 py-8 sm:px-8">
        {note && <p className="border-l-4 border-ink bg-mist p-4 font-semibold">{note}</p>}
        <Verdict />
        <Measurements />
        <TryOn />
        <SizeTable made={garment.fabricId} />
        <SaveCard made={garment.fabricId} />

        <Ask />
        {cloth === garment.fabricId && <Similar />}
      </div>
    </div>
  );
}

/** Turns the dummy for anyone who does not drag, and tells everyone else that it turns. */
function Turn() {
  const { turned, set } = useLab();
  return (
    <div role="group" aria-label="Turn the dummy" className="mt-1 flex gap-1 lg:-ml-3">
      {([["Turn left", -1, "M10 3 5 8l5 5"], ["Turn right", 1, "m6 3 5 5-5 5"]] as const).map(([label, by, d]) => (
        <button key={label} aria-label={label} onClick={() => set({ turned: turned + by })} className="grid size-11 place-items-center rounded-sm hover:bg-ink/10">
          <svg viewBox="0 0 16 16" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d={d} /></svg>
        </button>
      ))}
    </div>
  );
}
