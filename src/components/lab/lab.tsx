"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Garment } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { Stage } from "@/components/stage/lazy";
import { EXAGGERATED } from "@/lib/strain";
import { key, useLab } from "@/lab/store";
import { Ask } from "./ask";
import { Measurements } from "./measurements";
import { Report } from "./report";
import { Similar } from "./similar";
import { Sizes } from "./sizes";
import { Transport } from "./transport";
import { TryOn } from "./tryon";

const DESK = "(min-width: 1024px)";
const listen = (f: () => void) => { const m = window.matchMedia(DESK); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
/** What lies over the stage, so the body is framed in the free part. On a phone the controls sit below it. */
const ROOM = { desk: { left: 0.02, right: 0.1, top: 0.02, bottom: 0.25, turn: 0.42 }, phone: { left: 0, right: 0.16, top: 0.08, bottom: 0.01, turn: 0.42 } };

export function Lab({ garment, note }: { garment: Garment; note?: string }) {
  const { open, results, size, against, move, marks } = useLab();
  useEffect(() => open(garment), [garment, open]);
  const desk = useSyncExternalStore(listen, () => window.matchMedia(DESK).matches, () => true);
  // The cloth can be ready long before the dummy has arrived over a slow line.
  const [drawn, setDrawn] = useState(false);
  const onDrawn = useCallback(() => setDrawn(true), []);
  const ready = drawn && Boolean(results[key(size, move)]) && (!against || Boolean(results[key(against, move)]));
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_27rem] 2xl:grid-cols-[minmax(0,1fr)_31rem]">
      <div id="stage" className="relative flex h-[88svh] flex-col bg-ground lg:sticky lg:top-0 lg:h-[calc(100svh-var(--bar,0px))] lg:max-h-[76rem]">
        <div className="relative min-h-0 flex-1 lg:absolute lg:inset-0">
          <Stage onDrawn={onDrawn} room={desk ? ROOM.desk : ROOM.phone} />
          <div className="pointer-events-none absolute left-5 top-3 sm:left-8 lg:top-5">
            <h1 className="max-w-[13ch] text-[1.7rem] sm:text-3xl">{garment.title.replace(/-/g, "\u2011")}</h1>
            <p className="mt-2 font-semibold">{getFabric(garment.fabricId)?.label}</p>
          </div>
          <div className="absolute right-0 top-3 lg:top-5"><Sizes /></div>
          {!ready && <p className="absolute inset-x-0 bottom-4 text-center font-semibold lg:bottom-52" role="status">Dressing the dummy…</p>}
        </div>
        <div className="relative px-5 pb-4 pt-2 sm:px-8 lg:absolute lg:inset-x-0 lg:bottom-0 lg:pb-6">
          <Transport />
          {marks === "rings" && <p className="mt-2 text-[0.85rem] font-medium">Rings are printed on the cloth. Round means easy, oval means stretched. Stretch is drawn {EXAGGERATED} times larger.</p>}
        </div>
      </div>
      <div className="space-y-12 bg-paper px-5 py-8 sm:px-8">
        {note && <p className="-mb-4 border-l-4 border-ink bg-mist p-4 font-semibold">{note}</p>}
        <Report />
        <Measurements />
        <TryOn />
        <Ask />
        <Similar />
      </div>
    </div>
  );
}
