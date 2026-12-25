"use client";
import clsx from "clsx";
import Image from "next/image";
import { useState } from "react";
import type { Recorded } from "@/lib/recorded";

const SIZES = [{ label: "M", says: "pulls at the hip" }, { label: "L", says: "moves freely" }];

/** One try-on picture beside two sizes. Changing the size changes only the test, which is the point. */
export function SamePicture({ picture }: { picture: Recorded }) {
  const [size, setSize] = useState("M"), now = SIZES.find((s) => s.label === size)!;
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:gap-5">
        <figure>
          {/* eslint-disable-next-line @next/next/no-img-element -- optimising would strip the AI label in the file */}
          <img src={picture.src} width={picture.width} height={picture.height} loading="lazy" alt="AI-generated try-on of the rigid denim jean" className="aspect-[3/4] w-full bg-mist object-cover object-top" />
          <figcaption className="mt-3"><span className="block text-lg font-semibold">How it looks</span><span className="text-quiet">The same picture for every size. Recorded try-on by Clothsy AI.</span></figcaption>
        </figure>
        <figure>
          <div className="relative aspect-[3/4] w-full overflow-hidden bg-ground">
            {SIZES.map((s) => <Image key={s.label} src={`/site/pair-${s.label}.webp`} alt={s.label === size ? `Size ${s.label} on a seated dummy: ${s.says}` : ""} fill unoptimized loading="lazy" className={clsx("object-contain object-bottom", s.label !== size && "invisible")} />)}
          </div>
          <figcaption className="mt-3" aria-live="polite"><span className="block text-lg font-semibold">How it moves</span><span className="text-quiet">{now.label} {now.says}.</span></figcaption>
        </figure>
      </div>
      <div role="group" aria-label="Size" className="mt-5 flex gap-2">
        {SIZES.map((s) => <button key={s.label} aria-pressed={s.label === size} onClick={() => setSize(s.label)} className={clsx("display min-h-12 min-w-16 text-xl", s.label === size ? "bg-ink text-paper" : "bg-mist hover:bg-rule")}>{s.label}</button>)}
      </div>
    </div>
  );
}
