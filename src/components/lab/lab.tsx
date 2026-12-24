"use client";
import { useCallback, useEffect, useState } from "react";
import type { Garment } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { Stage } from "@/components/stage/lazy";
import { key, useLab } from "@/lab/store";
import { Ask } from "./ask";
import { Measurements } from "./measurements";
import { Report } from "./report";
import { Similar } from "./similar";
import { Transport } from "./transport";
import { TryOn } from "./tryon";

export function Lab({ garment, note }: { garment: Garment; note?: string }) {
  const { open, results, size, move } = useLab();
  useEffect(() => open(garment), [garment, open]);
  // The cloth can be ready long before the person has arrived over a slow line.
  const [drawn, setDrawn] = useState(false);
  const onDrawn = useCallback(() => setDrawn(true), []);
  const ready = drawn && Boolean(results[key(size, move)]);
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_28rem] 2xl:grid-cols-[minmax(0,1fr)_31rem]">
      <div id="stage" className="relative flex h-[82svh] flex-col lg:sticky lg:top-0 lg:h-[calc(100svh-var(--bar,0px))] lg:max-h-[72rem]">
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div className="pointer-events-none px-5 pb-3 pt-3 sm:px-8 lg:absolute lg:left-0 lg:top-0 lg:z-1">
            <h1 className="text-2xl sm:text-3xl lg:max-w-[13ch]">{garment.title}</h1>
            <p className="mt-2 font-semibold">{getFabric(garment.fabricId)?.label}, size {size}</p>
          </div>
          <div className="min-h-0 flex-1"><Stage onDrawn={onDrawn} /></div>
          {!ready && <p className="absolute inset-x-0 bottom-3 text-center font-semibold" role="status">Dressing the model…</p>}
        </div>
        <div className="px-5 pb-5 sm:px-8 sm:pb-7"><Transport /></div>
      </div>
      <div className="space-y-10 bg-paper px-5 py-8 sm:px-8">
        {note && <p className="-mb-4 rounded-xl bg-signal p-4 font-semibold">{note}</p>}
        <Report />
        <Measurements />
        <TryOn />
        <Ask />
        <Similar />
      </div>
    </div>
  );
}
