"use client";
import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Garment } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { Stage } from "@/components/stage/lazy";
import { snugWaist } from "@/fit/waist";
import { recorded } from "@/lib/recorded";
import { EXAGGERATED } from "@/lib/strain";
import { ZONE_LABEL } from "@/lib/words";
import { key, useLab } from "@/lab/store";
import { Ask } from "./ask";
import { Look } from "./look";
import { Fold } from "./fold";
import { BodyQuestion } from "./measurements";
import { useRating } from "./rate";
import { Fabrics, SizeTable, Verdict } from "./report";
import { Similar } from "./similar";
import { Sizes } from "./sizes";
import { StorePanel } from "./store-panel";
import { Transport } from "./transport";
import { SaveCard } from "./card";
import { TryOn, useLook } from "./tryon";
import { useDesk, useRoomForPhoto } from "./wide";

/** `store` is the window on a store's page: it asks one question first and ends in choosing a size. */
export function Lab(props: { garment: Garment; note?: string; store?: boolean }) {
  // A new garment starts from an empty stage, never from the last one's clothes.
  return <Test key={props.garment.id} {...props} />;
}

function Test({ garment, note, store = false }: { garment: Garment; note?: string; store?: boolean }) {
  const { open, results, size, against, move, marks, body } = useLab();
  useEffect(() => {
    // Our sample body meets the pair of sizes that tells most. Two dummies need a wide screen.
    const sample = useLab.getState().whose.kind === "sample" && garment.opening;
    open(garment, undefined, sample ? { ...sample, against: window.matchMedia("(min-width: 1024px)").matches ? sample.against : undefined } : undefined);
  }, [garment, open]);
  const names = useRef<(HTMLElement | null)[]>([]), rating = useRating();
  const desk = useDesk(), roomy = useRoomForPhoto();
  const cloth = useLab((l) => (l.garment?.id === garment.id ? l.garment.fabricId : garment.fabricId));
  const example = recorded(garment.id), beside = useLook((l) => !!example || l.phase.at === "working" || l.phase.at === "done") && roomy;
  const failed = useLab((l) => l.unseen);
  // The controls lie over the stage on a wide screen. The body is framed in what they leave free, however many rows they take.
  const stage = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), [cover, setCover] = useState(0.27);
  useEffect(() => {
    const measure = new ResizeObserver(() => stage.current && bar.current && setCover(Math.round((bar.current.offsetHeight / stage.current.offsetHeight + 0.035) * 100) / 100));
    if (stage.current) measure.observe(stage.current);
    if (bar.current) measure.observe(bar.current);
    return () => measure.disconnect();
  }, []);
  const room = useMemo(() => (desk ? { left: beside ? 0.4 : 0.02, right: beside ? 0.18 : 0.1, top: beside ? 0.14 : 0.12, bottom: cover + 0.07, turn: 0.42 } : { left: 0, right: 0, top: 0.2, bottom: 0.1, turn: 0.42 }), [desk, cover, beside]);
  // The cloth can be ready long before the dummy has arrived over a slow line.
  const [drawn, setDrawn] = useState(false);
  const onDrawn = useCallback(() => setDrawn(true), []);
  const ready = drawn && Boolean(results[key(size, move)]) && (!against || Boolean(results[key(against, move)]));
  return (
    <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_27rem] 2xl:grid-cols-[minmax(0,1fr)_31rem]">
      {store && <StorePanel made={garment.fabricId} />}
      {/* Red has to stand out from the blue here, so it is darker than on white. */}
      <div id="stage" ref={stage} className="relative flex h-[92svh] min-h-[42rem] flex-col bg-ground [--color-strain:#a51d00] lg:sticky lg:top-0 lg:h-[calc(100svh-var(--bar,0px))] lg:max-h-[76rem] lg:min-h-[34rem]">
        <div className="relative min-h-0 flex-1 lg:absolute lg:inset-0">
          <div className={clsx("absolute inset-0 transition-opacity duration-300", drawn && !ready && "opacity-35 delay-200")}><Stage of={garment.id} labels={names} onDrawn={onDrawn} room={room} broken={<p className="absolute inset-x-0 top-[38%] px-8 text-center text-lg font-semibold">The 3D view could not start here. The size results still work.</p>} /></div>
          <div className={clsx("pointer-events-none absolute left-5 top-3 sm:left-8", beside ? "flex w-[36%] flex-col lg:top-5" : "max-lg:right-32 lg:flex lg:items-center lg:gap-4")} style={beside ? { bottom: `${cover * 100}%` } : undefined}>
            <h1 className={clsx("text-[1.45rem] sm:text-3xl lg:text-2xl", beside ? "line-clamp-2 shrink-0" : "lg:whitespace-nowrap")}>{garment.title.replace(/-/g, "\u2011")}</h1>
            <p className={clsx("shrink-0 font-semibold", beside ? "mt-1" : "mt-1 lg:mt-0.5")}>{getFabric(cloth)?.label}</p>
            {beside ? <div className="pointer-events-auto mt-4 min-h-0 flex-1"><Look made={garment.fabricId} example={example} /></div> : <div className="pointer-events-auto max-lg:hidden"><Turn /></div>}
          </div>
          <div className={beside ? "absolute right-32 top-3" : "absolute right-3 top-1 lg:hidden"}><Turn /></div>
          <div className="absolute right-0 top-5 max-lg:hidden"><Sizes /></div>
          {beside && <h2 className="pointer-events-none absolute left-[44%] top-5 text-2xl">How it moves</h2>}
          {/* One fixed row for what is said about each dummy, between the stage and the controls, so nothing can lie over it. */}
          <div className="pointer-events-none absolute inset-x-0 h-8 font-semibold" style={{ bottom: desk ? `calc(${cover * 100}% - 0.25rem)` : 0 }}>
            {ready && !failed && (against ? [size, against] : [size]).map((label, i) => {
              const r = rating(label, move);
              return (
                <p key={i} ref={(el) => { names.current[i] = el; }} className={clsx("absolute bottom-0 left-1/2 -translate-x-1/2 truncate leading-8", against && "max-w-[calc(50%-1.5rem)]")}>
                  <span className="display mr-1.5 text-2xl">{label}</span>{r && SAYS[r.verdict]}{r?.verdict === "good" && move === "sit" && snugWaist({ ...garment, fabricId: cloth }, label, body) && <span className={clsx(against && "max-sm:hidden")}>, waistband may pull</span>}{r?.tightestZone && r.verdict !== "good" && <span className={clsx(against && "max-sm:hidden")}> at the {ZONE_LABEL[r.tightestZone]}</span>}
                </p>
              );
            })}
            {!ready && !failed && <p className={clsx("text-center text-lg leading-8", beside && "pl-[40%] pr-[18%]")} role="status">Dressing the dummy…</p>}
          </div>
        </div>
        <div ref={bar} className="relative px-5 pb-4 pt-2 sm:px-8 lg:absolute lg:inset-x-0 lg:bottom-0 lg:pb-5">
          <div className="mb-2 lg:hidden"><Sizes row /></div>
          <Transport />
          {marks === "rings" && <p className="mt-2 text-[0.85rem] font-medium">Rings are printed on the cloth. Round is easy, oval is stretched, red pulls. Drawn up to {EXAGGERATED} times larger than real.</p>}
        </div>
      </div>
      {!store && (
        <div className="space-y-12 bg-paper px-5 py-8 sm:px-8">
          {note && <p className="border-l-4 border-ink bg-mist p-4 font-semibold">{note}</p>}
          <Verdict made={garment.fabricId} />
          <BodyQuestion />
          <TryOn />
          <Fabrics made={garment.fabricId} />
          <Fold title="Every size, every move"><SizeTable bare /></Fold>
          <SaveCard made={garment.fabricId} />

          {cloth === garment.fabricId && <Ask />}
          {cloth === garment.fabricId && <Similar />}
        </div>
      )}
    </div>
  );
}

const SAYS = { good: "moves freely", snug: "is snug", tight: "pulls", fail: "is too small" };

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
