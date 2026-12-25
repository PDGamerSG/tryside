"use client";
import clsx from "clsx";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getFabric } from "@/fit/fabrics";
import type { Garment } from "@/contracts";

export function Product({ garment }: { garment: Garment }) {
  const [size, setSize] = useState<string | null>(null), [advised, setAdvised] = useState<string | null>(null), [bag, setBag] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  // The widget tells its button which size it advised, once the shopper closes the test.
  useEffect(() => {
    const el = button.current!;
    const hear = (e: Event) => { const { size } = (e as CustomEvent<{ size: string }>).detail; setSize(size); setAdvised(size); };
    el.addEventListener("tryside:advice", hear);
    return () => el.removeEventListener("tryside:advice", hear);
  }, []);
  return (
    <div className="min-h-svh bg-paper">
      <p className="bg-ink px-5 py-3 text-center text-[0.95rem] text-paper">A pretend store, to show the button in place. <Link href="/stores" className="font-semibold underline underline-offset-4">How to add it to yours</Link></p>
      <header className="mx-auto flex max-w-[80rem] items-center justify-between px-5 py-5 sm:px-8"><span className="text-xl font-semibold">Example Store</span><span>Bag ({bag})</span></header>
      <main className="mx-auto grid max-w-[80rem] gap-x-14 gap-y-8 px-5 pb-24 sm:px-8 md:grid-cols-[1.1fr_1fr]">
        <div className="relative aspect-[4/5] bg-mist"><Image src={garment.imageUrl} alt={garment.title} fill priority sizes="(min-width: 48rem) 50vw, 100vw" className="object-cover" /></div>
        <div className="md:pt-6">
          <h1 className="text-3xl font-semibold sm:text-4xl" style={{ fontFamily: "inherit", letterSpacing: "-0.01em" }}>{garment.title}</h1>
          <p className="mt-3 text-2xl">${(garment.priceCents ?? 0) / 100}</p>
          <p className="mt-5 max-w-[46ch] text-quiet">Straight leg, high waist, in heavy {getFabric(garment.fabricId)?.label.toLowerCase()} that hardly stretches.</p>
          <div className="mt-8 flex items-baseline justify-between gap-4"><h2 className="text-lg font-semibold" style={{ fontFamily: "inherit" }}>Size</h2></div>
          <div role="group" aria-label="Size" className="mt-3 grid grid-cols-6 gap-2">
            {garment.sizes.map((s) => <button key={s.label} aria-pressed={size === s.label} onClick={() => setSize(s.label)} className={clsx("min-h-12 border font-semibold", size === s.label ? "border-ink bg-ink text-paper" : "border-rule hover:border-ink")}>{s.label}</button>)}
          </div>
          <button ref={button} data-tryside={garment.id} className="mt-3 flex min-h-12 w-full items-center justify-center gap-2.5 bg-ground font-semibold hover:bg-ground-deep">
            <svg viewBox="0 0 50 24" className="h-4 w-auto" fill="none" stroke="currentColor" strokeWidth="3.5" aria-hidden><circle cx="10" cy="12" r="7.75" /><ellipse cx="35.5" cy="12" rx="12.5" ry="6.6" /></svg>
            Can I sit down in it?
          </button>
          <p className="mt-3 min-h-6 font-semibold" role="status">{advised ? `Tryside advises ${advised} for your measurements.${size === advised ? " It is selected." : ""}` : ""}</p>
          <button disabled={!size} onClick={() => setBag(bag + 1)} className="mt-4 min-h-14 w-full bg-ink text-lg font-semibold text-paper disabled:opacity-40">{size ? `Add ${size} to bag` : "Choose a size"}</button>
        </div>
      </main>
    </div>
  );
}
