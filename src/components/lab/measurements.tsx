"use client";
import { useEffect, useRef, useState } from "react";
import type { BodyMeasurements, Zone } from "@/contracts";
import clsx from "clsx";
import { USUAL, usualBody } from "@/lab/defaults";
import { useLab } from "@/lab/store";

const FIELDS: { id: "height" | Zone; label: string; f: [number, number]; m: [number, number] }[] = [
  { id: "height", label: "Height", f: [145, 190], m: [155, 205] },
  { id: "bust", label: "Chest", f: [76, 130], m: [82, 135] },
  { id: "waist", label: "Waist", f: [58, 115], m: [66, 125] },
  { id: "hip", label: "Hip", f: [82, 135], m: [84, 130] },
];
const IN = 2.54;

/** One question anyone can answer. The four numbers are there for those who know them, and stay open once they are used. */
export function BodyQuestion() {
  const own = useLab((l) => l.whose.kind === "own"), [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="first-h">
      <h2 id="first-h" className="text-2xl">What size do you usually wear?</h2>
      <div className="mt-4"><UsualSizes large /></div>
      {own || open ? <div className="mt-8"><Measurements bare /></div> : <button data-early onClick={() => setOpen(true)} className="link mt-3 min-h-11">I have my measurements</button>}
    </section>
  );
}

/** `onDone` adds a button that ends the step, for a page that waits until all four are given. `bare` leaves out the usual sizes, where they stand above it already. */
export function Measurements({ onDone, bare = false }: { onDone?: () => void; bare?: boolean }) {
  const { body, whose, setBody } = useLab();
  const [draft, setDraft] = useState(body);
  const [seen, setSeen] = useState(body);
  if (seen !== body) { setSeen(body); setDraft(body); }
  const [inches, setInches] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const change = (id: "height" | Zone, cm: number) => {
    const next: BodyMeasurements = id === "height" ? { ...draft, heightCm: cm } : { ...draft, girths: { ...draft.girths, [id]: cm } };
    setDraft(next);
    clearTimeout(timer.current);
    // A full test takes seconds, so wait until the slider rests.
    // Height is asked for beside the usual size, so giving it does not turn the estimate into real measurements.
    timer.current = setTimeout(() => setBody(next, id === "height" && whose.kind === "usual" ? whose.size : undefined), 450);
  };

  return (
    <section aria-labelledby="body-h">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="body-h" className="text-xl sm:text-2xl">Your measurements</h2>
        <button onClick={() => setInches(!inches)} className="link -m-2 p-2 text-[0.95rem]">{inches ? "Use centimetres" : "Use inches"}</button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4">
        {FIELDS.map((x) => {
          const cm = x.id === "height" ? draft.heightCm : draft.girths[x.id] ?? 0;
          const [lo, hi] = x[draft.sex];
          return (
            <label key={x.id} className="block">
              <span className="flex items-baseline justify-between gap-4">
                <span className="text-[0.95rem] text-quiet">{x.label}</span>
                <span className="text-lg font-semibold">{inches ? (cm / IN).toFixed(1) : Math.round(cm)} <span className="text-sm font-medium text-quiet">{inches ? "in" : "cm"}</span></span>
              </span>
              <input type="range" min={lo} max={hi} step={1} value={cm} onChange={(e) => change(x.id, Number(e.target.value))} className="rule-slider" />
            </label>
          );
        })}
      </div>
      {!bare && <div className="mt-5">
        <p className="text-[0.95rem] text-quiet">No tape measure? Pick the size you usually wear.</p>
        <div className="mt-2"><UsualSizes heightCm={draft.heightCm} before={() => clearTimeout(timer.current)} /></div>
      </div>}
      {onDone && <button className="btn btn-ink mt-6 min-h-13 w-full text-lg" onClick={() => { clearTimeout(timer.current); if (draft !== body || whose.kind === "sample") setBody(draft); onDone(); }}>Show my size</button>}
    </section>
  );
}

/** The size someone usually buys, for those who do not know their measurements. */
export function UsualSizes({ heightCm, before, large = false }: { heightCm?: number; before?: () => void; large?: boolean }) {
  const { body, whose, setBody } = useLab();
  return (
    <div role="group" aria-label="Size you usually wear" className="grid grid-cols-6 gap-1.5">
      {USUAL[body.sex].map(([label, chest]) => {
        const on = whose.kind === "usual" && whose.size === label;
        return <button key={label} data-early aria-pressed={on} onClick={() => { before?.(); setBody(usualBody(body.sex, chest, heightCm ?? body.heightCm), label); }} className={clsx("rounded-sm font-semibold", large ? "min-h-14 text-lg" : "min-h-11", on ? "bg-ink text-paper" : "bg-mist hover:bg-rule")}>{label}</button>;
      })}
    </div>
  );
}
